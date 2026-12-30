import { CATALOG_VERSION, LINEUP_MODEL_VERSION } from '../data';
import type { ExperimentAssignment } from '../types/game';
import type { ExperimentAssignmentTelemetryEvent } from '../types/telemetry';
import { beginTelemetrySession } from './telemetry';

export const LINEUP_EXPERIMENT_ID = 'lineup-quality-v1';
const ENDPOINT = '/api/telemetry/assignments';
const QUEUE_KEY = 'sanmouExperimentAssignmentQueueV1';
const MAX_UPLOAD_BATCH = 8;
const MAX_QUEUE_SIZE = 12;
const QUEUE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let flushInFlight: Promise<void> | null = null;
let initialized = false;

const loadQueue = (): ExperimentAssignmentTelemetryEvent[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const oldest = Date.now() - QUEUE_TTL_MS;
    return parsed
      .filter((event): event is ExperimentAssignmentTelemetryEvent =>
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

const saveQueue = (events: ExperimentAssignmentTelemetryEvent[]): void => {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(events.slice(-MAX_QUEUE_SIZE)));
  } catch {
  }
};

export const flushExperimentAssignmentQueue = async (
  fetcher: typeof fetch = fetch
): Promise<void> => {
  if (flushInFlight) return flushInFlight;
  flushInFlight = (async () => {
    while (true) {
      const batch = loadQueue().slice(0, MAX_UPLOAD_BATCH);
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
          saveQueue(loadQueue().filter((event) => !sent.has(event.event_id)));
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

const recordAssignment = (sessionId: string, assignment: ExperimentAssignment): void => {
  try {
    const event: ExperimentAssignmentTelemetryEvent = {
      event_id: crypto.randomUUID(),
      session_id: sessionId,
      client_ts: new Date().toISOString(),
      schema_version: 1,
      experiment_id: assignment.experiment_id,
      experiment_group: assignment.experiment_group,
      model_version: LINEUP_MODEL_VERSION,
      catalog_version: CATALOG_VERSION,
    };
    const queue = loadQueue();
    if (!queue.some((queued) => queued.session_id === sessionId)) {
      saveQueue([...queue, event]);
    }
    void flushExperimentAssignmentQueue();
  } catch {
  }
};

export const startExperiment = (): {
  sessionId: string;
  assignment: ExperimentAssignment;
} => {
  const sessionId = beginTelemetrySession();
  const draw = new Uint32Array(1);
  crypto.getRandomValues(draw);
  const assignment: ExperimentAssignment = {
    experiment_id: LINEUP_EXPERIMENT_ID,
    experiment_group: draw[0] % 2 === 0 ? 'legacy' : 'optimized',
  };
  recordAssignment(sessionId, assignment);
  return { sessionId, assignment };
};

export const initializeExperimentTelemetry = (): void => {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  window.addEventListener('online', () => {
    void flushExperimentAssignmentQueue();
  });
  void flushExperimentAssignmentQueue();
};
