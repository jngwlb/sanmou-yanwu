import type {
  ExperimentAssignmentTelemetryEvent,
  MatchOutcomeTelemetryEvent,
  RoundTelemetryEvent,
} from '../types/telemetry';

type TelemetryTable = 'round_telemetry' | 'match_outcome_telemetry' | 'experiment_assignment_telemetry';
type TelemetryEvent = RoundTelemetryEvent | MatchOutcomeTelemetryEvent | ExperimentAssignmentTelemetryEvent;
type TelemetryEndpoint = 'rounds' | 'matches' | 'assignments';

type TelemetryDelivery = {
  status: number;
  stored: boolean;
};

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL?.replace(/\/+$/, '') || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const GITHUB_PAGES = import.meta.env.BASE_URL !== '/';

const supabaseRow = (table: TelemetryTable, event: TelemetryEvent): Record<string, unknown> => {
  if (table === 'round_telemetry') {
    const round = event as RoundTelemetryEvent;
    return {
      event_id: round.event_id,
      session_id: round.session_id,
      client_ts: round.client_ts,
      round_number: round.round_number,
      round_type: round.round_type,
      schema_version: round.schema_version,
      model_version: round.model_version,
      catalog_version: round.catalog_version,
      pool_before_json: JSON.stringify(round.pool_before),
      offered_sets_json: JSON.stringify(round.offered_sets),
      paired_scores_json: JSON.stringify(round.paired_scores),
      recommended_index: round.recommended_index,
      chosen_index: round.chosen_index,
      preference_model_version: round.preference_model_version,
      preference_probs_json: round.preference_probabilities === null
        ? null
        : JSON.stringify(round.preference_probabilities),
    };
  }
  if (table === 'match_outcome_telemetry') {
    const match = event as MatchOutcomeTelemetryEvent;
    return {
      event_id: match.event_id,
      session_id: match.session_id,
      client_ts: match.client_ts,
      stage: match.stage,
      schema_version: match.schema_version,
      model_version: match.model_version,
      catalog_version: match.catalog_version,
      outcomes_json: JSON.stringify(match.outcomes),
      pairings_json: JSON.stringify(match.pairings),
      adopted: match.adopted,
    };
  }
  return { ...event };
};

export const postTelemetryEvents = async (
  table: TelemetryTable,
  endpoint: TelemetryEndpoint,
  events: TelemetryEvent[],
  fetcher: typeof fetch,
): Promise<TelemetryDelivery> => {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    if (GITHUB_PAGES) return { status: 503, stored: false };
    const response = await fetcher(`/api/telemetry/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events }),
      keepalive: true,
    });
    let result: { ok?: boolean } | null = null;
    try {
      result = await response.json() as { ok?: boolean };
    } catch {
    }
    return { status: response.status, stored: response.ok && result?.ok === true };
  }
  const response = await fetcher(`${SUPABASE_URL}/rest/v1/${table}?on_conflict=event_id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      ...(SUPABASE_ANON_KEY.startsWith('eyJ')
        ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` }
        : {}),
      Prefer: 'resolution=ignore-duplicates,return=minimal',
    },
    body: JSON.stringify(events.map((event) => supabaseRow(table, event))),
    keepalive: true,
  });
  return { status: response.status, stored: response.ok };
};
