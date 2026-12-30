import { storage } from '../utils/storage';

export const SIMULATOR_STORAGE_VERSION = 3;
export const DEFAULT_FORMATION = '箕形阵';
export const TEAM_SIZE = 3;
export const MAX_RED = 5;

export interface PlacedHero {
  name: string;
  skills: (string | null)[];
  red?: number;
  skillRed?: [number, number];
  grade?: number;
  redAssumed?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function storeMineTeam(heroes: PlacedHero[], formation = DEFAULT_FORMATION): void {
  const stored = storage.loadSimulator();
  const base =
    isRecord(stored) && [1, 2, SIMULATOR_STORAGE_VERSION].includes(Number(stored.version))
      ? stored
      : { theirs: null, mode: 'one' };
  storage.saveSimulator({
    ...base,
    version: SIMULATOR_STORAGE_VERSION,
    mine: {
      formation,
      heroes: Array.from({ length: TEAM_SIZE }, (_, slot) => {
        const hero = heroes[slot];
        return hero
          ? {
              name: hero.name,
              skills: [hero.skills[0] ?? null, hero.skills[1] ?? null],
              red: hero.red ?? 0,
              skillRed: hero.skillRed ?? [0, 0],
              grade: hero.grade ?? 0,
              redAssumed: hero.redAssumed ?? false,
              spread: null,
            }
          : null;
      }),
    },
  });
}
