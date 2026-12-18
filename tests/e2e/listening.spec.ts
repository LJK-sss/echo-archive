import { test, expect, type Page } from '@playwright/test';
async function arm(page: Page, n: number) {
  await page.evaluate(async (n) => {
    const path = performance
      .getEntriesByType('resource')
      .find((x) => x.name.includes('/src/store/useMusicStore.ts'))!.name;
    const store = (await import(path)).useMusicStore;
    const s = store.getState();
    const target = s.currentSong;
    const track = {
      ...target,
      moods: ['轻快'],
      autoMoods: true,
      moodOrigin: undefined,
      moodSuggestion: {
        tags: ['轻快'],
        baseline: ['伤感'],
        source: 'local',
        baseScores: { 轻快: 2 },
        evidence: [],
      },
    };
    store.setState({
      currentSong: track,
      songs: s.songs.map((x: { id: string }) => (x.id === target.id ? track : x)),
    });
    const el = document.querySelector('audio')!;
    Object.defineProperties(el, {
      duration: { value: 100, configurable: true },
      played: {
        value: { length: 1, start: () => 0, end: () => n },
        configurable: true,
      },
    });
    el.dispatchEvent(new Event('loadstart'));
    el.dispatchEvent(new Event('timeupdate'));
  }, n);
}
async function learning(page: Page) {
  return page.evaluate(async () => {
    const path = performance
      .getEntriesByType('resource')
      .find((x) => x.name.includes('/src/services/learning.ts'))!.name;
    const state = (await import(path)).useLearning.getState();
    return {
      examples: state.examples.length,
      reminders: state.reminders,
      askStats: state.askStats,
      lastFrozen: state.examples.length
        ? state.examples[state.examples.length - 1].frozen
        : undefined,
    };
  });
}
// 清掉本轮会话节流与最近询问记录，模拟下一段独立听歌，只保留计数。
async function rearm(page: Page) {
  await page.evaluate(async () => {
    sessionStorage.removeItem('echo-asks');
    sessionStorage.removeItem('echo-asked-at');
    const path = performance
      .getEntriesByType('resource')
      .find((x) => x.name.includes('/src/services/learning.ts'))!.name;
    const learning = (await import(path)).useLearning;
    const state = learning.getState();
    const stats = state.askStats;
    learning.setState({
      snoozed: {},
      askStats: stats ? { ...stats, recent: [] } : stats,
    });
  });
}
test('听满五成后自主标注，跳进度不触发，保存并刷新保留', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  await arm(page, 20);
  const card = page.getByLabel('听后标注');
  await expect(card).toHaveCount(0);
  await arm(page, 45);
  await expect(card).toHaveCount(0);
  await arm(page, 55);
  await expect(card).toBeVisible();
  await expect(card.getByText('基础建议与个性化建议不一致')).toBeVisible();
  await expect(card.locator('[aria-pressed=true]')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByText('伤感').click();
  await card.getByText('保存标签').click();
  await expect(card.getByText('已保存听后标注')).toBeVisible();
  await expect
    .poll(async () => (await learning(page)).askStats)
    .toMatchObject({ shown: 1, modified: 1, confirmed: 0, skipped: 0 });
  await page.reload();
  await page.waitForSelector('main li');
  const after = await learning(page);
  expect(after.examples).toBe(1);
  expect(after.askStats).toMatchObject({ shown: 1, modified: 1 });
  expect(after.lastFrozen).toMatchObject({
    baseline: ['伤感'],
    personal: ['轻快'],
    rules: 'mood-rules-2',
  });
  expect(
    await page.evaluate(async () => {
      const path = performance
        .getEntriesByType('resource')
        .find((x) => x.name.includes('/src/services/learning.ts'))!.name;
      return (await import(path)).useLearning.getState().examples.at(-1)?.source;
    }),
  ).toBe('listen');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: /数据统计/ }).click();
  await expect(page.getByText('听后提问 · 共显示 1 次')).toBeVisible();
  await expect(page.getByText('跳过 0 次 · 确认 0 次 · 修改 1 次')).toBeVisible();
  await expect(page.getByText('样本还少（只有 1 次）')).toBeVisible();
  await expect(page.getByText('最近变化 · 最近 1 条 / 共 1 条反馈')).toBeVisible();
  await expect(page.getByText(/预测 轻快 → 你的选择 伤感/)).toBeVisible();
  await expect(page.getByText('独立评估 · 反馈前冻结预测')).toBeVisible();
  await expect(page.getByText(/盲测可配对 1 首/)).toBeVisible();
});
test('跳过、关闭提醒只记次数，保存后可撤销恢复', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  const card = page.getByLabel('听后标注');
  await arm(page, 81);
  await expect(card).toBeVisible();
  await card.getByLabel('跳过').click();
  await expect(card).toHaveCount(0);
  expect(await learning(page)).toMatchObject({
    examples: 0,
    askStats: { shown: 1, skipped: 1, modified: 0 },
  });
  await rearm(page);
  await arm(page, 81);
  await expect(card).toBeVisible();
  await expect(card.getByText('基础建议与个性化建议不一致')).toBeVisible();
  await card.getByText('伤感').click();
  await card.getByText('保存标签').click();
  await expect(card.getByText('已保存听后标注')).toBeVisible();
  expect(await learning(page)).toMatchObject({
    examples: 1,
    askStats: { shown: 2, skipped: 1, modified: 1 },
  });
  await card.getByRole('button', { name: '撤销' }).click();
  await expect(card).toHaveCount(0);
  expect(await learning(page)).toMatchObject({
    examples: 0,
    askStats: { shown: 2, skipped: 1, modified: 0 },
  });
  expect(
    await page.evaluate(async () => {
      const path = performance
        .getEntriesByType('resource')
        .find((x) => x.name.includes('/src/store/useMusicStore.ts'))!.name;
      const store = (await import(path)).useMusicStore;
      return store.getState().currentSong?.moods;
    }),
  ).toEqual(['轻快']);
  await rearm(page);
  await arm(page, 81);
  await expect(card).toBeVisible();
  await card.getByText('不再提醒').click();
  await expect(card).toHaveCount(0);
  expect(await learning(page)).toMatchObject({
    reminders: false,
    askStats: { shown: 3, dismissed: 1 },
  });
});
test('演示曲目听完也会首次弹出听后卡片', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  await page.evaluate(() => {
    const el = document.querySelector('audio')!;
    Object.defineProperties(el, {
      duration: { value: 100, configurable: true },
      played: {
        value: { length: 1, start: () => 0, end: () => 55 },
        configurable: true,
      },
    });
    el.dispatchEvent(new Event('timeupdate'));
  });
  const card = page.getByLabel('听后标注');
  await expect(card).toBeVisible();
  await expect(card.getByText('第一次听完整首')).toBeVisible();
});
test('联网核对须主动启用，展示版本来源和冲突', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/organize', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { model: 'mock', host: 'test' } });
    if (route.request().postDataJSON().network) sent++;
    return route.fulfill({
      json: {
        suggestions: { year: 2021 },
        reference: {
          id: '1122782283',
          apple: true,
          year: 2000,
          tags: ['Alternative'],
          basis: '歌名、歌手、时长',
        },
        web: true,
      },
    });
  });
  await page.goto('/');
  await page.locator('main li input[type=checkbox]').first().check();
  await page.getByRole('button', { name: /智能整理/ }).click();
  const dialog = page.getByRole('dialog', { name: '智能整理' });
  await expect(dialog.getByLabel(/联网核对/)).not.toBeChecked();
  await dialog.getByLabel(/联网核对/).check();
  await dialog.getByText('开始模型增强').click();
  expect(sent).toBe(0);
  page.once('dialog', (d) => d.accept());
  await dialog.getByText('开始模型增强').click();
  await expect(dialog.getByText(/与目录冲突/)).toBeVisible();
  await expect(dialog.getByRole('link')).toHaveAttribute('href', /music.apple.com/);
  expect(sent).toBe(1);
});
