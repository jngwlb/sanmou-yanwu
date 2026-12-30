import type { ExperimentGroup } from './game';
import type { MatchOutcomeStage } from './telemetry';

export interface MatchOutcomeComparison {
  method: 'newcombe_wilson_95';
  adopted_sample_count: number;
  unadopted_sample_count: number;
  adopted_win_rate: number;
  unadopted_win_rate: number;
  difference: number;
  ci95_low: number;
  ci95_high: number;
}

export interface MatchOutcomeAggregate {
  model_version: string;
  catalog_version: string;
  stage: MatchOutcomeStage;
  eligible_session_count: number;
  submission_count: number;
  eligible_submission_count: number;
  backfill_rate: number | null;
  known_match_count: number;
  match_win_count: number;
  match_loss_count: number;
  match_draw_count: number;
  match_win_rate: number | null;
  match_score_rate: number | null;
  known_team_count: number;
  team_win_rate: number | null;
  team_loss_rate: number | null;
  team_draw_rate: number | null;
  known_adoption_count: number;
  adoption_rate: number | null;
  comparison: MatchOutcomeComparison | null;
}

export interface ExperimentOutcomeGroup {
  experiment_group: ExperimentGroup;
  assignment_count: number;
  eligible_session_count: number;
  submission_count: number;
  eligible_submission_count: number;
  backfill_rate: number | null;
  known_match_count: number;
  match_win_count: number;
  match_loss_count: number;
  match_draw_count: number;
  match_win_rate: number | null;
  match_win_ci95: [number, number] | null;
  qualification_rate: number | null;
}

export interface ExperimentOutcomeComparison {
  method: 'newcombe_wilson_95';
  legacy_sample_count: number;
  optimized_sample_count: number;
  legacy_win_rate: number;
  optimized_win_rate: number;
  difference: number;
  ci95_low: number;
  ci95_high: number;
}

export interface ExperimentOutcomeAggregate {
  experiment_id: string;
  model_version: string;
  catalog_version: string;
  stage: MatchOutcomeStage;
  groups: [ExperimentOutcomeGroup, ExperimentOutcomeGroup];
  comparison: ExperimentOutcomeComparison | null;
}

export interface ExperimentOutcomeData {
  minimum_comparison_support: 10;
  assignment_count: number;
  invalid_event_count: number;
  rows: ExperimentOutcomeAggregate[];
}

export interface MatchOutcomeData {
  schema: { version: 1; source_event_schema_version: 1 };
  summary: {
    eligible_session_count: number;
    submission_count: number;
    invalid_event_count: number;
    known_match_count: number;
  };
  minimum_comparison_support: 10;
  rows: MatchOutcomeAggregate[];
  experiments: ExperimentOutcomeData;
}
