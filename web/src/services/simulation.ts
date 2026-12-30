import { battleReport, buildLineup, formationList, simulateSeries, skillNotes } from '../../../sim/engine/lineup.mjs';
import type {
  EngineData,
  EngineDatabase,
  EngineModel,
  HeroRef,
  HeroSpec,
  ReportLine,
  SideSpec,
} from '../../../sim/engine/lineup.mjs';
import type {
  BattleReportView,
  CommonTeamResult,
  HeroTotals,
  MatchOpponent,
  MatchResult,
  PairResult,
  SimTeam,
  SkillNotes,
} from './simulatorProtocol';

export const PAIR_SEEDS = 200;
export const ALL_TEAMS_SEEDS = 60;
export const MATCH_SEEDS = 12;

interface Fitted {
  skills?: Record<string, unknown>;
  heals?: Record<string, unknown>;
  props?: Record<string, unknown>;
  engine?: unknown;
  calibration?: unknown;
  skillIds?: Record<string, number>;
}

interface Database extends EngineDatabase {
  bonds?: Record<string, unknown>;
}

const seedAt = (index: number) => 1 + index * 7919;

const sideSpec = (team: SimTeam): SideSpec => ({
  formation: team.formation,
  heroes: team.heroes.map(
    (hero): HeroSpec => ({
      name: hero.name,
      skills: hero.skills,
      red: hero.red,
      skillRed: [hero.grade ?? 0, ...(hero.skillRed ?? [0, 0])],
      grade: hero.grade ?? 0,
      ...(hero.spread ? { spread: hero.spread } : {}),
    })
  ),
});

export function createSimulator(fitted: Fitted, database: Database) {
  const table = (values?: Record<string, unknown>) => new Map(Object.entries(values ?? {}));
  const skillIds = fitted.skillIds ?? {};
  const model: EngineModel = {
    skills: table(fitted.skills),
    heals: table(fitted.heals),
    props: table(fitted.props),
    statLookup: null,
    fitted,
    engine: fitted.engine ?? null,
    calibration: fitted.calibration ?? null,
    skillIds,
  };
  const data: EngineData = {
    bonds: database.bonds ?? {},
    skills: database.skills,
    skillId: (name) => skillIds[name] ?? 0,
  };
  const build = (first: SimTeam, second: SimTeam) =>
    buildLineup({ sides: [sideSpec(first), sideSpec(second)] }, database, { skillId: data.skillId });

  const pair = (mine: SimTeam, theirs: SimTeam, seeds: number): PairResult => {
    const notes = skillNotes(build(mine, theirs));
    const roles = [
      { lineup: build(mine, theirs), side: 0, win: 'attacker' },
      { lineup: build(theirs, mine), side: 1, win: 'defensive' },
    ] as const;
    let wins = 0;
    let losses = 0;
    let rounds = 0;
    const totals = [mine, theirs].map((team) => team.heroes.map(() => ({ damage: 0, healing: 0 })));
    for (const role of roles) {
      for (let index = 0; index < seeds; index++) {
        const series = simulateSeries(role.lineup, { seed: seedAt(index), model, data });
        if (series.winner === role.win) wins++;
        else if (series.winner !== 'draw') losses++;
        rounds += series.first.rounds;
        const sides = [0, 1].map((side) => series.first.heroes.filter((hero) => hero.side === side));
        [sides[role.side], sides[1 - role.side]].forEach((heroes, team) =>
          heroes.forEach((hero, slot) => {
            totals[team][slot].damage += hero.damage;
            totals[team][slot].healing += hero.healing;
          })
        );
      }
    }
    const battles = 2 * seeds;
    const rows = (team: SimTeam, index: number): HeroTotals[] =>
      team.heroes
        .map((hero, slot) => ({
          name: hero.name,
          damage: totals[index][slot].damage / battles,
          healing: totals[index][slot].healing / battles,
        }))
        .sort((a, b) => b.damage - a.damage);
    return {
      battles,
      wins,
      losses,
      winRate: (wins + (battles - wins - losses) / 2) / battles,
      rounds: rounds / battles,
      mine: rows(mine, 0),
      theirs: rows(theirs, 1),
      notes,
    };
  };

  const all = (mine: SimTeam, teams: SimTeam[][], onTeam?: (team: CommonTeamResult, done: number) => void) => {
    const none = new Set<string>();
    const generic = new Set<string>();
    const results = teams.map((builds, index) => {
      const found = builds.map((build) => pair(mine, build, ALL_TEAMS_SEEDS));
      const rates = found.map((result) => result.winRate);
      found.forEach((result) => {
        result.notes.none.forEach((name) => none.add(name));
        result.notes.generic.forEach((name) => generic.add(name));
      });
      const result = { index, winRate: rates.reduce((sum, rate) => sum + rate, 0) / rates.length };
      onTeam?.(result, index + 1);
      return result;
    });
    return {
      teams: results,
      average: results.reduce((sum, team) => sum + team.winRate, 0) / Math.max(1, results.length),
      notes: { none: [...none].sort(), generic: [...generic].sort() },
    };
  };

  const formations = (mine: SimTeam, theirs: SimTeam, onProgress?: (done: number, total: number) => void) => {
    const permutations = (items: SimTeam['heroes']): SimTeam['heroes'][] =>
      items.length <= 1
        ? [items]
        : items.flatMap((hero, index) =>
            permutations(items.filter((_, other) => other !== index)).map((rest) => [hero, ...rest])
          );
    const variants = formationList().flatMap(({ name }) =>
      permutations(mine.heroes).map((heroes) => ({ ...mine, formation: name, heroes }))
    );
    const original = variants.findIndex(
      (team) =>
        team.formation === mine.formation &&
        team.heroes.every((hero, index) => hero.name === mine.heroes[index].name)
    );
    const total = variants.length + 4;
    let done = 0;
    const step = () => onProgress?.(++done, total);
    const screened = variants.map((team, index) => {
      const result = pair(team, theirs, 8);
      step();
      return { index, team, winRate: result.winRate, notes: result.notes };
    });
    const leaders = screened
      .slice()
      .sort((a, b) => b.winRate - a.winRate || a.index - b.index)
      .slice(0, 3);
    if (!leaders.some((row) => row.index === original)) leaders.push(screened[original]);
    const refined = leaders.map((row) => {
      const result = pair(row.team, theirs, 60);
      step();
      return { ...row, winRate: result.winRate, notes: result.notes };
    });
    refined.sort((a, b) => b.winRate - a.winRate || a.index - b.index);
    const best = refined[0];
    onProgress?.(total, total);
    return {
      mine: best.team,
      originalWinRate: refined.find((row) => row.index === original)?.winRate ?? screened[original].winRate,
      bestWinRate: best.winRate,
      tested: variants.length,
      refined: refined.length,
      notes: best.notes,
    };
  };

  const match = (
    candidates: SimTeam[][],
    opponents: MatchOpponent[],
    onProgress?: (done: number, total: number) => void
  ): MatchResult => {
    if (!candidates.length || !opponents.length || candidates.some((teams) => teams.length !== 3) || opponents.some((row) => row.teams.length !== 3)) {
      throw new Error('整场复评需要候选和对手都包含完整三队');
    }
    const total = candidates.length * opponents.length * 3;
    const observations = opponents.reduce((sum, row) => sum + row.weight, 0);
    if (observations <= 0) throw new Error('整场复评的对手权重必须大于零');
    const none = new Set<string>();
    const generic = new Set<string>();
    let done = 0;
    const results = candidates.map((teams, index) => {
      const pairRates = [0, 0, 0];
      const rows = opponents.map((opponent, opponentIndex) => {
        const rates = teams.map((mine, slot) => {
          const result = pair(mine, opponent.teams[slot], MATCH_SEEDS);
          result.notes.none.forEach((name) => none.add(name));
          result.notes.generic.forEach((name) => generic.add(name));
          onProgress?.(++done, total);
          return result.winRate;
        });
        const [a, b, c] = rates;
        const probability = a * b + a * c + b * c - 2 * a * b * c;
        rates.forEach((rate, slot) => {
          pairRates[slot] += opponent.weight * rate / observations;
        });
        return { index: opponentIndex, weight: opponent.weight, probability };
      });
      return {
        index,
        probability: rows.reduce((sum, row) => sum + row.weight * row.probability, 0) / observations,
        pairRates,
        opponents: rows,
      };
    });
    const notes: SkillNotes = { none: [...none].sort(), generic: [...generic].sort() };
    return { candidates: results, observations, seeds: MATCH_SEEDS, notes };
  };

  const report = (mine: SimTeam, theirs: SimTeam, seed: number): BattleReportView => {
    const attacking = seed % 2 === 1;
    const lineup = attacking ? build(mine, theirs) : build(theirs, mine);
    const battle = battleReport(lineup, { seed: seedAt(seed), model, data });
    const won = attacking ? 'attacker' : 'defensive';
    const view = (ref: HeroRef | null | undefined) =>
      ref && !attacking ? { side: (1 - ref.side) as HeroRef['side'], slot: ref.slot } : ref;
    const line = (item: ReportLine): ReportLine =>
      attacking ? item : { ...item, actor: view(item.actor) ?? undefined, target: view(item.target) ?? undefined };
    return {
      outcome: battle.winner === 'draw' ? 'draw' : battle.winner === won ? 'win' : 'loss',
      rounds: battle.rounds,
      sides: attacking ? battle.sides : [battle.sides[1], battle.sides[0]],
      log: battle.log.map((round) => ({
        round: round.round,
        turns: round.turns.map((turn) => ({ actor: view(turn.actor) ?? null, lines: turn.lines.map(line) })),
      })),
    };
  };

  return {
    pair: (mine: SimTeam, theirs: SimTeam) => pair(mine, theirs, PAIR_SEEDS),
    all,
    formations,
    match,
    report,
  };
}
