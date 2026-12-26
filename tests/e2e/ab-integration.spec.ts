import { expect, test } from '@playwright/test';

type StoredSong = { id: string; title: string; lrcRaw: string };

function readStore(page: import('@playwright/test').Page): Promise<{
  songs: StoredSong[];
  queue: string[];
  currentSongId: string | null;
}> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('echo-library-v1', 1);
        req.onerror = () => resolve({ songs: [], queue: [], currentSongId: null });
        req.onsuccess = () => {
          const database = req.result;
          const tx = database.transaction('data').objectStore('data');
          const mainReq = tx.get('echo-archive-storage');
          mainReq.onerror = () => resolve({ songs: [], queue: [], currentSongId: null });
          mainReq.onsuccess = () => {
            const main = mainReq.result as
              | {
                  state?: {
                    songs?: string[];
                    queue?: string[];
                    currentSongId?: string | null;
                  };
                }
              | undefined;
            const ids = main?.state?.songs ?? [];
            const queue = main?.state?.queue ?? [];
            const currentSongId = main?.state?.currentSongId ?? null;
            if (ids.length === 0) {
              resolve({ songs: [], queue, currentSongId });
              return;
            }
            const songs: StoredSong[] = new Array(ids.length);
            let pending = ids.length;
            ids.forEach((id, index) => {
              const recordReq = tx.get('echo-archive-storage:' + id);
              recordReq.onsuccess = () => {
                songs[index] = recordReq.result as StoredSong;
                pending -= 1;
                if (pending === 0) resolve({ songs, queue, currentSongId });
              };
              recordReq.onerror = () => {
                pending -= 1;
                if (pending === 0) resolve({ songs, queue, currentSongId });
              };
            });
          };
        };
      }),
  );
}

test('A/B 联调：曲库、队列、歌词、对轴共用 ID，写回只改选中曲目', async ({ page }) => {
  const shots = 'test-results/ab-integration';
  const settle = () => page.waitForTimeout(300);
  await page.goto('/');

  // 1. 在隔离浏览器上下文中导入短音频 + 同名原词
  await page.evaluate(async () => {
    const toBlob = async (url: string) => (await fetch(url)).blob();
    const dt = new DataTransfer();
    dt.items.add(
      new File([await toBlob('/audio/song-01.wav')], 'ab-alpha.wav', {
        type: 'audio/wav',
      }),
    );
    dt.items.add(
      new File(['[00:00.50]阿尔法第一句\n[00:02.00]阿尔法第二句\n'], 'ab-alpha.lrc'),
    );
    dt.items.add(
      new File([await toBlob('/audio/song-02.wav')], 'ab-beta.wav', {
        type: 'audio/wav',
      }),
    );
    dt.items.add(
      new File(['[00:00.50]贝塔第一句\n[00:02.00]贝塔第二句\n'], 'ab-beta.lrc'),
    );
    const input = document.querySelector(
      'input[aria-label="导入本地音频和同名 LRC"]',
    ) as HTMLInputElement;
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });

  const library = page.getByLabel('歌曲列表');
  const alphaRow = library.getByRole('listitem').filter({ hasText: 'ab-alpha' });
  const betaRow = library.getByRole('listitem').filter({ hasText: 'ab-beta' });
  await expect(alphaRow).toHaveCount(1);
  await expect(betaRow).toHaveCount(1);

  await settle();
  const initial = await readStore(page);
  const alpha = initial.songs.find((s) => s.title === 'ab-alpha');
  const beta = initial.songs.find((s) => s.title === 'ab-beta');
  expect(alpha?.id).toBeTruthy();
  expect(beta?.id).toBeTruthy();
  expect(alpha?.id).not.toBe(beta?.id);
  expect(alpha?.lrcRaw).toContain('阿尔法第一句');
  expect(beta?.lrcRaw).toContain('贝塔第一句');

  // 2. 按顺序入队，内置演示曲目保留原顺序，新导入的两首追加在末尾
  await alphaRow.getByRole('button', { name: '加入队列' }).click();
  await betaRow.getByRole('button', { name: '加入队列' }).click();
  await settle();
  const queued = await readStore(page);
  expect(queued.queue.slice(0, initial.queue.length)).toEqual(initial.queue);
  expect(queued.queue.slice(initial.queue.length)).toEqual([alpha!.id, beta!.id]);

  await page.getByLabel('播放队列').click();
  const drawer = page.getByRole('region', { name: '当前播放队列抽屉' });
  await expect(drawer).toBeVisible();
  const drawerItems = drawer.locator('li');
  const queueCount = await drawerItems.count();
  await expect(drawerItems.nth(queueCount - 2)).toContainText('ab-alpha');
  await expect(drawerItems.nth(queueCount - 1)).toContainText('ab-beta');
  await page.screenshot({ path: shots + '/01-queue-order.png' });
  await drawer.getByLabel('关闭播放队列').click();

  // 3. 歌词工作台编辑一句、保存、导出
  await alphaRow.getByRole('button', { name: '校对歌词' }).click();
  const lyricsDialog = page.getByRole('dialog');
  const editor = lyricsDialog.getByLabel('LRC 歌词');
  await expect(editor).toHaveValue(/阿尔法第二句/);
  await editor.fill('[00:00.50]阿尔法第一句\n[00:02.00]阿尔法第二句（已改）');
  await lyricsDialog.getByRole('button', { name: '保存歌词' }).click();
  await expect(lyricsDialog).toContainText('歌词已保存');
  await expect(lyricsDialog).toBeVisible();

  // 捕获导出时生成的文本 Blob，与保存后的曲库内容对比
  await page.evaluate(() => {
    const capture = window as unknown as { __exportedLrc?: Promise<string> };
    const original = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      if (blob instanceof Blob && blob.type.startsWith('text/plain')) {
        capture.__exportedLrc = blob.text();
      }
      return original(blob);
    };
  });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    lyricsDialog.getByRole('button', { name: '导出 LRC' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('ab-alpha.lrc');
  await download.saveAs(shots + '/export-ab-alpha.lrc');
  const exported = await page.evaluate(
    () => (window as unknown as { __exportedLrc?: Promise<string> }).__exportedLrc!,
  );
  expect(exported).toContain('阿尔法第二句（已改）');

  await settle();
  const afterSave = await readStore(page);
  expect(afterSave.songs.find((s) => s.id === alpha!.id)?.lrcRaw).toBe(exported.trim());
  expect(afterSave.songs.find((s) => s.id === beta!.id)?.lrcRaw).not.toContain('已改');
  expect(afterSave.queue).toEqual(queued.queue);
  await lyricsDialog.getByRole('button', { name: '关闭' }).click();

  // 4. 刷新后内容与 ID 保持一致
  await page.reload();
  await expect(alphaRow).toHaveCount(1);
  const reloaded = await readStore(page);
  expect(reloaded.songs.find((s) => s.id === alpha!.id)?.lrcRaw).toContain(
    '阿尔法第二句（已改）',
  );
  expect(reloaded.queue).toEqual(queued.queue);

  await alphaRow.getByRole('button', { name: '校对歌词' }).click();
  const reopened = page.getByRole('dialog');
  await expect(reopened.getByLabel('LRC 歌词')).toHaveValue(/阿尔法第二句（已改）/);
  await reopened.getByRole('button', { name: '关闭' }).click();

  // 5. 切歌不串字幕：全屏浮层分别显示各自歌词
  await alphaRow.getByRole('button', { name: '播放 ab-alpha' }).click();
  await page.getByLabel('查看同步歌词').click();
  await expect(page.getByRole('dialog', { name: '全屏沉浸式播放浮层' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: '歌词工作台' })).toHaveCount(0);
  await page.getByLabel('收起全屏播放浮层').click();
  await page.getByLabel('展开全屏沉浸式播放浮层').click();
  const overlay = page.getByRole('dialog', { name: '全屏沉浸式播放浮层' });
  await expect(overlay).toContainText('阿尔法第二句（已改）');
  await page.screenshot({ path: shots + '/02-overlay-alpha.png' });
  await overlay.getByLabel('全屏下一首').click();
  await expect(overlay).toContainText('贝塔第一句');
  await expect(overlay).not.toContainText('阿尔法');
  await page.screenshot({ path: shots + '/03-overlay-beta.png' });
  await overlay.getByLabel('收起全屏播放浮层').click();

  // 6. 自动对轴页：选中 alpha，手动平移 0.5s 后写回，只影响 alpha
  await page.getByRole('button', { name: /自动对轴/ }).click();
  const songSelect = page.getByLabel('选择曲库歌曲');
  await expect(songSelect).toContainText('ab-alpha');
  const alphaOption = await songSelect.locator('option').evaluateAll((els, title) => {
    const found = els.find((el) => (el.textContent ?? '').includes(title));
    return found ? (found as HTMLOptionElement).value : '';
  }, 'ab-alpha');
  await songSelect.selectOption(alphaOption);

  const shiftGroup = page.locator('div', { hasText: '整体平移' }).last();
  await shiftGroup
    .locator('button')
    .filter({ has: page.locator('svg.lucide-plus') })
    .filter({ hasText: '0.5s' })
    .click();
  await page.getByRole('button', { name: '保存当前可编辑轨道歌词并写回曲库' }).click();
  await expect(page.getByText(/已将 2 句校准时间轴写回《ab-alpha》/)).toBeVisible();
  await page.screenshot({ path: shots + '/04-align-writeback.png' });

  await settle();
  const afterWriteBack = await readStore(page);
  const alphaNow = afterWriteBack.songs.find((s) => s.id === alpha!.id);
  const betaNow = afterWriteBack.songs.find((s) => s.id === beta!.id);
  expect(alphaNow?.lrcRaw).toContain('[00:01.00]阿尔法第一句');
  expect(alphaNow?.lrcRaw).toContain('[00:02.50]阿尔法第二句（已改）');
  expect(betaNow?.lrcRaw).toBe(beta!.lrcRaw);
  expect(betaNow?.lrcRaw).toContain('[00:00.50]贝塔第一句');
  expect(afterWriteBack.queue).toEqual(queued.queue);

  // 7. 复核曲库中两首歌词互不影响
  await page.getByRole('button', { name: /本地曲库/ }).click();
  await alphaRow.getByRole('button', { name: '校对歌词' }).click();
  await expect(page.getByRole('dialog').getByLabel('LRC 歌词')).toHaveValue(
    /\[00:01\.00\]阿尔法第一句[\s\S]*\[00:02\.50\]阿尔法第二句（已改）/,
  );
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click();
  await betaRow.getByRole('button', { name: '校对歌词' }).click();
  const betaEditor = page.getByRole('dialog').getByLabel('LRC 歌词');
  await expect(betaEditor).toHaveValue(/贝塔第一句/);
  await expect(betaEditor).not.toHaveValue(/阿尔法/);
});
