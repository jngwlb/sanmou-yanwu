const MAX_BODY_BYTES = 16 * 1024;
const MAX_BATCH_SIZE = 8;
export const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_UTC_MILLIS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const EVENT_KEYS = new Set([
  'event_id',
  'session_id',
  'client_ts',
  'stage',
  'schema_version',
  'model_version',
  'catalog_version',
  'outcomes',
  'pairings',
  'adopted',
]);
const OUTCOMES = new Set(['win', 'loss', 'draw', 'unknown']);
const ADOPTED = new Set(['yes', 'no', 'unknown']);
const INSERT_SQL = `
  INSERT INTO match_outcome_telemetry (
    event_id,
    session_id,
    client_ts,
    stage,
    schema_version,
    model_version,
    catalog_version,
    outcomes_json,
    pairings_json,
    adopted
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT DO NOTHING
`;

const responseJson = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isShortString = (value, max = 128) =>
  typeof value === 'string' && value.length > 0 && value.length <= max;

const readBodyWithLimit = async (request) => {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
};

export function validateMatchOutcomeEvent(event, nowMs = Date.now()) {
  if (!isRecord(event)) return 'event must be an object';
  if (Object.keys(event).some((key) => !EVENT_KEYS.has(key))) return 'event has unexpected fields';
  if (Object.keys(event).length !== EVENT_KEYS.size) return 'event is missing required fields';
  if (!UUID_RE.test(event.event_id) || !UUID_RE.test(event.session_id)) {
    return 'event_id and session_id must be UUIDs';
  }
  const timestamp = typeof event.client_ts === 'string' ? Date.parse(event.client_ts) : Number.NaN;
  if (
    !isShortString(event.client_ts, 40) ||
    !ISO_UTC_MILLIS_RE.test(event.client_ts) ||
    !Number.isFinite(timestamp) ||
    new Date(event.client_ts).toISOString() !== event.client_ts
  ) {
    return 'client_ts must be an ISO timestamp';
  }
  if (timestamp < nowMs - MAX_EVENT_AGE_MS) return 'client_ts is older than the retry window';
  if (timestamp > nowMs + MAX_FUTURE_SKEW_MS) return 'client_ts is too far in the future';
  if (![6, 8, 10].includes(event.stage)) return 'stage must be 6, 8 or 10';
  if (event.schema_version !== 1) return 'unsupported schema_version';
  if (!isShortString(event.model_version) || !isShortString(event.catalog_version)) {
    return 'model_version and catalog_version are required';
  }
  if (
    !Array.isArray(event.outcomes) ||
    event.outcomes.length !== 3 ||
    event.outcomes.some((outcome) => !OUTCOMES.has(outcome))
  ) {
    return 'outcomes must contain three team results';
  }
  if (
    !Array.isArray(event.pairings) ||
    event.pairings.length !== 3 ||
    event.pairings.some((slot) => !Number.isInteger(slot) || slot < 0 || slot > 3)
  ) {
    return 'pairings must contain three opponent slots';
  }
  const knownSlots = event.pairings.filter((slot) => slot !== 0);
  if (knownSlots.length !== 0 && (knownSlots.length !== 3 || new Set(knownSlots).size !== 3)) {
    return 'known pairings must be a permutation of 1, 2 and 3';
  }
  if (!ADOPTED.has(event.adopted)) return 'adopted must be yes, no or unknown';
  return null;
}

export async function onRequestPost({ request, env }) {
  if (!env?.TELEMETRY_DB) return responseJson({ ok: false, error: 'telemetry storage unavailable' }, 503);
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return responseJson({ ok: false, error: 'request body is too large' }, 413);
  }
  const rawBody = await readBodyWithLimit(request);
  if (rawBody === null) return responseJson({ ok: false, error: 'request body is too large' }, 413);
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return responseJson({ ok: false, error: 'request body must be valid JSON' }, 400);
  }
  if (!isRecord(body) || Object.keys(body).length !== 1 || !Array.isArray(body.events)) {
    return responseJson({ ok: false, error: 'request body must contain only an events array' }, 400);
  }
  if (body.events.length < 1 || body.events.length > MAX_BATCH_SIZE) {
    return responseJson({ ok: false, error: `events must contain 1-${MAX_BATCH_SIZE} items` }, 400);
  }
  for (let index = 0; index < body.events.length; index += 1) {
    const error = validateMatchOutcomeEvent(body.events[index]);
    if (error) {
      const status = error.startsWith('client_ts is ') ? 422 : 400;
      return responseJson({ ok: false, error: `events[${index}]: ${error}` }, status);
    }
  }
  try {
    const results = await env.TELEMETRY_DB.batch(
      body.events.map((event) =>
        env.TELEMETRY_DB.prepare(INSERT_SQL).bind(
          event.event_id,
          event.session_id,
          event.client_ts,
          event.stage,
          event.schema_version,
          event.model_version,
          event.catalog_version,
          JSON.stringify(event.outcomes),
          JSON.stringify(event.pairings),
          event.adopted
        )
      )
    );
    const accepted = results.reduce(
      (count, result) => count + (Number(result?.meta?.changes) > 0 ? 1 : 0),
      0
    );
    return responseJson({ ok: true, accepted, duplicates: body.events.length - accepted });
  } catch (error) {
    console.error('Failed to store match outcome telemetry', error);
    return responseJson({ ok: false, error: 'telemetry storage unavailable' }, 503);
  }
}
