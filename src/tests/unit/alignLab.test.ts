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
  buildTimelineBlocksFromAlignResult,
  computeBeforeAfterDeltaMap,
  countLrcTimestampLines,
  describeAlignIssue,
  formatShiftDeltaSec,
  getBlockIssueSeverity,
  hasLrcTimestamps,
  inferAlignLanguageFromSong,
  stripLrcTimestamps,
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
    expect(body.get('audio')).toBeTruthy();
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
});
