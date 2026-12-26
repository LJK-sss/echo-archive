import { expect, test } from '@playwright/test';

test('imports audio first, supplements lyrics, and confirms duplicate titles', async ({
  page,
}) => {
  await page.goto('/');
  const upload = page.getByLabel('导入本地音频和同名 LRC');
  await upload.evaluate((element) => {
    const files = new DataTransfer();
    files.items.add(new File(['[00:00.00]歌词'], 'sample.lrc'));
    (element as HTMLInputElement).files = files.files;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByText(/曲库需要音频文件/)).toBeVisible();
  await upload.setInputFiles('public/audio/song-01.wav');
  await expect(page.getByText(/建议同时选择同名/)).toBeVisible();
  const track = page.getByRole('listitem').filter({ hasText: 'song-01' });
  await track.getByRole('button', { name: '校对歌词' }).click();
  await page.getByLabel('补充 LRC').evaluate((element) => {
    const files = new DataTransfer();
    files.items.add(new File(['[00:01.00]后来补充'], 'another.lrc'));
    (element as HTMLInputElement).files = files.files;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByLabel('LRC 歌词')).toHaveValue('[00:01.00]后来补充');
  await page.getByRole('button', { name: '保存歌词' }).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('歌词已保存');
  await page.reload();
  await expect(track).not.toContainText('已复核');
  await page.getByLabel('自定义显示列').click();
  await page.getByRole('dialog').getByLabel('复核状态').check();
  await page.getByText('完成', { exact: true }).click();
  await expect(track).toContainText('已复核');
  page.once('dialog', (dialog) => dialog.dismiss());
  await upload.setInputFiles('public/audio/song-01.wav');
  await expect(upload).toBeEnabled();
  await expect(track).toHaveCount(1);
  page.once('dialog', (dialog) => dialog.accept());
  await upload.setInputFiles('public/audio/song-01.wav');
  await expect(track).toHaveCount(2);
});

test('groups the library and fits desktop and mobile widths', async ({ page }) => {
  await page.goto('/');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('button', { name: '按歌手查看' }).click();
    await expect(page.getByRole('button', { name: '播放此歌手' }).first()).toBeVisible();
    await page.getByRole('button', { name: '按专辑查看' }).click();
    await expect(page.getByRole('button', { name: '播放此专辑' }).first()).toBeVisible();
    await page.getByRole('button', { name: '歌曲列表' }).click();
    const library = page.locator('section[aria-labelledby="library-title"]');
    expect(
      await library.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({ path: 'test-results/library-' + width + '.png' });
  }
});

test('restores imported audio and edited lyrics after reloading', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('导入本地音频和同名 LRC').evaluate(async (element) => {
    const audio = await fetch('/audio/song-01.wav').then((response) => response.blob());
    const files = new DataTransfer();
    files.items.add(new File([audio], '归档测试.wav', { type: 'audio/wav' }));
    files.items.add(new File(['[00:00.00]原词'], '归档测试.lrc'));
    (element as HTMLInputElement).files = files.files;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const track = page.getByRole('listitem').filter({ hasText: '归档测试' });
  await track.getByRole('button', { name: '校对歌词' }).click();
  const draft = page.getByRole('textbox', { name: 'LRC 歌词' });
  const lyrics = '[00:00.00]已校对歌词';
  await expect(draft).toHaveValue('[00:00.00]原词');
  await draft.fill(lyrics);
  await page.getByRole('button', { name: '保存歌词' }).click();
  await page.reload();
  await track.getByRole('button', { name: /^播放 / }).click();
  await expect
    .poll(() =>
      page.locator('audio').evaluate((audio) => (audio as HTMLAudioElement).currentTime),
    )
    .toBeGreaterThan(0);
  await track.getByRole('button', { name: '校对歌词' }).click();
  await expect(draft).toHaveValue(lyrics);
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await track.getByRole('button', { name: '移出曲库' }).click();
  await expect(track).toHaveCount(0);
  await page.reload();
  await expect(track).toHaveCount(0);
});

test('removes an archived track from the library and keeps it removed after reload', async ({
  page,
}) => {
  await page.goto('/');
  const track = page.getByRole('listitem').filter({ hasText: '稻香' });
  await track.getByRole('button', { name: /^播放 / }).click();
  const audio = page.locator('audio');
  await expect(audio).toHaveAttribute('src', '/audio/song-01.mp3');
  const remove = track.getByRole('button', { name: '移出曲库' });
  page.once('dialog', (dialog) => dialog.dismiss());
  await remove.click();
  await expect(track).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await remove.click();
  await expect(track).toHaveCount(0);
  await expect(audio).not.toHaveAttribute('src', '/audio/song-01.mp3');
  await expect
    .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).paused))
    .toBe(true);
  await page.reload();
  await expect(track).toHaveCount(0);
});

test('filters the library, queues a track and plays audio', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('textbox', { name: '搜索歌曲' });
  await search.fill('不存在的歌');
  await expect(page.getByRole('status').filter({ hasText: '未找到歌曲' })).toBeVisible();
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(search).toHaveValue('');

  await search.fill('稻香');
  await page.getByText('播放全部', { exact: true }).first().click();
  await search.clear();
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
  await queuedTrack.locator('span[title]').first().click();
  await expect
    .poll(() =>
      page.locator('audio').evaluate((el) => (el as HTMLAudioElement).currentTime),
    )
    .toBeGreaterThan(0);
  await expect(
    queuedTrack.getByRole('button', { name: '加入队列', exact: true }),
  ).toBeEnabled();
  await page.getByLabel('自定义显示列').click();
  await page.getByRole('dialog').getByLabel('复核状态').check();
  await page.getByText('完成', { exact: true }).click();
  await expect(page.getByText('复核状态', { exact: true })).toBeVisible();
  await queuedTrack.getByRole('button', { name: '加入队列', exact: true }).click();
  await expect(queuedTrack.getByRole('button', { name: '已入队' })).toBeDisabled();
  await queuedTrack.getByRole('button', { name: /^播放 / }).click();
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
  const track = page.getByRole('listitem').filter({ hasText: '稻香' });
  await track.getByRole('button', { name: '校对歌词' }).click();
  const editor = page.getByRole('dialog', { name: '歌词工作台' });
  const draft = editor.getByRole('textbox', { name: 'LRC 歌词' });
  await draft.fill('[00:00.00]正常行\n[00:99.00]非法秒数');
  await editor.getByRole('button', { name: '保存歌词' }).click();
  await expect(editor.getByRole('alert')).toContainText('秒数');

  const revised = '[00:00.00]校对后的第一句\n[00:02.00]校对后的第二句';
  await draft.fill(revised);
  await editor.getByRole('button', { name: '保存歌词' }).click();
  await expect(editor.getByRole('status')).toContainText('歌词已保存');
  await draft.fill(revised + '改');
  await expect(editor.getByRole('status')).toContainText('未保存');
  await draft.fill(revised);
  await editor.getByRole('button', { name: '关闭' }).click();
  await expect(editor).toBeHidden();
  await page.reload();
  await track.getByRole('button', { name: '校对歌词' }).click();
  await expect(draft).toHaveValue(revised);
  const download = page.waitForEvent('download');
  await editor.getByRole('button', { name: '导出 LRC' }).click();
  expect((await download).suggestedFilename()).toBe('稻香.lrc');
});

test('queues and removes only the selected tracks', async ({ page }) => {
  await page.goto('/');
  const rows = page.getByRole('region', { name: '歌曲列表' }).getByRole('listitem');
  const count = await rows.count();
  await rows.nth(3).getByRole('checkbox').check();
  await rows.nth(4).getByRole('checkbox').check();
  await page.getByRole('button', { name: '选中曲目加入队列' }).click();
  await expect(rows.nth(4).getByRole('button', { name: '已入队' })).toBeDisabled();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '移除选中曲目' }).click();
  await expect(rows).toHaveCount(count - 2);
  await expect(rows.first()).toContainText('稻香');
});

test('custom metadata and covers survive reload', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('编辑歌曲信息').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('语种').fill('法语');
  await dialog.getByLabel('自定义情绪').fill('悠闲');
  await dialog.getByText('保存信息').click();
  const cover = page.getByLabel('更换封面 · 曲库');
  await expect(cover).toBeEnabled();
  await cover.evaluate(async (input) => {
    const canvas = document.createElement('canvas');
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)));
    const files = new DataTransfer();
    files.items.add(new File([blob], 'cover.png', { type: 'image/png' }));
    (input as HTMLInputElement).files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByAltText('曲库封面')).toBeVisible();
  await page.reload();
  await expect(page.getByAltText('曲库封面')).toBeVisible();
  await page.getByLabel('恢复默认封面 · 曲库').click();
  await expect(page.getByAltText('曲库封面')).toHaveCount(0);
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await page.getByRole('button', { name: '法语', exact: true }).click();
  await page.getByRole('button', { name: '悠闲', exact: true }).click();
  await page.getByLabel('关闭面板').click();
  await page.getByLabel('更多分组').selectOption('language');
  await expect(page.locator('strong[title=法语] + span')).toHaveText('1 首');
  await page.getByRole('button', { name: /数据统计/ }).click();
  await page.getByLabel('分布维度').selectOption('情绪');
  await expect(page.getByText('悠闲', { exact: true })).toBeVisible();
});

test('歌单增删改与曲库隔离', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByLabel('新建歌单').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('歌单名称').fill('晚风');
  await dialog.getByRole('checkbox').first().check();
  await dialog.getByText('保存歌单').click();
  await expect(page.locator('main li')).toHaveCount(1);
  await page.reload();
  await page.getByLabel('编辑歌单 · 晚风').first().click();
  await dialog.getByLabel('歌单名称').fill('晨光');
  await dialog.getByRole('checkbox').nth(1).check();
  await dialog.getByText('保存歌单').click();
  await expect(page.locator('main li')).toHaveCount(2);
  await page.getByText('播放全部', { exact: true }).first().click();
  await expect
    .poll(() =>
      page.locator('audio').evaluate((el) => (el as HTMLAudioElement).currentTime),
    )
    .toBeGreaterThan(0);
  page.once('dialog', (d) => d.accept());
  await page.getByLabel('删除歌单 · 晨光').first().click();
  await page.reload();
  await expect(page.getByLabel('编辑歌单 · 晨光')).toHaveCount(0);
  await expect(page.locator('main li').first()).toContainText('稻香');
});

test('跨分类选歌并保留隐藏的勾选', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByLabel('新建歌单').first().click();
  const modal = page.getByRole('dialog');
  const query = modal.getByLabel('搜索歌单曲目');
  await query.fill('周杰伦 魔杰座');
  await query.press('Enter');
  await expect(modal.getByRole('checkbox')).toHaveCount(1);
  await modal.getByText('全选当前', { exact: true }).click();
  await query.clear();
  await modal.getByLabel('语种').selectOption('日语');
  await modal.getByLabel('情绪').selectOption('燃系');
  await expect(modal.getByRole('checkbox')).toHaveCount(1);
  await modal.getByText('全选当前', { exact: true }).click();
  await modal.getByLabel('重置选歌筛选').click();
  await modal.getByText('仅看已选').click();
  await expect(modal.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('浏览器媒体暂停与恢复同步播放器图标', async ({ page }) => {
  await page.goto('/');
  const audio = page.locator('audio');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('播放').click();
  await expect
    .poll(() => audio.evaluate((el) => (el as HTMLAudioElement).currentTime))
    .toBeGreaterThan(0);
  await audio.evaluate((el) => (el as HTMLAudioElement).pause());
  await expect(button('播放')).toBeVisible();
  await audio.evaluate((el) => (el as HTMLAudioElement).play());
  await expect(button('暂停')).toBeVisible();
  await button('展开全屏沉浸式播放浮层').click();
  await audio.evaluate((el) => (el as HTMLAudioElement).pause());
  await expect(button('全屏播放')).toBeVisible();
});

test('本地情绪推荐、模型授权与采纳持久化', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/mood', async (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { model: 'test', host: 'mock.local' } });
    calls++;
    expect(Object.keys(route.request().postDataJSON()).sort()).toEqual([
      'features',
      'lyrics',
      'title',
    ]);
    return route.fulfill({ json: ['雨天'] });
  });
  page.once('dialog', (d) => d.accept());
  await page.goto('/');
  const upload = page.getByLabel('导入本地音频和同名 LRC');
  await upload.evaluate(async (el) => {
    const files = new DataTransfer();
    files.items.add(
      new File([await (await fetch('/audio/song-01.wav')).blob()], '情绪测试.wav', {
        type: 'audio/wav',
      }),
    );
    files.items.add(new File(['[00:01.00]从前童年的回忆'], '情绪测试.lrc'));
    (el as HTMLInputElement).files = files.files;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.getByLabel('自定义显示列').click();
  await page.getByRole('dialog').getByLabel('情绪标签').check();
  await page.getByText('完成', { exact: true }).click();
  const row = page.getByRole('listitem').filter({ hasText: '情绪测试' });
  await expect(row.getByText(/怀旧/).filter({ visible: true })).toBeVisible();
  await expect(row.getByText(/条建议|推测/)).toHaveCount(0);
  await expect(page.getByText('操作', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(row.getByText(/怀旧/).filter({ visible: true })).toBeVisible();
  await row.getByLabel('情绪推荐 情绪测试').click();
  const dialog = page.getByRole('dialog', { name: '情绪推荐' });
  await expect(dialog.getByText('怀旧', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/模型与本地综合/)).toBeVisible();
  expect(calls).toBe(1);
  await expect(dialog.getByText('模型增强')).toHaveCount(0);
  await dialog.getByText('重新分析', { exact: true }).click();
  await expect(dialog.getByText(/模型与本地综合/)).toBeVisible();
  expect(calls).toBe(1);
  await page.reload();
  await expect(row.getByText(/雨天/).filter({ visible: true })).toBeVisible();
  await expect(row.getByText(/怀旧/).filter({ visible: true })).toBeVisible();
});

test('固定复核入口与年份分组', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const group = page.getByRole('region', { name: '歌词复核' });
  await expect(group.getByRole('button')).toHaveCount(2);
  await group.getByText('待复核').click();
  await expect(page.getByRole('heading', { name: '待复核' })).toBeVisible();
  await group.getByText('已复核').click();
  await expect(page.getByRole('heading', { name: '已复核' })).toBeVisible();
  await page.getByLabel('更多分组').selectOption('year');
  await page.getByText('播放此年份').first().click();
  await expect(page.getByText(/正在播放 .* 年 ·/).first()).toBeVisible();
});

test('曲风和年份组合筛选、显示偏好与点歌增强', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/dj', (route) => {
    requests++;
    const body = route.request().postDataJSON();
    expect(body.mode).toBe('intent');
    return route.fulfill({
      json: { genres: ['R&B'], languages: ['国语'], from: 2000, to: 2010 },
    });
  });
  await page.goto('/');
  await page.getByLabel('编辑歌曲信息').first().click();
  await page.getByLabel('曲风', { exact: true }).fill('rnb,Blues');
  await page.getByText('保存信息').click();
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByText('R&B', { exact: true }).click();
  await drawer.getByLabel('起始年份').fill('2000');
  await drawer.getByLabel('结束年份').fill('2010');
  await drawer.getByText('查看 1 首').click();
  await expect(page.locator('main li')).toHaveCount(1);
  await page.getByLabel('自定义显示列').click();
  await drawer.getByLabel('曲风').check();
  await drawer.getByText('完成').click();
  await page.reload();
  await expect(page.locator('main li').first()).toContainText('R&B · 蓝调');
  await page.getByRole('button', { name: 'AI 点歌', exact: true }).click();
  await page.getByLabel('点歌描述').fill('2000 到 2010 年国语 R&B');
  expect(requests).toBe(0);
  page.once('dialog', (d) => d.accept());
  await page.getByLabel('提交 AI 点歌').click();
  await expect(page.getByText(/AI 理解 · 本地选歌/)).toBeVisible();
  await expect(page.locator('main strong')).toHaveText('稻香');
  expect(requests).toBe(1);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 840 });
    const row = page.getByRole('button', { name: '播放 稻香', exact: true });
    await expect(row.locator('svg')).toHaveCount(0);
    await row.click();
    await expect(row).toHaveAttribute('aria-current', 'true');
    await row.press('Space');
  }
});
test('保存失败后关闭仍需确认，取消关闭保留歌词草稿', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('listitem')
    .filter({ hasText: '稻香' })
    .getByRole('button', { name: '校对歌词' })
    .click();
  const editor = page.getByRole('dialog', { name: '歌词工作台' });
  const draft = editor.getByRole('textbox', { name: 'LRC 歌词' });
  await draft.fill('[00:01.00]未写入的改词');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('test', 'QuotaExceededError');
    };
  });
  await editor.getByRole('button', { name: '保存歌词' }).click();
  await expect(editor.getByRole('alert')).toContainText('保存失败');
  let message = '';
  page.once('dialog', async (d) => {
    message = d.message();
    await d.dismiss();
  });
  await editor.getByRole('button', { name: '关闭' }).click();
  await expect.poll(() => message).toContain('放弃未保存');
  await expect(draft).toHaveValue('[00:01.00]未写入的改词');
});
test('手机批量无词导入可展开提示并关闭', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page
    .getByLabel('导入本地音频和同名 LRC')
    .setInputFiles(['01', '02', '03'].map((i) => 'public/audio/song-' + i + '.wav'));
  const summary = page.getByText(/导入提示 · 3 条/);
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(page.getByText(/建议同时选择同名/)).toHaveCount(3);
  await page.getByLabel('关闭提示').click();
  await expect(summary).toHaveCount(0);
});

test('作业场景本地点歌和听后频率切换', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'AI 点歌', exact: true }).click();
  await page.getByLabel('点歌描述').fill('来些适合我写作业的歌');
  await page.getByLabel('提交 AI 点歌').click();
  await expect(page.locator('main strong').first()).toBeVisible();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const group = page.getByRole('group', { name: '听后提醒频率' });
  await expect(group.getByRole('button', { name: '逐首提醒' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await group.getByRole('button', { name: '智能抽样' }).click();
  await expect(group.getByRole('button', { name: '智能抽样' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('模型先理解场景，刷新后记忆复用，修正和新增限制', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/dj', async (route) => {
    const body = route.request().postDataJSON();
    expect(Object.keys(body).sort()).toEqual(['mode', 'query']);
    calls++;
    await route.fulfill({
      json: {
        scene: '拼模型',
        moods: ['怀旧'],
        exclude: body.query.includes('不要') ? ['国语'] : [],
      },
    });
  });
  page.once('dialog', (d) => d.accept());
  await page.goto('/');
  async function open() {
    await page.getByRole('button', { name: 'AI 点歌', exact: true }).first().click();
  }
  async function run(q: string) {
    await page.getByLabel('点歌描述').fill(q);
    await page.getByLabel('点歌描述').press('Enter');
    await expect(page.getByText('调整偏好')).toBeVisible();
  }
  await open();
  await run('我在拼模型');
  await expect(page.locator('main strong').first()).toBeVisible();
  await page.reload();
  await open();
  await run('我在拼模型');
  expect(calls).toBe(1);
  await run('推荐适合拼模型的歌');
  const afterSimilar = calls;
  await run('拼模型时听的音乐');
  expect(calls).toBeLessThanOrEqual(2);
  expect(afterSimilar).toBeLessThanOrEqual(2);
  await page.getByText('调整偏好').click();
  await page.getByRole('button', { name: '专注', exact: true }).click();
  await run('拼模型时听的音乐');
  await expect(page.getByText('怀旧 · 专注', { exact: true })).toBeVisible();
  const beforeNegative = calls;
  await run('拼模型，不要国语');
  expect(calls).toBe(beforeNegative + 1);
  await expect(page.getByText(/排除国语/)).toBeVisible();
});
