const { test, expect } = require('@playwright/test');
const { database, makeGameState, seedGame } = require('./helpers');

const HEROES = ['刘备', '张飞', '诸葛亮', '赵云', '马超', '曹操', '关羽'];
const SKILLS = [
  '乐不思蜀', '暗渡阴平', '恩威并行', '未雨绸缪', '诱敌深入', '风助火势', '瞋目横矛',
  '掠阵破军', '及锋而试', '调和阴阳', '蹈锋饮血', '践墨随敌', '机变无穷', '潜龙在渊',
  '御敌临前', '虎步连环', '神略制变', '惩前毖后',
];

const flatten = (teams, key) => teams.flatMap((team) => team[key]);

async function runFill(page, variant = 'optimized') {
  const layoutHeroes = [...HEROES, '', ''];
  const layoutSkills = [
    ...HEROES.slice(0, 6).flatMap((_, index) => SKILLS.slice(2 * index, 2 * index + 2)),
    SKILLS[12], '', '', '', '', '',
  ];
  const input = {
    layoutHeroes,
    layoutSkills,
    heroes: HEROES,
    skills: [...SKILLS.slice(0, 13), database.heroes['关羽'].skill],
  };
  const output = await page.evaluate(async ({ request, group }) => {
    const { runLineup } = await import('/src/services/lineupClient.ts');
    return runLineup('fill', request, undefined, group);
  }, { request: input, group: variant });
  return { input, output };
}

test.describe('lineup legality through production worker requests', () => {
  test('pick previews contain only visible carried skills and reevaluate to the same scores', async ({ page }) => {
    await page.goto('/');
    const result = await page.evaluate(async ({ heroes, skills }) => {
      const { runLineup } = await import('/src/services/lineupClient.ts');
      const picked = await runLineup('pick', {
        heroes,
        skills: skills.slice(0, 9),
        options: [skills.slice(9, 12), skills.slice(12, 15), skills.slice(15, 18)],
        kind: 'skill',
      });
      const evaluated = [];
      for (const option of picked.options) {
        const layoutHeroes = option.teams.flatMap((team) => team.heroes);
        const layoutSkills = option.teams.flatMap((team) =>
          team.heroes.flatMap((hero, slot) => (hero ? team.skills.slice(2 * slot, 2 * slot + 2) : ['', '']))
        );
        evaluated.push(await runLineup('evaluate', { layoutHeroes, layoutSkills }));
      }
      return { picked, evaluated };
    }, { heroes: HEROES.slice(0, 3), skills: SKILLS });

    result.picked.options.forEach((option, index) => {
      const orphaned = [];
      option.teams.forEach((team) => {
        team.heroes.forEach((hero, slot) => {
          if (!hero && team.skills.slice(2 * slot, 2 * slot + 2).some(Boolean)) orphaned.push([team, slot]);
        });
      });
      expect(orphaned).toEqual([]);
      expect(result.evaluated[index].strengths).toEqual(option.teams.map((team) => team.strength));
    });
  });

  test('legacy and optimized requests execute different baseline and current algorithms', async ({ page }) => {
    await page.goto('/');
    const legacy = await runFill(page, 'legacy');
    const optimized = await runFill(page, 'optimized');
    expect(legacy.output.teams).not.toEqual(optimized.output.teams);
    expect(flatten(legacy.output.teams, 'skills')).toContain(database.heroes['关羽'].skill);
    expect(flatten(optimized.output.teams, 'skills')).not.toContain(database.heroes['关羽'].skill);
  });

  test('fill preserves locked cards and leaves a signature conflict empty', async ({ page }) => {
    await page.goto('/');
    const { input, output } = await runFill(page);
    expect(flatten(output.teams, 'heroes')).toEqual(input.layoutHeroes);
    const skills = flatten(output.teams, 'skills');
    input.layoutSkills.forEach((skill, slot) => {
      if (skill) expect(skills[slot]).toBe(skill);
    });
    expect(skills[12]).toBe(SKILLS[12]);
    expect(skills[13]).toBe('');
    expect(skills).not.toContain(database.heroes['关羽'].skill);
  });

  test('the builder explains why an illegal remaining skill cannot be filled', async ({ page }) => {
    const placed = HEROES.map((hero, index) => ({ hero, skills: SKILLS.slice(2 * index, 2 * index + 2) }));
    placed[6].skills[1] = null;
    const layout = [placed.slice(0, 3), placed.slice(3, 6), placed.slice(6)];
    await page.addInitScript((stored) => {
      localStorage.setItem('teamBuilder', stored);
    }, JSON.stringify({ version: 4, mode: 'manual', poolKey: '', layout }));
    await seedGame(
      page,
      makeGameState({
        roundNumber: 10,
        heroes: HEROES,
        skills: [...SKILLS.slice(0, 13), database.heroes['关羽'].skill],
      }),
      { set1: [], set2: [], set3: [] }
    );
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(builder.getByRole('button', { name: '自动分配剩余格子' })).toBeDisabled();
    await expect(builder).toContainText('剩余战法与空位武将的自带战法重复，相关格子保持为空');
    await expect(builder.getByRole('button', { name: `队伍三关羽战法2：空` })).toBeVisible();
  });
});
