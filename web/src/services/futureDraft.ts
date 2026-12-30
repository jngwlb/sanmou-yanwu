import { getItemsPerSet, getRoundType } from './gameLogic';

export interface DraftScenario {
  heroes: string[];
  skills: string[];
}

interface FutureScenarioInput {
  roundNumber: number;
  heroes: string[];
  skills: string[];
  options: string[][];
  availableHeroes: string[];
  availableSkills: string[];
  scenarioCount?: number;
  seed?: number;
}

const randomSource = (initialSeed: number): (() => number) => {
  let state = initialSeed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

const draw = (
  available: string[],
  count: number,
  occupied: Set<string>,
  random: () => number
): string[] | null => {
  const remaining = available.filter((card) => !occupied.has(card));
  if (remaining.length < count) return null;
  const picked: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const selected = Math.floor(random() * remaining.length);
    picked.push(remaining[selected]);
    remaining.splice(selected, 1);
  }
  picked.forEach((card) => occupied.add(card));
  return picked;
};

export const futureRounds = (roundNumber: number): number[] =>
  [roundNumber + 1, roundNumber + 2].filter((round) => round <= 10);

export const createFutureDraftScenarios = ({
  roundNumber,
  heroes,
  skills,
  options,
  availableHeroes,
  availableSkills,
  scenarioCount = 8,
  seed = 20261230 + roundNumber,
}: FutureScenarioInput): DraftScenario[] => {
  const rounds = futureRounds(roundNumber);
  if (!rounds.length || scenarioCount < 1) return [];
  const random = randomSource(seed);
  const occupiedBase = new Set([...heroes, ...skills, ...options.flat()]);
  const scenarios: DraftScenario[] = [];
  for (let scenario = 0; scenario < scenarioCount; scenario += 1) {
    const occupied = new Set(occupiedBase);
    const future: DraftScenario = { heroes: [], skills: [] };
    let complete = true;
    for (const round of rounds) {
      const kind = getRoundType(round);
      const picked = draw(
        kind === 'hero' ? availableHeroes : availableSkills,
        getItemsPerSet(round),
        occupied,
        random
      );
      if (!picked) {
        complete = false;
        break;
      }
      if (kind === 'hero') future.heroes.push(...picked);
      else future.skills.push(...picked);
    }
    if (complete) scenarios.push(future);
  }
  return scenarios;
};
