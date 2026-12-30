import type { ExperimentGroup, RoundType } from './game';

export interface ExperimentAssignmentTelemetryEvent {
  event_id: string;
  session_id: string;
  client_ts: string;
  schema_version: 1;
  experiment_id: string;
  experiment_group: ExperimentGroup;
  model_version: string;
  catalog_version: string;
}

export interface RoundTelemetryEvent {
  event_id: string;
  session_id: string;
  client_ts: string;
  round_number: number;
  round_type: RoundType;
  schema_version: 1;
  model_version: string;
  catalog_version: string;
  pool_before: {
    heroes: string[];
    skills: string[];
    hero_support?: string;
    skills_support?: string[];
  };
  offered_sets: string[][];
  paired_scores: number[];
  recommended_index: number;
  chosen_index: number;
  preference_model_version: string | null;
  preference_probabilities: number[] | null;
}

export type MatchOutcomeStage = 6 | 8 | 10;
export type TeamOutcome = 'win' | 'loss' | 'draw' | 'unknown';
export type RecommendationAdoption = 'yes' | 'no' | 'unknown';

export interface MatchOutcomeTelemetryEvent {
  event_id: string;
  session_id: string;
  client_ts: string;
  stage: MatchOutcomeStage;
  schema_version: 1;
  model_version: string;
  catalog_version: string;
  outcomes: [TeamOutcome, TeamOutcome, TeamOutcome];
  pairings: [number, number, number];
  adopted: RecommendationAdoption;
}

export interface MatchOutcomeTelemetryInput {
  stage: MatchOutcomeStage;
  modelVersion: string;
  outcomes: [TeamOutcome, TeamOutcome, TeamOutcome];
  pairings: [number, number, number];
  adopted: RecommendationAdoption;
}

export interface RoundTelemetryInput {
  roundNumber: number;
  roundType: RoundType;
  modelVersion: string;
  poolBefore: {
    heroes: string[];
    skills: string[];
    heroSupport?: string;
    skillsSupport?: string[];
  };
  offeredSets: string[][];
  scores: number[];
  recommendedIndex: number;
  chosenIndex: number;
  preferenceModelVersion?: string | null;
  preferenceProbabilities?: number[] | null;
}
