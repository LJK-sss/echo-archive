import { test, expect } from '@playwright/test';
test('听满八成后自主标注，跳进度不触发，保存并刷新', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('main li');
  const tick = async (n: number) =>
    page.evaluate(async (n) => {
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
        moodSuggestion: {
          tags: ['轻快'],
          baseline: ['轻快'],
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
      el.dispatchEvent(new Event('timeupdate'));
    }, n);
  await tick(20);
  const card = page.getByLabel('听后标注');
  await expect(card).toHaveCount(0);
  await tick(81);
  await expect(card).toBeVisible();
  await expect(card.locator('[aria-pressed=true]')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByText('伤感').click();
  await card.getByText('保存标签').click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await page.waitForSelector('main li');
  expect(
    await page.evaluate(async () => {
      const path = performance
        .getEntriesByType('resource')
        .find((x) => x.name.includes('/src/services/learning.ts'))!.name;
      return (await import(path)).useLearning.getState().examples.at(-1)?.source;
    }),
  ).toBe('listen');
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
