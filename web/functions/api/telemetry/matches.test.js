import { MAX_EVENT_AGE_MS, onRequestPost, validateMatchOutcomeEvent } from './matches';

const EVENT = Object.freeze({
  event_id: '5a6fb0f4-e378-4a53-a16d-bb0e09585f07',
  session_id: 'be64bd87-50f8-48ff-bbe0-c6313723815e',
  client_ts: new Date().toISOString(),
  stage: 6,
  schema_version: 1,
  model_version: '9:9d397718ca929258',
  catalog_version: 'catalog-hash',
  outcomes: ['unknown', 'unknown', 'unknown'],
  pairings: [0, 0, 0],
  adopted: 'unknown',
});
const cloneEvent = (overrides = {}) => ({
  ...EVENT,
  outcomes: [...EVENT.outcomes],
  pairings: [...EVENT.pairings],
  ...overrides,
});

class FakeD1 {
  constructor() {
    this.rows = new Map();
    this.sql = '';
  }

  prepare(sql) {
    this.sql = sql;
    return { bind: (...values) => ({ values }) };
  }

  async batch(statements) {
    return statements.map(({ values }) => {
      const key = `${values[1]}:${values[3]}`;
      const duplicate = this.rows.has(values[0]) || [...this.rows.values()].some((row) => row.key === key);
      if (!duplicate) this.rows.set(values[0], { key, values });
      return { meta: { changes: duplicate ? 0 : 1 } };
    });
  }
}

const requestFor = (body) => new Request('https://example.test/api/telemetry/matches', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const post = (database, events) => onRequestPost({
  request: requestFor({ events }),
  env: { TELEMETRY_DB: database },
});

describe('POST /api/telemetry/matches', () => {
  test('accepts a completely unknown voluntary result and deduplicates session and stage', async () => {
    const database = new FakeD1();
    const first = await post(database, [cloneEvent()]);
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toEqual({ ok: true, accepted: 1, duplicates: 0 });
    expect(database.sql).toContain('ON CONFLICT DO NOTHING');
    expect(database.rows.size).toBe(1);

    const retry = await post(database, [cloneEvent({ event_id: '631cd5b1-0b4f-4d9f-a700-f97e73f6b881' })]);
    await expect(retry.json()).resolves.toEqual({ ok: true, accepted: 0, duplicates: 1 });
    expect(database.rows.size).toBe(1);
  });

  test.each([
    { pairings: [1, 1, 3] },
    { pairings: [1, 2, 0] },
    { outcomes: ['win', 'win'] },
    { outcomes: ['win', 'win', 'abandoned'] },
    { stage: 7 },
    { adopted: 'automatic' },
    { user_agent: 'not allowed' },
  ])('rejects an invalid or unexpected result without storing it', async (overrides) => {
    const database = new FakeD1();
    const response = await post(database, [cloneEvent(overrides)]);
    expect(response.status).toBe(400);
    expect(database.rows.size).toBe(0);
  });

  test('accepts a full pairing permutation and three decisive team outcomes', async () => {
    const database = new FakeD1();
    const response = await post(database, [cloneEvent({
      outcomes: ['win', 'loss', 'win'],
      pairings: [2, 3, 1],
      adopted: 'yes',
    })]);
    expect(response.status).toBe(200);
    expect(database.rows.size).toBe(1);
  });

  test('permanently rejects events outside the retry window', async () => {
    const database = new FakeD1();
    const response = await post(database, [cloneEvent({
      client_ts: new Date(Date.now() - MAX_EVENT_AGE_MS - 1).toISOString(),
    })]);
    expect(response.status).toBe(422);
    expect(database.rows.size).toBe(0);
  });

  test('fails safely without storage and validates before a batch write', async () => {
    const unavailable = await onRequestPost({ request: requestFor({ events: [cloneEvent()] }), env: {} });
    expect(unavailable.status).toBe(503);
    expect(validateMatchOutcomeEvent(cloneEvent({ pairings: [3, 2, 1] }))).toBeNull();
    const malformed = await onRequestPost({ request: requestFor('not json'), env: { TELEMETRY_DB: new FakeD1() } });
    expect(malformed.status).toBe(400);
  });
});
