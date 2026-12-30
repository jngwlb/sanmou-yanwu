const { test, expect } = require('@playwright/test');
const {
  seedGame,
  makeGameState,
  fixtureHeroes,
  fixtureSkills,
} = require('./helpers');

const enter = async (page, label, cards) => {
  const search = page.getByLabel(label);
  for (const card of cards) {
    await search.fill(card);
    await page.getByRole('option', { name: card, exact: true }).click();
  }
};

const startFromSetup = async (page) => {
  await enter(page, '输入武将名或拼音...', fixtureHeroes.slice(0, 4));
  await enter(page, '输入战法名或拼音...', fixtureSkills.slice(0, 8));
  await page.getByRole('button', { name: '开始对局' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '第 1 轮：选择武将' })).toBeVisible();
};

const storedGame = (page) => page.evaluate(() =>
  JSON.parse(localStorage.getItem('gameProgress')).gameState
);

const forceAssignmentDraws = (page, draws) => page.addInitScript((values) => {
  const original = crypto.getRandomValues.bind(crypto);
  const key = 'playwright-assignment-draws';
  const pending = JSON.parse(sessionStorage.getItem(key) || JSON.stringify(values));
  crypto.getRandomValues = (array) => {
    if (array instanceof Uint32Array && array.length === 1 && pending.length) {
      array[0] = pending.shift();
      sessionStorage.setItem(key, JSON.stringify(pending));
      return array;
    }
    return original(array);
  };
}, draws);

const answerJson = (route, events) => route.fulfill({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ ok: true, accepted: events.length, duplicates: 0 }),
});

test('random assignment is fixed for the whole match and changes only on a new match', async ({ page }) => {
  const posts = [];
  await page.route('**/api/telemetry/assignments', async (route) => {
    const { events } = route.request().postDataJSON();
    posts.push(...events);
    await answerJson(route, events);
  });
  await forceAssignmentDraws(page, [0, 1]);
  await page.goto('/');
  await startFromSetup(page);
  await expect.poll(() => posts.length).toBe(1);
  const first = await storedGame(page);
  expect(first.experiment).toEqual({
    experiment_id: 'lineup-quality-v1',
    experiment_group: 'legacy',
  });
  expect(first.telemetry_session_id).toBe(posts[0].session_id);
  expect(posts[0]).toMatchObject({
    experiment_id: 'lineup-quality-v1',
    experiment_group: 'legacy',
    schema_version: 1,
  });

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: '第 1 轮：选择武将' })).toBeVisible();
  expect(await storedGame(page)).toEqual(first);
  await page.waitForTimeout(300);
  expect(posts).toHaveLength(1);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await startFromSetup(page);
  await expect.poll(() => posts.length).toBe(2);
  const second = await storedGame(page);
  expect(second.experiment.experiment_group).toBe('optimized');
  expect(second.telemetry_session_id).toBe(posts[1].session_id);
  expect(second.telemetry_session_id).not.toBe(first.telemetry_session_id);
});

test('a restored assigned match keeps its session on voluntary outcome telemetry', async ({ page }) => {
  const sessionId = 'be64bd87-50f8-48ff-bbe0-c6313723815e';
  const posts = [];
  await page.route('**/api/telemetry/matches', async (route) => {
    const { events } = route.request().postDataJSON();
    posts.push(...events);
    await answerJson(route, events);
  });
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
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    session_id: sessionId,
    stage: 6,
    outcomes: ['unknown', 'unknown', 'unknown'],
  });
});
