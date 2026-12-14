import { expect, test } from '@playwright/test';

test('filters the library, queues a track and plays audio', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('textbox', { name: '搜索歌曲' });
  await search.fill('不存在的歌');
  await expect(page.getByRole('status').filter({ hasText: '未找到歌曲' })).toBeVisible();
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(search).toHaveValue('');

  const availableTrack = page
    .getByRole('listitem')
    .filter({
      has: page.getByRole('button', { name: '加入队列', exact: true }),
    })
    .first();
  const title = await availableTrack.locator('p').first().innerText();
  const queuedTrack = page.getByRole('listitem').filter({
    has: page.getByText(title, { exact: true }),
  });
  await queuedTrack.getByRole('button', { name: '加入队列', exact: true }).click();
  await expect(queuedTrack.getByRole('button', { name: '已入队' })).toBeDisabled();
  await queuedTrack.getByRole('button', { name: '播放', exact: true }).click();
  const audio = page.locator('audio');
  await expect(audio).toHaveCount(1);
  await expect
    .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).currentTime))
    .toBeGreaterThan(0);
});

test('validates lyrics, saves a correction and exports it after reload', async ({
  page,
}) => {
  await page.goto('/');
  const track = page.getByRole('listitem').filter({ hasText: '夏夜微风与便利店' });
  await track.getByRole('button', { name: '校对歌词' }).click();
  const editor = page.getByRole('dialog', { name: '歌词工作台' });
  const draft = editor.getByRole('textbox', { name: 'LRC 歌词' });
  await draft.fill('[00:00.00]正常行\n[00:99.00]非法秒数');
  await editor.getByRole('button', { name: '保存歌词' }).click();
  await expect(editor.getByRole('alert')).toContainText('秒数');

  const revised = '[00:00.00]校对后的第一句\n[00:02.00]校对后的第二句';
  await draft.fill(revised);
  await editor.getByRole('button', { name: '保存歌词' }).click();
  await editor.getByRole('button', { name: '关闭' }).click();
  await expect(editor).toBeHidden();
  await page.reload();
  await track.getByRole('button', { name: '校对歌词' }).click();
  await expect(draft).toHaveValue(revised);
  const download = page.waitForEvent('download');
  await editor.getByRole('button', { name: '导出 LRC' }).click();
  expect((await download).suggestedFilename()).toBe('夏夜微风与便利店.lrc');
});
