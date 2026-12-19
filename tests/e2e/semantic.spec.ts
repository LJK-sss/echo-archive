import { test, expect } from '@playwright/test';
test('真实本地 BGE 语义复用，否定条件绕过，清空后不复用', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/dj', (route) => {
    calls++;
    return route.fulfill({ json: { moods: ['怀旧'], scene: '作业' } });
  });
  await page.goto('/');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'AI 点歌', exact: true }).click();
  const ask = async (text: string) => {
    const field = page.getByLabel('点歌描述');
    await field.fill(text);
    await field.press('Enter');
    await expect(page.getByText('调整偏好')).toBeVisible({ timeout: 20000 });
  };
  await ask('适合做作业的音乐');
  await ask('想听适合写作业的音乐');
  await expect(page.getByText(/本地语义匹配 · 未调用模型/)).toBeVisible();
  expect(calls).toBe(1);
  await ask('想听适合写作业的音乐，不要英语');
  expect(calls).toBe(2);
  page.once('dialog', (d) => d.accept());
  await page.getByText('清空点歌记忆').click();
  await ask('适合做作业的音乐');
  expect(calls).toBe(3);
});
test('关闭云端后陌生描述留在本机', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/dj', (r) => {
    calls++;
    return r.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'AI 点歌', exact: true }).click();
  await page.getByLabel('点歌描述').fill('写作业');
  await page.getByLabel('提交 AI 点歌').click();
  await expect(page.getByText(/仅本地匹配 · 可在数据统计/)).toBeVisible();
  expect(calls).toBe(0);
});
