import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from '../node_modules/vite/dist/node/index.js';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
};
const games = Number(option('--games', '4'));
const scenarioCount = Number(option('--scenarios', '4'));
const seed = Number(option('--seed', '20261230'));
const output = option('--output', null);
if (!Number.isInteger(games) || games < 1 || !Number.isInteger(scenarioCount) || scenarioCount < 1 || !Number.isInteger(seed)) {
  throw new Error('--games, --scenarios and --seed must be positive integers');
}

const randomSource = (initialSeed) => {
  let state = initialSeed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};
const shuffled = (items, random) => {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
};
const best = (scores) => scores.reduce((found, score, index) => score > scores[found] ? index : found, 0);
const roundType = (round) => [1, 4, 7, 9].includes(round) ? 'hero' : 'skill';
const itemsPerSet = (round) => [7, 9].includes(round) ? 2 : 3;

const server = await createServer({
  root: resolve('web'),
  configFile: resolve('web/vite.config.js'),
  logLevel: 'silent',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true },
});
try {
  const { LineupScorer } = await server.ssrLoadModule('/src/services/lineupModel.ts');
  const { LineupEngine } = await server.ssrLoadModule('/src/services/lineupSearch.ts');
  const { createFutureDraftScenarios } = await server.ssrLoadModule('/src/services/futureDraft.ts');
  const directory = resolve('web/public/game-data');
  const meta = JSON.parse(readFileSync(resolve(directory, 'lineup_model.json'), 'utf8'));
  const weights = readFileSync(resolve(directory, 'lineup_model.bin'));
  const database = JSON.parse(readFileSync(resolve(directory, 'database.json'), 'utf8'));
  const defaultSkill = Object.fromEntries(Object.entries(database.heroes).map(([name, hero]) => [name, hero.skill]));
  const engine = new LineupEngine(
    new LineupScorer(meta, weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength)),
    defaultSkill
  );
  const signatures = new Set(Object.values(defaultSkill));
  const heroes = Object.keys(database.heroes);
  const skills = Object.entries(database.skills)
    .filter(([name, skill]) => skill.color === 'orange' && !skill.shadow && !signatures.has(name))
    .map(([name]) => name);

  const offers = (game, round, state) => {
    const random = randomSource(seed + game * 1009 + round * 97);
    const kind = roundType(round);
    const occupied = new Set(kind === 'hero' ? state.heroes : state.skills);
    const available = shuffled(kind === 'hero' ? heroes : skills, random).filter((card) => !occupied.has(card));
    const size = itemsPerSet(round);
    return [0, 1, 2].map((set) => available.slice(set * size, (set + 1) * size));
  };
  const pick = (state, options, kind) => engine.pick(
    state.heroes,
    state.skills,
    options,
    kind,
    1,
    0
  ).first;
  const futureMeans = (game, round, state, options, kind) => {
    const scenarios = createFutureDraftScenarios({
      roundNumber: round,
      heroes: state.heroes,
      skills: state.skills,
      options,
      availableHeroes: heroes,
      availableSkills: skills,
      scenarioCount,
      seed: seed + game * 101 + round,
    });
    const totals = [0, 0, 0];
    for (const scenario of scenarios) {
      const found = pick({
        heroes: [...state.heroes, ...scenario.heroes],
        skills: [...state.skills, ...scenario.skills],
      }, options, kind);
      found.forEach((option, index) => {
        totals[index] += option.score;
      });
    }
    return totals.map((total) => total / scenarios.length);
  };
  const play = (game, futureAware) => {
    const initialRandom = randomSource(seed + game * 7919);
    const state = {
      heroes: shuffled(heroes, initialRandom).slice(0, 4),
      skills: shuffled(skills, initialRandom).slice(0, 8),
    };
    const stages = {};
    let changedPickCount = 0;
    for (let round = 1; round <= 10; round += 1) {
      const kind = roundType(round);
      const options = offers(game, round, state);
      const found = pick(state, options, kind);
      const scores = found.map((option) => option.score);
      const currentChoice = best(scores);
      let choice = currentChoice;
      if (futureAware && round <= 6) {
        choice = best(futureMeans(game, round, state, options, kind));
        changedPickCount += Number(choice !== currentChoice);
      }
      if ([6, 8, 10].includes(round)) stages[round] = scores[choice];
      const selected = options[choice];
      if (kind === 'hero') state.heroes.push(...selected);
      else state.skills.push(...selected);
    }
    return { game_seed: seed + game, stages, changed_pick_count: changedPickCount };
  };

  const rows = [];
  for (let game = 0; game < games; game += 1) {
    const current = play(game, false);
    const future = play(game, true);
    rows.push({
      game_seed: seed + game,
      current,
      future,
      final_score_difference: future.stages[10] - current.stages[10],
    });
  }
  const stageRows = [6, 8, 10].map((stage) => ({
    stage,
    current_internal_score_mean: rows.reduce((sum, row) => sum + row.current.stages[stage], 0) / games,
    future_internal_score_mean: rows.reduce((sum, row) => sum + row.future.stages[stage], 0) / games,
    difference_mean: rows.reduce((sum, row) => sum + row.future.stages[stage] - row.current.stages[stage], 0) / games,
  }));
  const report = {
    schema_version: 1,
    seed,
    model_version: meta.version,
    metric: 'internal_lineup_score',
    real_match_outcomes: false,
    grouping: 'whole_ten_round_game',
    whole_game_count: games,
    scenario_count_per_early_option: scenarioCount,
    random_scenarios_shared_across_options: true,
    changed_pick_count: rows.reduce((sum, row) => sum + row.future.changed_pick_count, 0),
    stages: stageRows,
    games: rows,
  };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  if (output) writeFileSync(resolve(output), serialized);
  process.stdout.write(serialized);
} finally {
  await server.close();
}
