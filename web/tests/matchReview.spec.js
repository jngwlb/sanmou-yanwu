const { test, expect } = require('@playwright/test');
const { seedGame, makeGameState, fixtureHeroes, fixtureSkills } = require('./helpers');
const matchups = require('../public/game-data/matchups.json');

test('a complete three-team support candidate is reappraised against real matchups', async ({ page }) => {
  await seedGame(page, makeGameState({
    roundNumber: 10,
    heroes: fixtureHeroes.slice(0, 9),
    skills: fixtureSkills.slice(0, 18),
  }));
  await page.getByRole('button', { name: '推荐支援战法' }).first().click();
  const dialog = page.getByRole('dialog', { name: '推荐支援战法' });
  await expect(dialog.getByRole('list', { name: '候选战法组合' })).toBeVisible({ timeout: 90000 });
  await dialog.getByRole('button', { name: '复评整场至少赢两队' }).click();
  await expect(dialog.getByRole('list', { name: '整场候选结果' })).toBeVisible({ timeout: 180000 });
  const rows = dialog.getByTestId('match-candidate-result');
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  expect(await rows.count()).toBeLessThanOrEqual(4);
  await expect(rows.first()).toContainText(/至少赢两队：\d+%/);
  await expect(rows.first()).toContainText(/三队模拟得分率：\d+% \/ \d+% \/ \d+%/);
  await expect(dialog.getByText(/条件独立近似，平局按半胜/)).toBeVisible();
  await expect(dialog.getByText(`覆盖 ${matchups.coveredObservations} / ${matchups.observations} 次完整比赛观察`)).toBeVisible();
  await dialog.getByRole('button', { name: '将整场首选设为支援战法' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('★ 支援', { exact: true })).toHaveCount(2);
});
