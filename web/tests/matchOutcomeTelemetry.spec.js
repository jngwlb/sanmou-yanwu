const { test, expect } = require('@playwright/test');
const { seedGame, makeGameState, fixtureHeroes, fixtureSkills } = require('./helpers');
const model = require('../public/game-data/lineup_model.json');
const emptyOutcomes = require('../public/game-data/match_outcomes.json');

const ENDPOINT = '**/api/telemetry/matches';

const startAfterRoundSix = async (page) => {
  await seedGame(
    page,
    makeGameState({
      roundNumber: 7,
      heroes: fixtureHeroes.slice(0, 7),
      skills: fixtureSkills.slice(0, 14),
    }),
    { set1: [], set2: [], set3: [] }
  );
  await expect(page.getByRole('region', { name: '第 6 阶段赛果回填' })).toBeVisible();
};

const choose = async (page, label, option) => {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test('match results are sent only after an explicit fully unknown submission', async ({ page }) => {
  const posts = [];
  await page.route(ENDPOINT, async (route) => {
    posts.push(route.request().postDataJSON().events);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, accepted: 1, duplicates: 0 }),
    });
  });
  await startAfterRoundSix(page);
  await page.waitForTimeout(300);
  expect(posts).toEqual([]);

  await page.getByRole('button', { name: '提交第 6 阶段赛果' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toHaveLength(1);
  expect(posts[0][0]).toMatchObject({
    stage: 6,
    schema_version: 1,
    model_version: model.version,
    outcomes: ['unknown', 'unknown', 'unknown'],
    pairings: [0, 0, 0],
    adopted: 'unknown',
  });
  await expect(page.getByText('已提交；同一阶段重复提交不会重复计数。')).toBeVisible();
  await expect(page.getByRole('button', { name: '提交第 6 阶段赛果' })).toBeDisabled();

  await page.reload();
  await page.waitForTimeout(300);
  expect(posts).toHaveLength(1);
});

test('incomplete pairings stay local until all three opponent slots are known', async ({ page }) => {
  const posts = [];
  await page.route(ENDPOINT, async (route) => {
    posts.push(route.request().postDataJSON().events);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, accepted: 1, duplicates: 0 }),
    });
  });
  await startAfterRoundSix(page);
  await choose(page, '第 1 队结果', '胜');
  await choose(page, '第 2 队结果', '负');
  await choose(page, '第 3 队结果', '胜');
  await choose(page, '第 1 队对手槽位', '对手第 1 队');
  await page.getByRole('button', { name: '提交第 6 阶段赛果' }).click();
  await expect(page.getByText('三队对位请全部填为不同的对手槽位，或全部保留未知。')).toBeVisible();
  expect(posts).toEqual([]);

  await choose(page, '第 2 队对手槽位', '对手第 2 队');
  await choose(page, '第 3 队对手槽位', '对手第 3 队');
  await choose(page, '是否按推荐上阵', '是');
  await page.getByRole('button', { name: '提交第 6 阶段赛果' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0][0]).toMatchObject({
    outcomes: ['win', 'loss', 'win'],
    pairings: [1, 2, 3],
    adopted: 'yes',
  });
});

test('analytics renders the shipped zero-result artifact without inventing a rate', async ({ page }) => {
  await page.route('**/game-data/match_outcomes.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyOutcomes),
    })
  );
  await page.goto('/analytics');
  await expect(page.getByTestId('match-outcome-analytics')).toBeVisible();
  await expect(page.getByText('暂无真实赛果回填')).toBeVisible();
  await expect(page.getByText('观察性关联，不能据此推断因果。')).toBeVisible();
  await expect(page.getByTestId('experiment-outcome-analytics')).toBeVisible();
  await expect(page.getByText('真实晋级率与整场胜率待积累，当前没有可统计的随机分组赛果。')).toBeVisible();
});
