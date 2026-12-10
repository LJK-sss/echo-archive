import { expect, test } from '@playwright/test';

test.describe('EchoArchive Day 0 skeleton smoke tests', () => {
  test('renders sidebar client shell, switches tabs, and toggles light/dark theme', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'EchoArchive' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '我的本地曲库' })).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.getByRole('button', { name: /发现 \/ AI 点歌/ }).click();
    await expect(page.getByRole('heading', { name: '发现 / AI 场景点歌' })).toBeVisible();

    await page.getByRole('button', { name: /数据统计/ }).click();
    await expect(page.getByRole('heading', { name: '曲库归档洞察' })).toBeVisible();

    await page.getByRole('button', { name: '浅色', exact: true }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });
});
