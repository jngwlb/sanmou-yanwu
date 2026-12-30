import { CATALOG_VERSION } from '../data';
import type {
  MatchOutcomeTelemetryEvent,
  MatchOutcomeTelemetryInput,
} from '../types/telemetry';
import { getOrCreateTelemetrySession } from '../utils/telemetryStorage';

const ENDPOINT = '/api/telemetry/matches';
const QUEUE_KEY = 'sanmouMatchTelemetryQueueV1';
const MAX_UPLOAD_BATCH = 8;
const MAX_QUEUE_SIZE = 12;
const QUEUE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MODEL_VERSION_RE = /^[1-9]\d*:[0-9a-f]{16}(?::[0-9a-f]{12})?$/;
const OUTCOMES = new Set(['win', 'loss', 'draw', 'unknown']);
let flushInFlight: Promise<void> | null = null;
let initialized = false;

export const loadMatchTelemetryQueue = (): MatchOutcomeTelemetryEvent[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const oldest = Date.now() - QUEUE_TTL_MS;
    return parsed
      .filter((event): event is MatchOutcomeTelemetryEvent =>
        event !== null &&
        typeof event === 'object' &&
        typeof event.event_id === 'string' &&
        typeof event.session_id === 'string' &&
        typeof event.client_ts === 'string' &&
        Date.parse(event.client_ts) >= oldest
      )
      .slice(-MAX_QUEUE_SIZE);
  } catch {
    return [];
  }
};

const saveQueue = (events: MatchOutcomeTelemetryEvent[]): void => {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(events.slice(-MAX_QUEUE_SIZE)));
  } catch {
  }
};

const validPairings = (pairings: number[]): boolean => {
  if (pairings.length !== 3 || pairings.some((slot) => !Number.isInteger(slot) || slot < 0 || slot > 3)) {
    return false;
  }
  const known = pairings.filter(Boolean);
  return known.length === 0 || (known.length === 3 && new Set(known).size === 3);
};

export const createMatchOutcomeTelemetryEvent = (
  input: MatchOutcomeTelemetryInput
): MatchOutcomeTelemetryEvent | null => {
  if (
    ![6, 8, 10].includes(input.stage) ||
    !MODEL_VERSION_RE.test(input.modelVersion) ||
    input.outcomes.length !== 3 ||
    input.outcomes.some((outcome) => !OUTCOMES.has(outcome)) ||
    !validPairings(input.pairings) ||
    !['yes', 'no', 'unknown'].includes(input.adopted)
  ) {
    return null;
  }
  return {
    event_id: crypto.randomUUID(),
    session_id: getOrCreateTelemetrySession(),
    client_ts: new Date().toISOString(),
    stage: input.stage,
    schema_version: 1,
    model_version: input.modelVersion,
    catalog_version: CATALOG_VERSION,
    outcomes: [...input.outcomes],
    pairings: [...input.pairings],
    adopted: input.adopted,
  };
};

export const flushMatchTelemetryQueue = async (
  fetcher: typeof fetch = fetch
): Promise<void> => {
  if (flushInFlight) return flushInFlight;
  flushInFlight = (async () => {
    while (true) {
      const batch = loadMatchTelemetryQueue().slice(0, MAX_UPLOAD_BATCH);
      if (!batch.length) return;
      try {
        const response = await fetcher(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ events: batch }),
          keepalive: true,
        });
        let result: { ok?: boolean } | null = null;
        try {
          result = await response.json() as { ok?: boolean };
        } catch {
        }
        if ((response.ok && result?.ok === true) || [400, 413, 422].includes(response.status)) {
          const sent = new Set(batch.map((event) => event.event_id));
          saveQueue(loadMatchTelemetryQueue().filter((event) => !sent.has(event.event_id)));
          continue;
        }
        return;
      } catch {
        return;
      }
    }
  })();
  try {
    await flushInFlight;
  } finally {
    flushInFlight = null;
  }
};

export const recordMatchOutcomeTelemetry = (input: MatchOutcomeTelemetryInput): boolean => {
  try {
    const event = createMatchOutcomeTelemetryEvent(input);
    if (!event) return false;
    const queue = loadMatchTelemetryQueue();
    if (queue.some((queued) => queued.session_id === event.session_id && queued.stage === event.stage)) {
      return true;
    }
    saveQueue([...queue, event]);
    void flushMatchTelemetryQueue();
    return true;
  } catch {
    return false;
  }
};

export const initializeMatchTelemetry = (): void => {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  window.addEventListener('online', () => {
    void flushMatchTelemetryQueue();
  });
  void flushMatchTelemetryQueue();
};

export const clearMatchTelemetryForTests = (): void => {
  try {
    localStorage.removeItem(QUEUE_KEY);
  } catch {
  }
};
