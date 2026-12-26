import { expect, test } from '@playwright/test';
test('智能整理分组、重试、盲标与刷新', async ({ page }) => {
  let count = 0;
  await page.route('**/api/organize', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { model: 'mock', host: 'test' } });
    count++;
    return count === 1
      ? route.fulfill({ status: 502 })
      : route.fulfill({ json: { genres: ['Blues'], year: 2008, moods: ['治愈'] } });
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  const open = () =>
    page
      .getByRole('button', { name: /智能整理/ })
      .first()
      .click();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByText('实验室', { exact: true }).click();
  await page.getByLabel(/下一批整理开启对照实验/).check();
  await page.getByLabel('关闭设置').click();
  await open();
  const dlg = page.getByRole('dialog', { name: '智能整理' });
  await expect(dlg.getByText(/实验室已启用/)).toBeVisible();
  await dlg.getByText('开始整理').click();
  await dlg.getByText('重试失败项').click({ timeout: 30000 });
  await expect(dlg.getByText(/失败 0 · 剩余 0/)).toBeVisible();
  const attempts = count;
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  await expect(dlg.getByText(/失败 0 · 剩余 0/)).toBeVisible();
  expect(count).toBe(attempts);
  await dlg.getByText(/实验分组/).click();
  await dlg.getByRole('button', { name: /测试集/ }).click();
  await expect(dlg.getByText(/蓝调/)).toHaveCount(0);
  const first = dlg.locator('article').first();
  await first.getByText('治愈', { exact: true }).click();
  await first.getByText('锁定标注并查看建议').click();
  await expect(dlg.getByText(/已评估 1 首/)).toBeVisible();
  await expect(first.getByText(/蓝调/)).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await dlg.getByText('导出实验报告 JSON').click();
  expect((await downloaded).suggestedFilename()).toContain('测试集');
  await dlg.getByRole('button', { name: /整理与训练/ }).click();
  await dlg.locator('article').first().getByText('曲风', { exact: true }).click();
  await dlg.getByText('确认写入所选字段').first().click();
  await expect(dlg.getByText(/已写入/).first()).toBeVisible();
  await dlg.getByText('撤销本批').click();
  await expect(dlg.getByText('已撤销 1 首')).toBeVisible();
});

test('同一首相同请求复用整理缓存，强制刷新才重新调用', async ({ page }) => {
  let count = 0;
  await page.route('**/api/organize', (r) => {
    if (r.request().method() === 'GET')
      return r.fulfill({ json: { model: 'mock', host: 'test' } });
    count++;
    expect(r.request().postDataJSON().network).toBe(false);
    return r.fulfill({ json: { moods: ['怀旧'] } });
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await page.locator('main li input[type=checkbox]').first().check();
  await page
    .getByRole('button', { name: /智能整理/ })
    .first()
    .click();
  const dlg = page.getByRole('dialog', { name: '智能整理' });
  for (const i of [0, 1, 2]) {
    if (i) await dlg.getByText('重新选歌').click();
    if (i === 2) {
      await dlg.getByText(/高级选项/).click();
      await dlg.getByLabel(/忽略缓存/).check();
    }
    await dlg.getByText('开始整理').click();
    await expect(dlg.getByText(/已分析 1 · 失败 0/)).toBeVisible();
    expect(count).toBe(i === 2 ? 2 : 1);
  }
});
