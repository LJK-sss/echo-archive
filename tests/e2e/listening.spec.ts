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
  await page.getByText('学习记录与评估').click();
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
test('演示曲目听过半也会首次弹出听后卡片', async ({ page }) => {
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
  await expect(card.getByText('已听过半')).toBeVisible();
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
  await dialog.getByText('高级选项').click();
  await expect(dialog.getByLabel(/联网核对/)).not.toBeChecked();
  await dialog.getByLabel(/联网核对/).check();
  await dialog.getByText('开始整理').click();
  expect(sent).toBe(0);
  page.once('dialog', (d) => d.accept());
  await dialog.getByText('开始整理').click();
  await expect(dialog.getByText(/与目录冲突/)).toBeVisible();
  await expect(dialog.getByRole('link')).toHaveAttribute('href', /music.apple.com/);
  expect(sent).toBe(1);
});
for (const enabled of [true, false]) {
  test('实际播放 WAV 过半并重开，学习开关 ' + enabled, async ({ page }) => {
    test.setTimeout(45000);
    if (!enabled) await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page
      .getByLabel('导入本地音频和同名 LRC')
      .setInputFiles('public/audio/song-01.wav');
    const row = page.getByRole('listitem').filter({ hasText: 'song-01' });
    await expect(row).toBeVisible();
    await page.evaluate(async (enabled) => {
      const path = performance
        .getEntriesByType('resource')
        .find((x) => x.name.includes('/src/services/learning.ts'))!.name;
      (await import(path)).useLearning.setState({ enabled });
      document.querySelector('audio')!.muted = true;
    }, enabled);
    await row.getByRole('button', { name: '播放 song-01', exact: true }).click();
    const card = page.getByLabel('听后标注');
    await expect(card).toBeVisible({ timeout: 22000 });
    expect(
      await page
        .locator('audio')
        .first()
        .evaluate((el: HTMLAudioElement) => el.currentTime / el.duration),
    ).toBeGreaterThanOrEqual(0.49);
    await card.getByText('伤感', { exact: true }).click();
    await card.getByText('保存标签').click();
    await expect(card.getByText('已保存听后标注')).toBeVisible();
    await page.reload();
    await expect(row).toBeVisible();
    expect((await learning(page)).examples).toBe(enabled ? 1 : 0);
    const saved = await page.evaluate(async () => {
      const path = performance
        .getEntriesByType('resource')
        .find((x) => x.name.includes('/src/store/useMusicStore.ts'))!.name;
      return (await import(path)).useMusicStore
        .getState()
        .songs.find((s: { title: string }) => s.title === 'song-01');
    });
    expect(saved.moods).toEqual(['伤感']);
    expect(saved.moodOrigin).toBe('listen');
  });
}
test('撤销仅移除本次反馈，保留随后改动和已满的学习窗口', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  await arm(page, 55);
  const card = page.getByLabel('听后标注');
  await card.getByText('伤感').click();
  await page.evaluate(async () => {
    const path = performance
      .getEntriesByType('resource')
      .find((x) => x.name.includes('/src/services/learning.ts'))!.name;
    const store = (await import(path)).useLearning;
    store.setState({
      examples: Array.from({ length: 500 }, (_, i) => ({
        id: String(i),
        actual: [],
        prediction: [],
        positive: [],
        negative: [],
        features: [],
        weight: 0.3,
        baseline: [],
      })),
    });
  });
  await card.getByText('保存标签').click();
  await expect(card.getByText('已保存听后标注')).toBeVisible();
  await page.evaluate(async () => {
    const path = performance
      .getEntriesByType('resource')
      .find((x) => x.name.includes('/src/store/useMusicStore.ts'))!.name;
    const store = (await import(path)).useMusicStore;
    const s = store.getState();
    const currentSong = { ...s.currentSong, lrcRaw: '[00:00.00]稍后修正' };
    store.setState({
      songs: s.songs.map((x: { id: string }) =>
        x.id === currentSong.id ? currentSong : x,
      ),
      currentSong,
    });
  });
  await card.getByText('撤销', { exact: true }).click();
  await expect(page.getByText('已撤销这次听后标注')).toBeVisible();
  await page.reload();
  await page.waitForSelector('main li');
  const data = await page.evaluate(async () => {
    const mod = async (n: string) =>
      import(
        performance.getEntriesByType('resource').find((x) => x.name.includes(n + '.ts'))!
          .name
      );
    const samples = (await mod('services/learning')).useLearning.getState().examples;
    return [
      (await mod('store/useMusicStore')).useMusicStore.getState().currentSong.lrcRaw,
      samples.length,
      samples[0].id,
      samples[499].id,
    ];
  });
  expect(data).toEqual(['[00:00.00]稍后修正', 500, '0', '499']);
});
test('写入失败不会显示保存成功', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  await arm(page, 55);
  const card = page.getByLabel('听后标注');
  await card.getByText('伤感').click();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('test', 'QuotaExceededError');
    };
  });
  await card.getByText('保存标签').click();
  await expect(page.getByText(/标注未能完整写入/)).toBeVisible();
  await expect(card.getByText('已保存听后标注')).toHaveCount(0);
});

test('推荐窗口挡住听后卡片时延后显示，逐首模式不限抽样次数', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  await page.evaluate(() => {
    sessionStorage.setItem('echo-asks', '3');
    const dialog = document.createElement('dialog');
    dialog.id = 'blocker';
    document.body.append(dialog);
    dialog.showModal();
  });
  await arm(page, 65);
  const card = page.getByLabel('听后标注');
  await expect(card).toHaveCount(0);
  await page.locator('#blocker').evaluate((el) => el.remove());
  await expect(card).toBeVisible();
  expect((await learning(page)).askStats.shown).toBe(1);
});
test('全选收起行按钮，一键采纳保留手工标签和取消勾选，刷新后仍有效', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  await page.evaluate(async () => {
    const path = performance
      .getEntriesByType('resource')
      .find((x) => x.name.includes('/src/store/useMusicStore.ts'))!.name;
    const store = (await import(path)).useMusicStore;
    const songs = store.getState().songs.map((s: object, i: number) => ({
      ...s,
      autoMoods: i !== 0 && i !== 3,
      moodOrigin: i === 0 ? 'edit' : i === 3 ? 'batch' : undefined,
      moods: ['平静'],
      moodSuggestion: { tags: ['轻快', '怀旧'], source: 'local', evidence: [] },
    }));
    store.setState({ songs });
  });
  await page.getByLabel('全选当前结果').check();
  await expect(page.locator('[data-row-actions]')).toHaveCount(0);
  await page.getByLabel('批量推荐情绪').click();
  const modal = page.getByRole('dialog', { name: '情绪推荐' });
  const row = modal.locator('article').nth(1);
  await row.getByRole('button', { name: '怀旧', exact: true }).click();
  await modal.getByRole('button', { name: /一键采纳/ }).click();
  await expect(modal.getByText(/已采纳 .*首/)).toBeVisible();
  await page.reload();
  await page.waitForSelector('main li');
  const songs = await page.evaluate(async () => {
    const path = performance
      .getEntriesByType('resource')
      .find((x) => x.name.includes('/src/store/useMusicStore.ts'))!.name;
    return (await import(path)).useMusicStore.getState().songs;
  });
  expect(songs[0]).toMatchObject({ moods: ['平静'], moodOrigin: 'edit' });
  expect(songs[1]).toMatchObject({ moods: ['轻快'], moodOrigin: 'batch' });
  expect(songs[2]).toMatchObject({ moods: ['轻快', '怀旧'], moodOrigin: 'batch' });
  expect(songs[3].moods).toEqual(['平静', '轻快', '怀旧']);
});
