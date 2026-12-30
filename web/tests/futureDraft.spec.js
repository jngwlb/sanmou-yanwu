const { test, expect } = require('@playwright/test');
const { seedGame, makeGameState, fixtureHeroes, fixtureSkills } = require('./helpers');

test('future draft review uses the real worker without changing the current recommendation', async ({ page }) => {
  const options = [
    fixtureHeroes.slice(4, 7),
    fixtureHeroes.slice(7, 10),
    fixtureHeroes.slice(10, 13),
  ];
  await seedGame(
    page,
    makeGameState({
      roundNumber: 1,
      heroes: fixtureHeroes.slice(0, 4),
      skills: fixtureSkills.slice(0, 8),
    }),
    { set1: options[0], set2: options[1], set3: options[2] }
  );

  const recommendation = page.getByText(/^推荐：第 \d 组$/);
  await expect(recommendation).toBeVisible({ timeout: 60000 });
  const originalRecommendation = await recommendation.textContent();
  await expect(page.getByTestId('future-draft-option')).toHaveCount(0);

  await page.getByRole('button', { name: '评估后续补强' }).click();
  await expect(page.getByTestId('future-draft-option')).toHaveCount(3, { timeout: 120000 });
  await expect(page.getByText('8 个共用随机情景，假设后续两轮直接获得情景卡包；不代表真实发牌概率，不改变当前推荐。')).toBeVisible();
  await expect(page.getByRole('list', { name: '后续补强结果' })).toContainText('未来内部均分');
  await expect(recommendation).toHaveText(originalRecommendation);
});
