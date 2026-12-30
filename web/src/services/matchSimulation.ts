import commonTeams from 'virtual:common-teams';
import matchups from 'virtual:matchups';
import { DEFAULT_FORMATION, MAX_RED } from './simulatorEntry';
import type { LineupView, RankedCards, TeamView } from './lineupSearch';
import type { MatchOpponent, SimTeam } from './simulatorProtocol';

const sameCards = (first: string[], second: string[]): boolean =>
  first.length === second.length && new Set(first).size === first.length && first.every((card) => second.includes(card));

const fromBuild = (build: (typeof commonTeams.teams)[number]['builds'][number]): SimTeam => ({
  formation: build.formation,
  heroes: build.heroes.map((hero) => ({
    name: hero.name,
    skills: hero.skills,
    red: hero.red,
    skillRed: hero.skillRed ?? [0, 0],
    grade: hero.grade ?? 0,
    spread: null,
  })),
});

const knownTeam = (heroes: { name: string; skills: string[] }[]): SimTeam | null => {
  for (const team of commonTeams.teams) {
    for (const build of team.builds) {
      const matched = heroes.every((hero) => {
        const sample = build.heroes.find((placed) => placed.name === hero.name);
        return sample && sameCards(sample.skills, hero.skills);
      });
      if (matched && build.heroes.length === 3) return fromBuild(build);
    }
  }
  return null;
};

export const lineupToMatchTeams = (
  lineup: LineupView,
  supportHero: string | null,
  supportSkills: string[]
): SimTeam[] | null => {
  const teams = lineup.teams.map((team: TeamView) => {
    const heroes = team.heroes
      .map((name, slot) => ({ name, skills: team.skills.slice(2 * slot, 2 * slot + 2).filter(Boolean) }))
      .filter((hero) => hero.name);
    if (heroes.length !== 3) return null;
    const known = knownTeam(heroes);
    if (known) {
      known.heroes.forEach((hero) => {
        if (hero.name === supportHero) hero.red = MAX_RED;
        hero.skillRed = ([0, 1] as const).map((slot) =>
          supportSkills.includes(hero.skills[slot]) ? MAX_RED : hero.skillRed?.[slot] ?? 0
        ) as [number, number];
      });
      return known;
    }
    return {
      formation: DEFAULT_FORMATION,
      heroes: heroes.map((hero) => ({
        ...hero,
        red: hero.name === supportHero ? MAX_RED : 0,
        skillRed: ([0, 1] as const).map((slot) => supportSkills.includes(hero.skills[slot]) ? MAX_RED : 0) as [number, number],
        grade: 0,
        spread: null,
      })),
    } satisfies SimTeam;
  });
  return teams.every((team): team is SimTeam => team !== null) ? teams : null;
};

export const matchCandidates = (original: RankedCards | null, pairs: RankedCards[]): RankedCards[] => {
  const rows = original ? [original, ...pairs.slice(0, 3)] : pairs.slice(0, 4);
  return rows.filter((row, index) => rows.findIndex((other) => sameCards(other.cards, row.cards)) === index);
};

export const realMatchOpponents = (): MatchOpponent[] =>
  matchups.matchups.map((row) => ({ weight: row.weight, teams: row.sides[1].map(fromBuild) }));
