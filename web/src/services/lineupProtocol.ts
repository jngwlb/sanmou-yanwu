import type { ExperimentGroup } from '../types/game';
import type { CardKind, LineupView, RankedCards, SupportPick } from './lineupSearch';

export interface UnknownCards {
  heroes: string[];
  skills: string[];
}

export interface LayoutEvaluation {
  strengths: (number | null)[];
  unknown: UnknownCards;
}

export interface PickResult {
  version: string;
  recommended: number;
  options: LineupView[];
  unknown: UnknownCards;
}

export interface FutureDraftResult {
  scenarioCount: number;
  rounds: number[];
  options: { set_index: number; futureMean: number; delta: number }[];
}

export interface SupportRanking {
  base: number;
  baseLineup: LineupView;
  recommended: string[];
  single: RankedCards[];
  pairs: RankedCards[];
  original: RankedCards | null;
}

export interface LayoutCards {
  layoutHeroes: string[];
  layoutSkills: string[];
}

interface Pool {
  heroes: string[];
  skills: string[];
}

export interface LineupTasks {
  lineup: { input: Pool; output: LineupView };
  fill: { input: Pool & LayoutCards; output: LineupView };
  evaluate: { input: LayoutCards; output: LayoutEvaluation };
  pick: { input: Pool & { options: string[][]; kind: CardKind }; output: PickResult };
  future: {
    input: Pool & {
      options: string[][];
      kind: CardKind;
      currentScores: number[];
      scenarios: Pool[];
      rounds: number[];
    };
    output: FutureDraftResult;
  };
  support: {
    input: Pool & { pick: SupportPick; count: number; candidates: string[] };
    output: SupportRanking;
  };
}

export type LineupTask = keyof LineupTasks;

export type LineupRequest = {
  [Task in LineupTask]: {
    id: number;
    task: Task;
    input: LineupTasks[Task]['input'];
    variant?: ExperimentGroup;
  };
}[LineupTask];

export type LineupResponse =
  | { id: number; progress: number }
  | { id: number; output: unknown }
  | { id: number; error: string }
  | { id: number; superseded: true };
