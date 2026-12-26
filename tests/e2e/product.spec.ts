import { test, expect, type Page } from '@playwright/test';
async function settings(page: Page) {
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByText('备份与恢复', { exact: true }).click();
}
test('备份跨浏览器恢复音频与歌词、预览重复项和拒绝损坏文件', async ({
  page,
  browser,
}) => {
  await page.goto('/');
  await page.getByLabel('导入本地音频和同名 LRC').evaluate(async (element) => {
    const wav = await fetch('/audio/song-01.wav').then((r) => r.blob());
    const files = new DataTransfer();
    files.items.add(new File([wav], '恢复测试.wav', { type: 'audio/wav' }));
    files.items.add(new File(['[00:00.00]测试文字'], '恢复测试.lrc'));
    (element as HTMLInputElement).files = files.files;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByText('恢复测试', { exact: true }).first()).toBeVisible();
  await settings(page);
  const exportFile = async () => {
    const download = page.waitForEvent('download');
    await page.getByText('导出备份', { exact: true }).click();
    return (await download).path();
  };
  const full = await exportFile();
  await page.getByLabel('包含导入的音频').uncheck();
  const small = await exportFile();
  const other = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await other.goto(page.url());
    await other.waitForSelector('main li');
    await settings(other);
    const picker = other.locator('input[accept=".echo"]');
    await picker.setInputFiles({
      name: 'bad.echo',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('bad'),
    });
    await expect(other.getByText(/文件无效或不完整/)).toBeVisible();
    await picker.setInputFiles(small);
    await expect(other.getByText(/缺音频跳过 1 首/)).toBeVisible();
    await picker.setInputFiles(full);
    await expect(other.getByText(/新增 1 首.*缺音频跳过 0 首/)).toBeVisible();
    expect(
      await other.locator('dialog[open]').evaluate((e) => e.scrollWidth <= e.clientWidth),
    ).toBe(true);
    other.once('dialog', (d) => d.accept());
    await other.getByText('确认恢复', { exact: true }).click();
    const row = other.getByRole('listitem').filter({ hasText: '恢复测试' });
    await expect(row).toBeVisible();
    await other.setViewportSize({ width: 1400, height: 900 });
    await row.getByRole('button', { name: /^播放 / }).click();
    await expect
      .poll(() =>
        other
          .locator('audio')
          .first()
          .evaluate((a) => (a as HTMLAudioElement).currentTime),
      )
      .toBeGreaterThan(0);
    await row.getByRole('button', { name: '校对歌词' }).click();
    await expect(other.getByRole('textbox', { name: 'LRC 歌词' })).toHaveValue(
      '[00:00.00]测试文字',
    );
    await other.getByRole('textbox', { name: 'LRC 歌词' }).fill('[00:00.00]新版');
    await other.getByRole('button', { name: '保存歌词' }).click();
    await other.getByRole('button', { name: '关闭', exact: true }).click();
    await settings(other);
    await picker.setInputFiles(full);
    await expect(other.getByText(/新增 0 首.*缺音频跳过 0 首/)).toBeVisible();
    await expect(other.getByText('确认恢复', { exact: true })).toBeDisabled();
    await picker.setInputFiles(small);
    await other.getByLabel('用备份更新重复记录的资料和歌单').check();
    other.once('dialog', (d) => d.accept());
    await other.getByText('确认恢复', { exact: true }).click();
    await row.getByRole('button', { name: '校对歌词' }).click();
    await expect(other.getByRole('textbox', { name: 'LRC 歌词' })).toHaveValue(
      '[00:00.00]测试文字',
    );
  } finally {
    await other.close();
  }
});
test('点歌依据与今日命中率区分首轮解析和再次命中', async ({ page }) => {
  await page.route('**/api/dj', (r) =>
    r.fulfill({ json: { scene: '拼模型', moods: ['怀旧'] } }),
  );
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await page.getByRole('button', { name: 'AI 点歌', exact: true }).first().click();
  const text = page.getByLabel('点歌描述');
  await text.fill('我在拼模型');
  await text.press('Enter');
  await expect(page.getByText(/AI 理解 · 本地选歌/)).toBeVisible();
  await page.locator('summary[aria-label^="推荐依据"]').first().click();
  await expect(page.getByText(/命中情绪 · 怀旧/).first()).toBeVisible();
  await text.press('Enter');
  await expect(page.getByText(/本地记忆 · 未调用模型/)).toBeVisible();
  await page.getByRole('button', { name: /数据统计/ }).click();
  await page.getByText('学习记录与评估').click();
  await expect(page.getByText('记忆命中率').locator('..')).toContainText('50%');
});
