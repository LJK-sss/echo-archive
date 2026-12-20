import { expect, test } from '@playwright/test';

const alignApi = 'http://127.0.0.1:8765';

const health = {
  status: 'ok',
  gpu: { available: true, name: 'Mock GPU (模拟)' },
  ffmpegReady: true,
  tifaReady: true,
  whisperReady: false,
  strategies: ['lrc_anchor', 'tifa_global'],
  inputModes: ['txt', 'lrc'],
  presets: {},
  languages: ['zh', 'zh+en', 'ja', 'yue'],
};

const alignedLrcRaw = '[00:00.80]模拟对齐第一句\n[00:02.50]模拟对齐第二句';

function completedResult() {
  return {
    alignedLrcRaw,
    lines: [
      { index: 0, beginSec: 0.8, endSec: 2.2, text: '模拟对齐第一句', issues: [] },
      { index: 1, beginSec: 2.5, endSec: 4.0, text: '模拟对齐第二句', issues: [] },
    ],
    healthReport: {
      totalLines: 2,
      badScore: 0,
      zeroStartCount: 0,
      early3Count: 0,
      introSqueeze: false,
      teleportCount: 0,
      stretchCount: 0,
      overlapCount: 0,
      overlapsFixedCount: 0,
      tailsTrimmedCount: 0,
      skippedTokensCount: 0,
      skippedRatio: 0,
      mismatchWarning: false,
      mismatchReason: null,
      summary: '模拟对轴完成',
    },
    vocalsAudioUrl: null,
    cacheKey: 'mock-cache',
    durationSec: 12,
    cacheHit: false,
    separateVocals: false,
    preset: 'fast',
    language: 'zh',
    offsetSec: 0,
    inputMode: 'lrc',
    alignStrategy: 'lrc_anchor',
    strategyUsed: 'lrc_anchor',
    whisperInfo: null,
    preprocessedInfo: null,
    timing: undefined,
    vramPeakMb: 0,
  };
}

test('模拟对轴任务：健康检查、提交、轮询、完成、撤销、写回与取消', async ({ page }) => {
  let pollCount = 0;
  let cancelled = false;

  await page.route(alignApi + '/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(body),
      });

    if (url.pathname === '/health') {
      await json(health);
      return;
    }
    if (url.pathname === '/api/align/jobs' && request.method() === 'POST') {
      pollCount = 0;
      cancelled = false;
      await json({ jobId: 'mock-1', status: 'queued', progress: 0, message: '已入队' });
      return;
    }
    if (url.pathname === '/api/align/jobs/mock-1/cancel') {
      cancelled = true;
      await json({
        jobId: 'mock-1',
        status: 'cancelled',
        progress: 0,
        message: '已取消',
      });
      return;
    }
    if (url.pathname === '/api/align/jobs/mock-1') {
      if (cancelled) {
        await json({
          jobId: 'mock-1',
          status: 'cancelled',
          progress: 0,
          message: '已取消',
        });
        return;
      }
      pollCount += 1;
      if (pollCount === 1) {
        await json({
          jobId: 'mock-1',
          status: 'aligning',
          progress: 45,
          message: '模拟对齐中',
        });
        return;
      }
      if (pollCount === 2) {
        await json({
          jobId: 'mock-1',
          status: 'postprocessing',
          progress: 85,
          message: '模拟后处理',
        });
        return;
      }
      await json({
        jobId: 'mock-1',
        status: 'completed',
        progress: 100,
        message: '完成',
        result: completedResult(),
      });
      return;
    }
    await route.fulfill({ status: 404, body: 'not found' });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /自动对轴/ }).click();

  // 健康检查通过 → 在线徽标显示模拟 GPU 名称
  await expect(page.getByText('Mock GPU (模拟)')).toBeVisible();

  // 提交模拟任务并等待完成
  await page.getByRole('button', { name: 'AI 自动对轴' }).click();
  await expect(page.getByText(/AI 对齐完成：共 2 句（badScore=0）/)).toBeVisible({
    timeout: 10000,
  });
  await page.screenshot({ path: 'test-results/align-mock/01-completed.png' });

  // 写回：曲库中当前曲目（song-01）的歌词变为模拟结果
  await page.getByRole('button', { name: '保存当前可编辑轨道歌词并写回曲库' }).click();
  await expect(page.getByText(/已将 2 句校准时间轴写回《/)).toBeVisible();
  const saved = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const req = indexedDB.open('echo-library-v1', 1);
        req.onsuccess = () => {
          const tx = req.result.transaction('data').objectStore('data');
          const main = tx.get('echo-archive-storage');
          main.onsuccess = () => {
            const ids = (main.result as { state?: { songs?: string[] } } | undefined)
              ?.state?.songs;
            const first = ids?.[0];
            if (!first) {
              resolve('');
              return;
            }
            const rec = tx.get('echo-archive-storage:' + first);
            rec.onsuccess = () => {
              const song = rec.result as
                { id?: string; title?: string; lrcRaw?: string } | undefined;
              resolve((song?.title ?? '') + '::' + (song?.lrcRaw ?? ''));
            };
          };
        };
      }),
  );
  expect(saved).toContain(alignedLrcRaw);
  await page.screenshot({ path: 'test-results/align-mock/02-written-back.png' });

  // 撤销：恢复对齐前快照
  await page.getByRole('button', { name: '撤销回对齐前' }).click();
  await expect(page.getByText('已撤销 AI 对齐结果，恢复至对齐前轨道快照')).toBeVisible();

  // 再次提交后取消
  await page.getByRole('button', { name: 'AI 自动对轴' }).click();
  await page.getByRole('button', { name: '取消当前 AI 对齐任务并释放 GPU 队列' }).click();
  await expect(page.getByText('已取消对齐任务并释放 GPU 队列').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/align-mock/03-cancelled.png' });
});
