import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALIGN_API_STORAGE_KEY,
  DEFAULT_ALIGN_API_URL,
  cancelAlignJob,
  checkAlignHealth,
  getStoredAlignBaseUrl,
  normalizeAlignBaseUrl,
  pollAlignJob,
  resolveBackendAssetUrl,
  saveAlignBaseUrl,
  submitAlignJob,
} from '../../modules/align-lab/alignApi';
import {
  HEAD_COLON_EXCLUDE_REASON,
  buildAlignLyricsFromBlocks,
  buildTimelineBlocks,
  buildTimelineBlocksFromAlignResult,
  computeBeforeAfterDeltaMap,
  countLrcTimestampLines,
  describeAlignIssue,
  detectFirstLineTitlePrefix,
  formatShiftDeltaSec,
  getBlockIssueSeverity,
  hasLrcTimestamps,
  inferAlignLanguageFromSong,
  parseSourceLines,
  sanitizeLyricsForAlign,
  stripLrcTimestamps,
  stripShortColonPrefix,
} from '../../modules/align-lab/alignEngine';
import type { AlignResultLine, TimelineBlock } from '../../modules/align-lab/types';
import type { Song } from '../../types/music';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('alignApi client & URL helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes, persists, and resolves backend URLs', () => {
    expect(normalizeAlignBaseUrl('  http://127.0.0.1:8765///  ')).toBe(
      'http://127.0.0.1:8765',
    );
    expect(normalizeAlignBaseUrl('')).toBe(DEFAULT_ALIGN_API_URL.replace(/\/+$/, ''));

    const saved = saveAlignBaseUrl('http://127.0.0.1:9000/');
    expect(saved).toBe('http://127.0.0.1:9000');
    expect(window.localStorage.getItem(ALIGN_API_STORAGE_KEY)).toBe(
      'http://127.0.0.1:9000',
    );
    expect(getStoredAlignBaseUrl()).toBe('http://127.0.0.1:9000');

    expect(
      resolveBackendAssetUrl('http://127.0.0.1:8765/', '/api/align/vocals/abc_fast.wav'),
    ).toBe('http://127.0.0.1:8765/api/align/vocals/abc_fast.wav');
    expect(
      resolveBackendAssetUrl(
        'http://127.0.0.1:8765',
        'https://cdn.example.com/vocals.wav',
      ),
    ).toBe('https://cdn.example.com/vocals.wav');
    expect(resolveBackendAssetUrl('http://127.0.0.1:8765', null)).toBeNull();
  });

  it('checks backend health and parses GPU/Whisper/strategy metadata', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeJsonResponse({
        status: 'ok',
        gpu: {
          available: true,
          name: 'NVIDIA GeForce RTX 4070 Laptop GPU',
        },
        ffmpegReady: true,
        tifaReady: true,
        whisperReady: true,
        strategies: ['tifa_global', 'lrc_anchor', 'whisper_tifa'],
        inputModes: ['txt', 'lrc'],
        presets: {
          fast: {
            label: 'Fast',
            modelFilename: 'Kim_Vocal_2.onnx',
            description: 'Fast model',
          },
        },
        languages: ['zh', 'zh+en', 'ja', 'yue'],
      }),
    );

    const health = await checkAlignHealth('http://127.0.0.1:8765/');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8765/health',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(health.gpu.available).toBe(true);
    expect(health.gpu.name).toContain('RTX 4070');
    expect(health.tifaReady).toBe(true);
    expect(health.whisperReady).toBe(true);
    expect(health.strategies).toEqual(['tifa_global', 'lrc_anchor', 'whisper_tifa']);
    expect(health.inputModes).toEqual(['txt', 'lrc']);
  });

  it('submits FormData with inputMode and alignStrategy using local File', async () => {
    const localFile = new File(['dummy-audio'], 'demo.mp3', {
      type: 'audio/mpeg',
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeJsonResponse(
        {
          jobId: 'job-123',
          status: 'queued',
          progress: 0,
          message: 'queued',
        },
        202,
      ),
    );

    const submitted = await submitAlignJob('http://127.0.0.1:8765', {
      audioFile: localFile,
      lyrics: '[00:10.00]第一句\n[00:15.00]第二句',
      separateVocals: true,
      preset: 'hq',
      language: 'zh+en',
      offsetSec: 12.5,
      inputMode: 'lrc',
      alignStrategy: 'lrc_anchor',
    });

    expect(submitted.jobId).toBe('job-123');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8765/api/align/jobs');
    expect(init?.method).toBe('POST');
    const body = init?.body as FormData;
    expect(body.get('lyrics')).toBe('[00:10.00]第一句\n[00:15.00]第二句');
    expect(body.get('separateVocals')).toBe('true');
    expect(body.get('preset')).toBe('hq');
    expect(body.get('language')).toBe('zh+en');
    expect(body.get('offsetSec')).toBe('12.5');
    expect(body.get('inputMode')).toBe('lrc');
    expect(body.get('alignStrategy')).toBe('lrc_anchor');
    expect(body.get('refineFromLine')).toBeNull();
    expect(body.get('audio')).toBeTruthy();

    // When refineFromLine is specified in LRC mode, it must be forwarded
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(
        { jobId: 'job-124', status: 'queued', progress: 0, message: 'queued' },
        202,
      ),
    );
    await submitAlignJob('http://127.0.0.1:8765', {
      audioFile: localFile,
      lyrics: '[00:10.00]第一句\n[00:15.00]第二句\n[00:20.00]第三句',
      separateVocals: true,
      preset: 'fast',
      language: 'zh',
      offsetSec: 0,
      inputMode: 'lrc',
      alignStrategy: 'lrc_anchor',
      refineFromLine: 3,
    });
    const bodyWithRefine = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(bodyWithRefine.get('refineFromLine')).toBe('3');

    // In TXT mode, refineFromLine must be omitted even if passed
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(
        { jobId: 'job-125', status: 'queued', progress: 0, message: 'queued' },
        202,
      ),
    );
    await submitAlignJob('http://127.0.0.1:8765', {
      audioFile: localFile,
      lyrics: '第一句\n第二句\n第三句',
      separateVocals: true,
      preset: 'fast',
      language: 'zh',
      offsetSec: 0,
      inputMode: 'txt',
      alignStrategy: 'tifa_global',
      refineFromLine: 3,
    });
    const bodyTxt = fetchMock.mock.calls[2][1]?.body as FormData;
    expect(bodyTxt.get('refineFromLine')).toBeNull();
  });

  it('cancels a running alignment job via POST /cancel', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeJsonResponse({
        jobId: 'job-999',
        status: 'cancelled',
        progress: 45,
        message: '任务已取消，正在中断推理子进程并释放 GPU 显存...',
      }),
    );

    const cancelled = await cancelAlignJob('http://127.0.0.1:8765/', 'job-999');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8765/api/align/jobs/job-999/cancel',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.jobId).toBe('job-999');
  });

  it('polls job through whisper_anchoring until completed, handles cancelled, and supports abort', async () => {
    const stages = [
      { jobId: 'j1', status: 'queued', progress: 0, message: '排队中' },
      { jobId: 'j1', status: 'separating', progress: 35, message: '分离人声' },
      { jobId: 'j1', status: 'whisper_anchoring', progress: 60, message: 'Whisper 锚定' },
      {
        jobId: 'j1',
        status: 'completed',
        progress: 100,
        message: '对齐完成',
        result: {
          alignedLrcRaw: '[00:05.00]测试句',
          lines: [{ index: 0, beginSec: 5, endSec: 8, text: '测试句', issues: [] }],
          healthReport: {
            totalLines: 1,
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
            summary: 'ok',
          },
          vocalsAudioUrl: '/api/align/vocals/j1_fast.wav',
          cacheKey: 'j1_fast',
          durationSec: 180,
          cacheHit: false,
          separateVocals: true,
          preset: 'fast',
          language: 'zh',
          offsetSec: 0,
        },
      },
    ];

    let callIdx = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const payload = stages[Math.min(callIdx, stages.length - 1)];
      callIdx += 1;
      return makeJsonResponse(payload);
    });

    const seenStatuses: string[] = [];
    const finalJob = await pollAlignJob('http://127.0.0.1:8765', 'j1', {
      intervalMs: 150,
      onUpdate: (job) => seenStatuses.push(job.status),
    });

    expect(seenStatuses).toEqual([
      'queued',
      'separating',
      'whisper_anchoring',
      'completed',
    ]);
    expect(finalJob.result?.vocalsAudioUrl).toBe('/api/align/vocals/j1_fast.wav');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeJsonResponse({
        jobId: 'j2',
        status: 'cancelled',
        progress: 50,
        message: '任务已取消',
      }),
    );
    const cancelledJob = await pollAlignJob('http://127.0.0.1:8765', 'j2', {
      intervalMs: 150,
    });
    expect(cancelledJob.status).toBe('cancelled');

    const controller = new AbortController();
    controller.abort();
    await expect(
      pollAlignJob('http://127.0.0.1:8765', 'j1', {
        signal: controller.signal,
      }),
    ).rejects.toThrow('已取消当前对齐任务');
  });
});

describe('alignEngine AI result & health issue helpers', () => {
  it('strips LRC timestamps and counts LRC anchor lines accurately', () => {
    const raw = `[ti:稻香]\n[ar:周杰伦]\n[00:30.84]对这个世界如果你有太多的抱怨\n[00:34.27][00:35.00]跌倒了就不敢继续往前走\n\n   纯文本行  `;
    expect(hasLrcTimestamps(raw)).toBe(true);
    expect(countLrcTimestampLines(raw)).toBe(2);
    expect(hasLrcTimestamps('纯文本第一行\n纯文本第二行')).toBe(false);
    expect(stripLrcTimestamps(raw)).toBe(
      '对这个世界如果你有太多的抱怨\n跌倒了就不敢继续往前走\n纯文本行',
    );
  });

  it('maps AlignResultLine[] to TimelineBlock[] while preserving issues and non-overlapping bounds', () => {
    const lines: AlignResultLine[] = [
      {
        index: 0,
        beginSec: 0.1,
        endSec: 0.35,
        text: '开局零秒且瞬移句',
        issues: ['zero_start', 'teleport'],
      },
      {
        index: 1,
        beginSec: 5.0,
        endSec: 26.5,
        text: '这是一句超长拉伸的歌词',
        issues: ['long_stretch'],
      },
      {
        index: 2,
        beginSec: 25.0,
        endSec: 29.0,
        text: '下一句正常歌词',
        issues: [],
      },
    ];

    const blocks = buildTimelineBlocksFromAlignResult(lines, 120);
    expect(blocks).toHaveLength(3);
    expect(blocks[0].issues).toEqual(['zero_start', 'teleport']);
    expect(blocks[0].endSec).toBe(0.35);
    // Clamped to next line's beginSec (25.0) so adjacent blocks never overlap
    expect(blocks[1].endSec).toBe(25);
    expect(blocks[2].beginSec).toBe(25);
    expect(blocks[2].issues).toEqual([]);
  });

  it('classifies health issues and infers align language from song metadata', () => {
    expect(describeAlignIssue('teleport').label).toBe('瞬移句');
    expect(describeAlignIssue('long_stretch').severity).toBe('warning');
    expect(getBlockIssueSeverity([])).toBe('none');
    expect(getBlockIssueSeverity(['long_stretch'])).toBe('warning');
    expect(getBlockIssueSeverity(['intro_squeeze', 'zero_start'])).toBe('error');

    expect(inferAlignLanguageFromSong({ language: '日语' } as Song)).toBe('ja');
    expect(inferAlignLanguageFromSong({ language: '粤语' } as Song)).toBe('yue');
    expect(inferAlignLanguageFromSong({ language: '英语' } as Song)).toBe('zh+en');
    expect(inferAlignLanguageFromSong({ language: '国语' } as Song)).toBe('zh');
  });

  it('matches before/after blocks in occurrence order and formats shift deltas', () => {
    const before: TimelineBlock[] = [
      {
        id: 'b1',
        lineNumber: 1,
        text: '还记得你说家是唯一的城堡',
        beginSec: 10.0,
        endSec: 13.0,
        isCreditCandidate: false,
      },
      {
        id: 'b2',
        lineNumber: 2,
        text: '随着稻香河流继续奔跑',
        beginSec: 14.0,
        endSec: 17.0,
        isCreditCandidate: false,
      },
      {
        id: 'b3',
        lineNumber: 3,
        text: '还记得你说家是唯一的城堡',
        beginSec: 50.0,
        endSec: 53.0,
        isCreditCandidate: false,
      },
    ];
    const after: TimelineBlock[] = [
      {
        id: 'a1',
        lineNumber: 1,
        text: '还记得你说家是唯一的城堡！',
        beginSec: 11.25,
        endSec: 14.0,
        isCreditCandidate: false,
      },
      {
        id: 'a2',
        lineNumber: 2,
        text: '随着稻香河流继续奔跑',
        beginSec: 13.6,
        endSec: 16.5,
        isCreditCandidate: false,
      },
      {
        id: 'a3',
        lineNumber: 3,
        text: '还记得你说家是唯一的城堡',
        beginSec: 50.0,
        endSec: 53.2,
        isCreditCandidate: false,
      },
    ];

    const deltaMap = computeBeforeAfterDeltaMap(before, after);
    expect(deltaMap.get('a1')).toBe(1.25);
    expect(deltaMap.get('a2')).toBe(-0.4);
    expect(deltaMap.get('a3')).toBe(0);

    expect(formatShiftDeltaSec(1.25)).toBe('+1.25s');
    expect(formatShiftDeltaSec(-0.4)).toBe('-0.40s');
    expect(formatShiftDeltaSec(0)).toBe('0.00s');
  });

  it('strips speaker/role colon prefixes of any length while preserving colon-only lines', () => {
    expect(stripShortColonPrefix('男：你还好吗')).toBe('你还好吗');
    expect(stripShortColonPrefix('女: 还好')).toBe('还好');
    expect(stripShortColonPrefix('智乃：早安')).toBe('早安');
    expect(stripShortColonPrefix('合唱: 一起唱吧')).toBe('一起唱吧');
    expect(stripShortColonPrefix('A: Hello')).toBe('Hello');
    expect(stripShortColonPrefix('AB：World')).toBe('World');
    expect(stripShortColonPrefix('小明说：你好')).toBe('你好');
    expect(stripShortColonPrefix('佐仓绫音：早安')).toBe('早安');
    expect(stripShortColonPrefix('ABC: keep body')).toBe('keep body');
    // Do not empty line if nothing follows colon
    expect(stripShortColonPrefix('合：')).toBe('合：');
  });

  it('fuzzy-detects song title ONLY from the beginning of the first lyric line', () => {
    // Exact / normalized prefix (user screenshot case)
    expect(
      detectFirstLineTitlePrefix(
        'ショコラティーヌ de 3時佐倉綾音( 3点的巧克力可颂-さくらあやね)',
        'ショコラティーヌ de 3時',
      ).matched,
    ).toBe(true);

    // Fuzzy prefix with 1-char kana typo
    expect(
      detectFirstLineTitlePrefix(
        'ショコラティヌ de 3時 - 佐倉綾音',
        'ショコラティーヌ de 3時',
      ).matched,
    ).toBe(true);

    // Bracketed title at very beginning
    expect(detectFirstLineTitlePrefix('《晴天》- 周杰伦', '晴天').matched).toBe(true);

    // Title in the MIDDLE of the first sentence must NOT match
    expect(detectFirstLineTitlePrefix('今天是个晴天呢', '晴天').matched).toBe(false);
    expect(
      detectFirstLineTitlePrefix('塞纳河畔的告白气球飘在空中', '告白气球').matched,
    ).toBe(false);
    expect(detectFirstLineTitlePrefix('我在天空之城等你', '天空之城').matched).toBe(
      false,
    );

    // parseSourceLines strips speaker prefixes (whitelisted/recurring) of any length and excludes non-speaker colon lines
    const raw = [
      '[ti:ショコラティーヌ de 3時]',
      '[ar:佐倉綾音]',
      '[00:00.42]ショコラティーヌ de 3時佐倉綾音( 3点的巧克力可颂-さくらあやね)',
      '[00:10.00]ショコラティーヌ de 3時 的第二句',
      '[00:12.00]第三句歌词',
      '[00:14.00]佐仓绫音：第四句角色唱词',
      '[00:16.00]第五句歌词',
      '[00:18.00]第六句歌词',
      '[00:20.00]第七句歌词',
      '[00:22.00]第八句歌词',
      '[00:24.00]第九句歌词',
      '[00:26.00]第十句歌词',
      '[00:28.00]男：第十一句声部唱词',
      '[00:30.00]佐仓绫音：第十二句再次出现角色唱词',
      '[00:32.00]特别鸣谢：某工作室',
    ].join('\n');

    const parsed = parseSourceLines(raw, 'ショコラティーヌ de 3時');
    const blocks = buildTimelineBlocks(parsed, new Set(), 180);

    // 2 meta tags omitted; 13 lyric/credit lines kept in blocks
    expect(blocks).toHaveLength(13);
    expect(blocks[0].excluded).toBe(true);
    expect(blocks[1].excluded).toBe(false);
    expect(blocks[1].text).toBe('ショコラティーヌ de 3時 的第二句');
    // Recurring 4-char speaker prefix is kept and stripped
    expect(blocks[3].excluded).toBe(false);
    expect(blocks[3].text).toBe('第四句角色唱词');
    expect(blocks[10].excluded).toBe(false);
    expect(blocks[10].text).toBe('第十一句声部唱词');
    expect(blocks[11].excluded).toBe(false);
    expect(blocks[11].text).toBe('第十二句再次出现角色唱词');
    // One-off tail colon credit is auto-excluded
    expect(blocks[12].excluded).toBe(true);

    // buildAlignLyricsFromBlocks strictly reflects !excluded blocks (WYSIWYG)
    const txtDraft = buildAlignLyricsFromBlocks(blocks, 'txt');
    expect(txtDraft).not.toContain('3点的巧克力可颂');
    expect(txtDraft).not.toContain('特别鸣谢');
    expect(txtDraft).toContain('第十一句声部唱词\n第十二句再次出现角色唱词');
    const lrcDraft = buildAlignLyricsFromBlocks(blocks, 'lrc');
    expect(lrcDraft).toContain('[00:10.00]ショコラティーヌ de 3時 的第二句');
    expect(lrcDraft).not.toContain('00:00.42');

    // sanitizeLyricsForAlign strips colon prefixes of any length in both modes
    expect(
      sanitizeLyricsForAlign('[00:10.00]合：大家好\n[00:15.00]三个人：保留正文', 'lrc'),
    ).toBe('[00:10.00]大家好\n[00:15.00]保留正文');
    expect(
      sanitizeLyricsForAlign('[00:10.00]合：大家好\n[00:15.00]三个人：保留正文', 'txt'),
    ).toBe('大家好\n保留正文');
  });

  it('auto-excludes head & tail colon credits visibly in blocks, keeps plain/speaker lines, and syncs restore', () => {
    const raw = [
      '[ti:晴天]',
      '[ar:周杰伦]',
      '[00:01.20]词：张三',
      '[00:02.00]Mixing: Tom',
      'Vocal：xxx',
      '[00:04.00]原唱：xxx',
      '[00:06.00]《晴天》- 周杰伦',
      '[00:12.34]普通歌词',
      '[00:15.00][00:16.00]双时间戳普通歌词',
      '[00:18.00]第八句正常歌词',
      '[00:21.00]第九句正常歌词',
      '[00:24.00]第十句正常歌词',
      '[00:27.00]男：第十一句声部唱词',
      '[05:41.51]母带后期处理录音室：A&M Mastering Studios',
      '[05:41.96]录音师：Craig Burbidge/陶喆',
      '[05:42.87]混音师：Craig Burbidge',
    ].join('\n');

    const parsed = parseSourceLines(raw, '晴天');
    const blocks = buildTimelineBlocks(parsed, new Set(), 360);

    // Pure meta tags [ti:]/[ar:] are omitted; all 14 lyric/credit lines are kept in blocks
    expect(blocks).toHaveLength(14);

    // 1. All 4 head-colon lines (both timestamped and plain) are auto-excluded
    const headColonTexts = ['词：张三', 'Mixing: Tom', 'Vocal：xxx', '原唱：xxx'];
    for (const txt of headColonTexts) {
      const b = blocks.find((item) => item.text === txt);
      expect(b?.excluded).toBe(true);
      expect(b?.excludedReason).toBe(HEAD_COLON_EXCLUDE_REASON);
    }

    // 2. First retained lyric line after head-colon lines is checked by detectFirstLineTitlePrefix
    const titleBlock = blocks.find((b) => b.text === '《晴天》- 周杰伦');
    expect(titleBlock).toBeDefined();
    expect(titleBlock?.excluded).toBe(true);
    expect(titleBlock?.excludedReason).toContain('晴天');

    // 3. Normal timestamped lines (colon only inside [mm:ss.xx]) are NOT excluded
    const plainBlock = blocks.find((b) => b.text === '普通歌词');
    expect(plainBlock?.excluded).toBe(false);
    const multiTsBlock = blocks.find((b) => b.text === '双时间戳普通歌词');
    expect(multiTsBlock?.excluded).toBe(false);

    // 4. Duet speaker line is retained and prefix stripped; tail studio/engineer credits are excluded
    const duetBlock = blocks.find((b) => b.text === '第十一句声部唱词');
    expect(duetBlock?.excluded).toBe(false);
    expect(blocks[11].text).toBe('母带后期处理录音室：A&M Mastering Studios');
    expect(blocks[11].excluded).toBe(true);
    expect(blocks[12].text).toBe('录音师：Craig Burbidge/陶喆');
    expect(blocks[12].excluded).toBe(true);
    expect(blocks[13].text).toBe('混音师：Craig Burbidge');
    expect(blocks[13].excluded).toBe(true);

    // 5. Draft built from blocks strictly omits excluded lines
    const draftLrc = buildAlignLyricsFromBlocks(blocks, 'lrc');
    expect(draftLrc).not.toContain('词：张三');
    expect(draftLrc).not.toContain('Mixing: Tom');
    expect(draftLrc).not.toContain('Vocal：xxx');
    expect(draftLrc).not.toContain('原唱：xxx');
    expect(draftLrc).not.toContain('《晴天》- 周杰伦');
    expect(draftLrc).not.toContain('母带后期处理录音室');
    expect(draftLrc).not.toContain('录音师');
    expect(draftLrc).not.toContain('混音师');
    expect(draftLrc).toContain('[00:12.34]普通歌词');
    expect(draftLrc).toContain('[00:27.00]第十一句声部唱词');

    // 6. Restoring an excluded block immediately brings it back into the draft verbatim
    const restoredBlocks = blocks.map((b) =>
      b.text === 'Mixing: Tom' ? { ...b, excluded: false } : b,
    );
    const restoredDraftLrc = buildAlignLyricsFromBlocks(restoredBlocks, 'lrc');
    expect(restoredDraftLrc).toContain('[00:02.00]Mixing: Tom');
    expect(buildAlignLyricsFromBlocks(restoredBlocks, 'txt')).toContain('Mixing: Tom');
  });

  it('exempts duet/speaker prefixes and recurring character roles while excluding one-off colon lines', () => {
    const duetRaw = [
      '[00:01.00]词：简宁',
      '[00:02.00]曲：徐日勤',
      '[00:03.00]企划：宝丽金',
      '[00:24.37]男：难解百般愁 相知爱意浓',
      '[00:30.38]女：情海变苍茫 痴心遇冷风',
      '[00:36.38]男：分飞各天涯 他朝可会相逢',
      '[00:42.39]女：萧萧风声凄泣暴雨中',
      '[00:48.40]合：人海里漂浮 辗转却是梦',
    ].join('\n');

    const duetBlocks = buildTimelineBlocks(
      parseSourceLines(duetRaw, '相思风雨中'),
      new Set(),
      240,
    );
    expect(duetBlocks).toHaveLength(8);
    // Credits at top are auto-excluded
    expect(duetBlocks[0].excluded).toBe(true);
    expect(duetBlocks[1].excluded).toBe(true);
    expect(duetBlocks[2].excluded).toBe(true);
    // Duet lyrics are retained and their speaker prefix is stripped (and recorded for preview)
    expect(duetBlocks.slice(3).every((b) => !b.excluded)).toBe(true);
    expect(duetBlocks[3].text).toBe('难解百般愁 相知爱意浓');
    expect(duetBlocks[3].strippedPrefix).toBe('男：');
    expect(duetBlocks[4].text).toBe('情海变苍茫 痴心遇冷风');
    expect(duetBlocks[4].strippedPrefix).toBe('女：');
    expect(duetBlocks[7].text).toBe('人海里漂浮 辗转却是梦');
    expect(duetBlocks[7].strippedPrefix).toBe('合：');
    // Stripped prefixes must never leak into AI alignment draft
    const duetDraft = buildAlignLyricsFromBlocks(duetBlocks, 'txt');
    expect(duetDraft).not.toContain('男：');
    expect(duetDraft).not.toContain('女：');
    expect(duetDraft).toContain('难解百般愁 相知爱意浓');

    // Recurring character role (any length) is retained & stripped; one-off colon lines are excluded
    const roleRaw = [
      '[00:01.00]Mixing: Tom',
      '[00:05.00]佐仓绫音：第一句角色唱词',
      '[00:08.00]窗外的麻雀 在电线杆上多嘴',
      '[00:12.00]你说这一句 很有夏天的感觉',
      '[00:16.00]未知制作项：某人',
      '[00:44.00]佐仓绫音：第二句再次出现的角色唱词',
    ].join('\n');

    const roleBlocks = buildTimelineBlocks(
      parseSourceLines(roleRaw, '测试曲'),
      new Set(),
      180,
    );
    expect(roleBlocks[0].excluded).toBe(true); // Mixing: Tom
    expect(roleBlocks[1].excluded).toBe(false); // 佐仓绫音 recurs
    expect(roleBlocks[1].text).toBe('第一句角色唱词');
    expect(roleBlocks[4].excluded).toBe(true); // One-off colon line excluded
    expect(roleBlocks[5].excluded).toBe(false);
    expect(roleBlocks[5].text).toBe('第二句再次出现的角色唱词');
  });
});
