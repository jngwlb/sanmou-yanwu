const { test, expect } = require('@playwright/test');
const {
  seedGame,
  makeGameState,
  fixtureHeroes,
  fixtureSkills,
} = require('./helpers');

const PUBLIC_KEY = 'sb_publishable_test-key';
const TABLES = {
  round_telemetry: [],
  match_outcome_telemetry: [],
  experiment_assignment_telemetry: [],
};

const enter = async (page, label, cards) => {
  const search = page.getByLabel(label);
  for (const card of cards) {
    await search.fill(card);
    await page.getByRole('option', { name: card, exact: true }).click();
  }
};

test('the site sends only anonymous insert rows for assignments, rounds and voluntary results', async ({ page }) => {
  const requests = [];
  await page.route('https://supabase.test/rest/v1/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split('/').pop();
    const rows = request.postDataJSON();
    requests.push({
      table,
      conflict: url.searchParams.get('on_conflict'),
      headers: request.headers(),
      rows,
    });
    TABLES[table].push(...rows);
    await route.fulfill({
      status: 201,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/json',
      },
      body: '',
    });
  });

  await page.addInitScript(() => {
    const original = crypto.getRandomValues.bind(crypto);
    let assigned = false;
    crypto.getRandomValues = (array) => {
      if (!assigned && array instanceof Uint32Array && array.length === 1) {
        assigned = true;
        array[0] = 1;
        return array;
      }
      return original(array);
    };
  });
  await page.goto('/');
  await enter(page, '输入武将名或拼音...', fixtureHeroes.slice(0, 4));
  await enter(page, '输入战法名或拼音...', fixtureSkills.slice(0, 8));
  await page.getByRole('button', { name: '开始对局' }).click();
  await enter(page, '输入武将名或拼音搜索武将', fixtureHeroes.slice(4, 13));
  await expect(page.getByText('推荐：第')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: '选择本组' }).first().click();
  await page.getByRole('button', { name: '确认选择并进入下一轮' }).click();
  await expect.poll(() => TABLES.round_telemetry.length).toBe(1);
  expect(TABLES.experiment_assignment_telemetry).toHaveLength(1);

  const sessionId = 'be64bd87-50f8-48ff-bbe0-c6313723815e';
  await seedGame(page, {
    ...makeGameState({
      roundNumber: 7,
      heroes: fixtureHeroes.slice(0, 7),
      skills: fixtureSkills.slice(0, 14),
    }),
    experiment: {
      experiment_id: 'lineup-quality-v1',
      experiment_group: 'optimized',
    },
    telemetry_session_id: sessionId,
  }, { set1: [], set2: [], set3: [] });
  await page.getByRole('button', { name: '提交第 6 阶段赛果' }).click();
  await expect.poll(() => TABLES.match_outcome_telemetry.length).toBe(1);

  expect(requests.map((request) => request.table).sort()).toEqual([
    'experiment_assignment_telemetry',
    'match_outcome_telemetry',
    'round_telemetry',
  ]);
  for (const request of requests) {
    expect(request.conflict).toBe('event_id');
    expect(request.headers.apikey).toBe(PUBLIC_KEY);
    expect(request.headers.authorization).toBeUndefined();
    expect(request.headers.prefer).toBe('resolution=ignore-duplicates,return=minimal');
    expect(request.headers['content-type']).toContain('application/json');
    expect(JSON.stringify(request.rows)).not.toContain('service-role');
  }
  expect(TABLES.experiment_assignment_telemetry[0]).toMatchObject({
    experiment_id: 'lineup-quality-v1',
    experiment_group: 'optimized',
    schema_version: 1,
  });
  expect(TABLES.round_telemetry[0]).toMatchObject({
    round_number: 1,
    schema_version: 1,
    pool_before_json: JSON.stringify({
      heroes: fixtureHeroes.slice(0, 4),
      skills: fixtureSkills.slice(0, 8),
    }),
    offered_sets_json: JSON.stringify([
      fixtureHeroes.slice(4, 7),
      fixtureHeroes.slice(7, 10),
      fixtureHeroes.slice(10, 13),
    ]),
  });
  expect(TABLES.match_outcome_telemetry[0]).toMatchObject({
    session_id: sessionId,
    stage: 6,
    outcomes_json: JSON.stringify(['unknown', 'unknown', 'unknown']),
    pairings_json: JSON.stringify([0, 0, 0]),
  });
  expect(TABLES.match_outcome_telemetry[0].outcomes).toBeUndefined();
});
