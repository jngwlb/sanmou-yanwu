import { MAX_EVENT_AGE_MS, onRequestPost, validateExperimentAssignmentEvent } from './assignments';

const EVENT = Object.freeze({
  event_id: '5a6fb0f4-e378-4a53-a16d-bb0e09585f07',
  session_id: 'be64bd87-50f8-48ff-bbe0-c6313723815e',
  client_ts: new Date().toISOString(),
  schema_version: 1,
  experiment_id: 'lineup-quality-v1',
  experiment_group: 'legacy',
  model_version: '9:9d397718ca929258',
  catalog_version: 'catalog-hash',
});
const cloneEvent = (overrides = {}) => ({ ...EVENT, ...overrides });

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
      const duplicate = this.rows.has(values[0]) ||
        [...this.rows.values()].some((row) => row.sessionId === values[1]);
      if (!duplicate) this.rows.set(values[0], { sessionId: values[1], values });
      return { meta: { changes: duplicate ? 0 : 1 } };
    });
  }
}

const requestFor = (body) => new Request('https://example.test/api/telemetry/assignments', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const post = (database, events) => onRequestPost({
  request: requestFor({ events }),
  env: { TELEMETRY_DB: database },
});

describe('POST /api/telemetry/assignments', () => {
  test.each(['legacy', 'optimized'])('accepts the %s group once per whole session', async (group) => {
    const database = new FakeD1();
    const first = await post(database, [cloneEvent({ experiment_group: group })]);
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toEqual({ ok: true, accepted: 1, duplicates: 0 });
    expect(database.sql).toContain('ON CONFLICT DO NOTHING');

    const changedRetry = await post(database, [cloneEvent({
      event_id: '631cd5b1-0b4f-4d9f-a700-f97e73f6b881',
      experiment_group: group === 'legacy' ? 'optimized' : 'legacy',
    })]);
    await expect(changedRetry.json()).resolves.toEqual({ ok: true, accepted: 0, duplicates: 1 });
    expect(database.rows.size).toBe(1);
    expect([...database.rows.values()][0].values[5]).toBe(group);
  });

  test.each([
    { experiment_id: 'another-experiment' },
    { experiment_group: 'random' },
    { schema_version: 2 },
    { model_version: 'not-a-model' },
    { session_id: 'not-a-session' },
    { user_agent: 'not allowed' },
  ])('rejects invalid or unexpected assignment fields without storage', async (overrides) => {
    const database = new FakeD1();
    const response = await post(database, [cloneEvent(overrides)]);
    expect(response.status).toBe(400);
    expect(database.rows.size).toBe(0);
  });

  test('rejects expired assignments and unavailable storage safely', async () => {
    const database = new FakeD1();
    const expired = await post(database, [cloneEvent({
      client_ts: new Date(Date.now() - MAX_EVENT_AGE_MS - 1).toISOString(),
    })]);
    expect(expired.status).toBe(422);
    expect(database.rows.size).toBe(0);
    expect(validateExperimentAssignmentEvent(cloneEvent())).toBeNull();

    const unavailable = await onRequestPost({ request: requestFor({ events: [cloneEvent()] }), env: {} });
    expect(unavailable.status).toBe(503);
  });

  test('validates the whole batch before writing and limits body size', async () => {
    const database = new FakeD1();
    const invalidBatch = await post(database, [cloneEvent(), cloneEvent({
      event_id: '631cd5b1-0b4f-4d9f-a700-f97e73f6b881',
      session_id: '7b7ee34d-b50b-4e0b-b109-d2f4bfc26698',
      experiment_group: 'other',
    })]);
    expect(invalidBatch.status).toBe(400);
    expect(database.rows.size).toBe(0);

    const oversized = await onRequestPost({
      request: requestFor('x'.repeat(8 * 1024 + 1)),
      env: { TELEMETRY_DB: database },
    });
    expect(oversized.status).toBe(413);
  });
});
