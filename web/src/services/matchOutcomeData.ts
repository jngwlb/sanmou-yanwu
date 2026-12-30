import type {
  ExperimentOutcomeAggregate,
  ExperimentOutcomeComparison,
  ExperimentOutcomeData,
  ExperimentOutcomeGroup,
  MatchOutcomeAggregate,
  MatchOutcomeComparison,
  MatchOutcomeData,
} from '../types/matchOutcomeData';

import { publicUrl } from '../publicUrl';

const ENDPOINT = publicUrl('/game-data/match_outcomes.json');
const TOP_KEYS = ['schema', 'summary', 'minimum_comparison_support', 'rows'];
const SUMMARY_KEYS = [
  'eligible_session_count',
  'submission_count',
  'invalid_event_count',
  'known_match_count',
];
const ROW_KEYS = [
  'model_version',
  'catalog_version',
  'stage',
  'eligible_session_count',
  'submission_count',
  'eligible_submission_count',
  'backfill_rate',
  'known_match_count',
  'match_win_count',
  'match_loss_count',
  'match_draw_count',
  'match_win_rate',
  'match_score_rate',
  'known_team_count',
  'team_win_rate',
  'team_loss_rate',
  'team_draw_rate',
  'known_adoption_count',
  'adoption_rate',
  'comparison',
];
const COMPARISON_KEYS = [
  'method',
  'adopted_sample_count',
  'unadopted_sample_count',
  'adopted_win_rate',
  'unadopted_win_rate',
  'difference',
  'ci95_low',
  'ci95_high',
];
const EXPERIMENT_KEYS = ['minimum_comparison_support', 'assignment_count', 'invalid_event_count', 'rows'];
const EXPERIMENT_ROW_KEYS = [
  'experiment_id',
  'model_version',
  'catalog_version',
  'stage',
  'groups',
  'comparison',
];
const EXPERIMENT_GROUP_KEYS = [
  'experiment_group',
  'assignment_count',
  'eligible_session_count',
  'submission_count',
  'eligible_submission_count',
  'backfill_rate',
  'known_match_count',
  'match_win_count',
  'match_loss_count',
  'match_draw_count',
  'match_win_rate',
  'match_win_ci95',
  'qualification_rate',
];
const EXPERIMENT_COMPARISON_KEYS = [
  'method',
  'legacy_sample_count',
  'optimized_sample_count',
  'legacy_win_rate',
  'optimized_win_rate',
  'difference',
  'ci95_low',
  'ci95_high',
];
const COUNT_KEYS = [
  'eligible_session_count',
  'submission_count',
  'eligible_submission_count',
  'known_match_count',
  'match_win_count',
  'match_loss_count',
  'match_draw_count',
  'known_team_count',
  'known_adoption_count',
];
const RATE_KEYS = [
  'backfill_rate',
  'match_win_rate',
  'match_score_rate',
  'team_win_rate',
  'team_loss_rate',
  'team_draw_rate',
  'adoption_rate',
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  isRecord(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isRate = (value: unknown): boolean =>
  value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1);
const invalid = (): never => {
  throw new Error('Match outcome artifact contract is invalid');
};

const parseComparison = (value: unknown): MatchOutcomeComparison | null => {
  if (value === null) return null;
  if (
    !exactKeys(value, COMPARISON_KEYS) ||
    value.method !== 'newcombe_wilson_95' ||
    !isCount(value.adopted_sample_count) ||
    !isCount(value.unadopted_sample_count) ||
    value.adopted_sample_count < 10 ||
    value.unadopted_sample_count < 10 ||
    !isRate(value.adopted_win_rate) ||
    !isRate(value.unadopted_win_rate) ||
    typeof value.difference !== 'number' ||
    typeof value.ci95_low !== 'number' ||
    typeof value.ci95_high !== 'number' ||
    value.ci95_low > value.difference ||
    value.difference > value.ci95_high
  ) {
    return invalid();
  }
  return value as unknown as MatchOutcomeComparison;
};

const parseRow = (value: unknown): MatchOutcomeAggregate => {
  if (
    !exactKeys(value, ROW_KEYS) ||
    typeof value.model_version !== 'string' ||
    typeof value.catalog_version !== 'string' ||
    ![6, 8, 10].includes(value.stage as number) ||
    !COUNT_KEYS.every((key) => isCount(value[key])) ||
    !RATE_KEYS.every((key) => isRate(value[key])) ||
    (value.eligible_submission_count as number) > (value.submission_count as number) ||
    (value.eligible_submission_count as number) > (value.eligible_session_count as number) ||
    (value.match_win_count as number) + (value.match_loss_count as number) + (value.match_draw_count as number) !== value.known_match_count ||
    (value.known_match_count as number) > (value.submission_count as number)
  ) {
    return invalid();
  }
  return { ...value, comparison: parseComparison(value.comparison) } as unknown as MatchOutcomeAggregate;
};

const parseExperimentComparison = (value: unknown): ExperimentOutcomeComparison | null => {
  if (value === null) return null;
  if (
    !exactKeys(value, EXPERIMENT_COMPARISON_KEYS) ||
    value.method !== 'newcombe_wilson_95' ||
    !isCount(value.legacy_sample_count) ||
    !isCount(value.optimized_sample_count) ||
    value.legacy_sample_count < 10 ||
    value.optimized_sample_count < 10 ||
    !isRate(value.legacy_win_rate) ||
    !isRate(value.optimized_win_rate) ||
    typeof value.difference !== 'number' ||
    typeof value.ci95_low !== 'number' ||
    typeof value.ci95_high !== 'number' ||
    value.ci95_low > value.difference ||
    value.difference > value.ci95_high
  ) {
    return invalid();
  }
  return value as unknown as ExperimentOutcomeComparison;
};

const parseExperimentGroup = (value: unknown): ExperimentOutcomeGroup => {
  if (
    !exactKeys(value, EXPERIMENT_GROUP_KEYS) ||
    !['legacy', 'optimized'].includes(value.experiment_group as string) ||
    ![
      'assignment_count',
      'eligible_session_count',
      'submission_count',
      'eligible_submission_count',
      'known_match_count',
      'match_win_count',
      'match_loss_count',
      'match_draw_count',
    ].every((key) => isCount(value[key])) ||
    !['backfill_rate', 'match_win_rate', 'qualification_rate'].every((key) => isRate(value[key])) ||
    !(
      value.match_win_ci95 === null ||
      (Array.isArray(value.match_win_ci95) &&
        value.match_win_ci95.length === 2 &&
        value.match_win_ci95.every(isRate) &&
        value.match_win_ci95[0] <= value.match_win_ci95[1])
    ) ||
    (value.eligible_submission_count as number) > (value.submission_count as number) ||
    (value.eligible_submission_count as number) > (value.eligible_session_count as number) ||
    (value.match_win_count as number) + (value.match_loss_count as number) + (value.match_draw_count as number) !== value.known_match_count ||
    (value.known_match_count as number) > (value.submission_count as number)
  ) {
    return invalid();
  }
  return value as unknown as ExperimentOutcomeGroup;
};

const parseExperimentRow = (value: unknown): ExperimentOutcomeAggregate => {
  if (
    !exactKeys(value, EXPERIMENT_ROW_KEYS) ||
    value.experiment_id !== 'lineup-quality-v1' ||
    typeof value.model_version !== 'string' ||
    typeof value.catalog_version !== 'string' ||
    ![6, 8, 10].includes(value.stage as number) ||
    !Array.isArray(value.groups) ||
    value.groups.length !== 2
  ) {
    return invalid();
  }
  const groups = value.groups.map(parseExperimentGroup);
  if (
    groups[0].experiment_group !== 'legacy' ||
    groups[1].experiment_group !== 'optimized' ||
    (value.stage === 10 && groups.some((group) => group.qualification_rate !== null)) ||
    (value.stage !== 10 && groups.some((group) => group.qualification_rate !== group.match_win_rate))
  ) {
    return invalid();
  }
  return {
    ...(value as unknown as ExperimentOutcomeAggregate),
    groups: groups as [ExperimentOutcomeGroup, ExperimentOutcomeGroup],
    comparison: parseExperimentComparison(value.comparison),
  };
};

const EMPTY_EXPERIMENTS: ExperimentOutcomeData = {
  minimum_comparison_support: 10,
  assignment_count: 0,
  invalid_event_count: 0,
  rows: [],
};

const parseExperimentData = (value: unknown): ExperimentOutcomeData => {
  if (
    !exactKeys(value, EXPERIMENT_KEYS) ||
    value.minimum_comparison_support !== 10 ||
    !isCount(value.assignment_count) ||
    !isCount(value.invalid_event_count) ||
    !Array.isArray(value.rows)
  ) {
    return invalid();
  }
  return {
    minimum_comparison_support: 10,
    assignment_count: value.assignment_count,
    invalid_event_count: value.invalid_event_count,
    rows: value.rows.map(parseExperimentRow),
  };
};

export const parseMatchOutcomeData = (value: unknown): MatchOutcomeData => {
  const summary = isRecord(value) && isRecord(value.summary) ? value.summary : null;
  if (
    !(exactKeys(value, TOP_KEYS) || exactKeys(value, [...TOP_KEYS, 'experiments'])) ||
    !exactKeys(value.schema, ['version', 'source_event_schema_version']) ||
    value.schema.version !== 1 ||
    value.schema.source_event_schema_version !== 1 ||
    !exactKeys(summary, SUMMARY_KEYS) ||
    !SUMMARY_KEYS.every((key) => isCount(summary[key])) ||
    value.minimum_comparison_support !== 10 ||
    !Array.isArray(value.rows)
  ) {
    return invalid();
  }
  const rows = value.rows.map(parseRow);
  if (
    rows.reduce((sum, row) => sum + row.submission_count, 0) !== summary.submission_count ||
    rows.reduce((sum, row) => sum + row.known_match_count, 0) !== summary.known_match_count ||
    rows.reduce((sum, row) => sum + row.eligible_session_count, 0) !== summary.eligible_session_count
  ) {
    return invalid();
  }
  return {
    schema: { version: 1, source_event_schema_version: 1 },
    summary: summary as unknown as MatchOutcomeData['summary'],
    minimum_comparison_support: 10,
    rows,
    experiments: Object.hasOwn(value, 'experiments')
      ? parseExperimentData(value.experiments)
      : EMPTY_EXPERIMENTS,
  };
};

export const loadMatchOutcomeData = async (
  fetcher: typeof fetch = fetch
): Promise<MatchOutcomeData> => {
  const response = await fetcher(ENDPOINT, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Match outcome artifact request failed (${response.status})`);
  return parseMatchOutcomeData(await response.json());
};
