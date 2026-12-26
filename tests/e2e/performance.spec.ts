import { test, expect } from '@playwright/test';
test('旧归档迁移、搜索与滚动基准', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/');
  await page.waitForSelector('[aria-label="搜索歌曲"]');
  await page.evaluate(async () => {
    const path =
      performance
        .getEntriesByType('resource')
        .find((r) => r.name.includes('/src/store/useMusicStore.ts'))?.name ??
      '/src/store/useMusicStore.ts';
    const s = (await import(path)).useMusicStore.getState();
    const state = {
      songs: [
        { ...s.songs[0], id: 'old', title: '迁移验证', lrcRaw: '[00:01.00]旧歌词' },
      ],
      queue: ['old'],
      currentSongId: 'old',
    };
    localStorage.setItem('echo-archive-storage', JSON.stringify({ version: 2, state }));
    const req = indexedDB.open('echo-library-v1');
    await new Promise<void>((resolve) => {
      req.onsuccess = () => {
        const tx = req.result.transaction('data', 'readwrite');
        tx.objectStore('data').delete('echo-archive-storage');
        tx.oncomplete = () => resolve();
      };
    });
  });
  await page.reload();
  await expect(page.locator('main li')).toContainText('迁移验证');
  await page.reload();
  await expect(page.locator('main li')).toContainText('迁移验证');
  for (const n of [100, 500, 1000, 5000]) {
    const result = await page.evaluate(async (n) => {
      const path =
        performance
          .getEntriesByType('resource')
          .find((r) => r.name.includes('/src/store/useMusicStore.ts'))?.name ??
        '/src/store/useMusicStore.ts';
      const s = (await import(path)).useMusicStore;
      const song = s.getState().songs[0];
      const paint = () =>
        new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const start = performance.now();
      s.setState({
        songs: Array.from({ length: n }, (_, i) => ({
          ...song,
          id: 'bench' + i,
          title: '测试歌曲' + i,
          lrcRaw: '[00:01.00]测试歌词内容\n'.repeat(50),
        })),
        searchQuery: '',
      });
      await paint();
      const render = Math.round(performance.now() - start);
      const times = [];
      for (const q of ['测', '测试', '测试歌曲99', '']) {
        const t = performance.now();
        s.getState().setSearchQuery(q);
        await paint();
        times.push(Math.round(performance.now() - t));
      }
      const samples = [];
      if (n >= 1000)
        for (let i = 0; i < 20; i++) {
          const t = performance.now();
          s.getState().setSearchQuery(i % 2 ? '' : '测试歌曲' + (i % 9));
          await paint();
          samples.push(Math.round(performance.now() - t));
        }
      return {
        n,
        render,
        times,
        p95: samples.sort((a, b) => a - b)[18],
        rows: document.querySelectorAll('main li').length,
      };
    }, n);
    console.log(result);
    expect(result.rows).toBeLessThan(80);
    await page
      .locator('main')
      .evaluate((m) => (m.parentElement!.scrollTop = m.parentElement!.scrollHeight));
    await expect(page.locator('main li').last()).toContainText('测试歌曲' + (n - 1));
    await page.locator('main').evaluate((m) => (m.parentElement!.scrollTop = 0));
  }
  await page.reload();
  await expect(page.locator('main li').first()).toContainText('测试歌曲0');
  await expect(
    page
      .locator('main')
      .getByText(/5000 首/)
      .first(),
  ).toBeVisible();
});
