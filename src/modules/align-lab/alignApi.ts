import type {
  AlignHealthResponse,
  AlignInputMode,
  AlignJobResponse,
  AlignLanguage,
  AlignPreset,
  AlignStrategy,
} from './types';

const VALID_STRATEGIES: readonly AlignStrategy[] = [
  'tifa_global',
  'lrc_anchor',
  'whisper_tifa',
];

const VALID_INPUT_MODES: readonly AlignInputMode[] = ['txt', 'lrc'];

export const ALIGN_API_STORAGE_KEY = 'echoarchive.alignApiUrl';
export const DEFAULT_ALIGN_API_URL =
  import.meta.env.VITE_ALIGN_API_URL || 'http://127.0.0.1:8765';

export interface SubmitAlignJobPayload {
  audioFile?: File | null;
  audioUrl?: string;
  fileName?: string;
  lyrics: string;
  separateVocals: boolean;
  preset: AlignPreset;
  language: AlignLanguage;
  offsetSec: number;
  inputMode?: AlignInputMode;
  alignStrategy?: AlignStrategy;
  refineFromLine?: number | null;
}

export interface PollAlignJobOptions {
  intervalMs?: number;
  signal?: AbortSignal;
  onUpdate?: (job: AlignJobResponse) => void;
}

export function normalizeAlignBaseUrl(url: string | null | undefined): string {
  const trimmed = (url ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_ALIGN_API_URL.replace(/\/+$/, '');
}

export function getStoredAlignBaseUrl(): string {
  if (typeof window === 'undefined') {
    return normalizeAlignBaseUrl(DEFAULT_ALIGN_API_URL);
  }
  try {
    const saved = window.localStorage.getItem(ALIGN_API_STORAGE_KEY);
    return normalizeAlignBaseUrl(saved || DEFAULT_ALIGN_API_URL);
  } catch {
    return normalizeAlignBaseUrl(DEFAULT_ALIGN_API_URL);
  }
}

export function saveAlignBaseUrl(url: string): string {
  const normalized = normalizeAlignBaseUrl(url);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ALIGN_API_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  return normalized;
}

export function resolveBackendAssetUrl(
  baseUrl: string,
  assetPath: string | null | undefined,
): string | null {
  if (!assetPath) return null;
  const trimmed = assetPath.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const base = normalizeAlignBaseUrl(baseUrl);
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${base}${path}`;
}

function createAbortError(): Error {
  const err = new Error('已取消当前对齐任务');
  err.name = 'AbortError';
  return err;
}

function inferAudioFileName(
  audioUrl?: string,
  fallbackName?: string,
  mimeType?: string,
): string {
  if (fallbackName && /\.[a-z0-9]{2,5}$/i.test(fallbackName.trim())) {
    return fallbackName.trim();
  }
  if (audioUrl) {
    try {
      const cleanPath = audioUrl.split('?')[0].split('#')[0];
      const seg = cleanPath.split('/').pop();
      if (seg && /\.[a-z0-9]{2,5}$/i.test(seg)) {
        return decodeURIComponent(seg);
      }
    } catch {
      // Ignore URL parsing issues
    }
  }
  const stem = (fallbackName || 'track').replace(/[^\w\u4e00-\u9fff-]+/g, '_');
  const ext = mimeType?.includes('wav')
    ? 'wav'
    : mimeType?.includes('flac')
      ? 'flac'
      : mimeType?.includes('ogg')
        ? 'ogg'
        : mimeType?.includes('mp4') || mimeType?.includes('m4a')
          ? 'm4a'
          : 'mp3';
  return `${stem}.${ext}`;
}

async function extractErrorMessage(
  response: Response,
  fallbackPrefix: string,
): Promise<string> {
  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await response.json()) as {
        detail?: string | Array<{ msg?: string }>;
        message?: string;
        error?: string;
      };
      if (typeof data.detail === 'string' && data.detail.trim()) {
        return data.detail.trim();
      }
      if (Array.isArray(data.detail) && data.detail.length > 0) {
        const msgs = data.detail
          .map((item) => item?.msg)
          .filter((m): m is string => Boolean(m));
        if (msgs.length > 0) return msgs.join('；');
      }
      if (typeof data.error === 'string' && data.error.trim()) {
        return data.error.trim();
      }
      if (typeof data.message === 'string' && data.message.trim()) {
        return data.message.trim();
      }
    } else {
      const text = (await response.text()).trim();
      if (text) return text.slice(0, 200);
    }
  } catch {
    // Ignore parse failure
  }
  return `${fallbackPrefix}（HTTP ${response.status}）`;
}

export async function checkAlignHealth(
  baseUrl: string,
  signal?: AbortSignal,
  timeoutMs = 4500,
): Promise<AlignHealthResponse> {
  const endpoint = `${normalizeAlignBaseUrl(baseUrl)}/health`;
  const timeoutController = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    timeoutController.abort();
  };
  if (signal) {
    if (signal.aborted) {
      timeoutController.abort();
    } else {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer =
    timeoutMs > 0
      ? globalThis.setTimeout(() => {
          timedOut = true;
          timeoutController.abort();
        }, timeoutMs)
      : null;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: timeoutController.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new Error('对齐后端健康检查超时，服务可能已关闭或网络不可达');
    }
    throw err;
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }

  if (!response.ok) {
    throw new Error(await extractErrorMessage(response, '对齐引擎健康检查失败'));
  }
  const raw = (await response.json()) as Partial<AlignHealthResponse> & {
    strategies?: unknown;
    inputModes?: unknown;
  };
  if (!raw || typeof raw !== 'object' || typeof raw.status !== 'string') {
    throw new Error('对齐引擎返回了无效的健康检查响应');
  }
  const strategies = Array.isArray(raw.strategies)
    ? raw.strategies.filter((item): item is AlignStrategy =>
        VALID_STRATEGIES.includes(item as AlignStrategy),
      )
    : (['tifa_global', 'lrc_anchor'] as AlignStrategy[]);
  const inputModes = Array.isArray(raw.inputModes)
    ? raw.inputModes.filter((item): item is AlignInputMode =>
        VALID_INPUT_MODES.includes(item as AlignInputMode),
      )
    : (['txt', 'lrc'] as AlignInputMode[]);

  return {
    status: raw.status,
    gpu: raw.gpu ?? { available: false, name: null },
    ffmpegReady: Boolean(raw.ffmpegReady),
    tifaReady: Boolean(raw.tifaReady),
    whisperReady: Boolean(raw.whisperReady),
    strategies,
    inputModes,
    presets: raw.presets ?? {},
    languages: Array.isArray(raw.languages)
      ? raw.languages
      : ['zh', 'zh+en', 'ja', 'yue'],
  };
}

export async function submitAlignJob(
  baseUrl: string,
  payload: SubmitAlignJobPayload,
  signal?: AbortSignal,
): Promise<AlignJobResponse> {
  if (!payload.lyrics.trim()) {
    throw new Error('待对齐歌词不能为空');
  }

  let audioBlob: Blob;
  let audioFileName: string;

  if (payload.audioFile) {
    audioBlob = payload.audioFile;
    audioFileName =
      payload.audioFile.name ||
      inferAudioFileName(undefined, payload.fileName, payload.audioFile.type);
  } else if (payload.audioUrl) {
    const audioRes = await fetch(payload.audioUrl, { signal });
    if (!audioRes.ok) {
      throw new Error(`无法读取当前歌曲音频（HTTP ${audioRes.status}）`);
    }
    audioBlob = await audioRes.blob();
    audioFileName = inferAudioFileName(
      payload.audioUrl,
      payload.fileName,
      audioBlob.type,
    );
  } else {
    throw new Error('当前曲目缺少可用音频文件');
  }

  const formData = new FormData();
  formData.append('audio', audioBlob, audioFileName);
  formData.append('lyrics', payload.lyrics);
  formData.append('separateVocals', String(Boolean(payload.separateVocals)));
  formData.append('preset', payload.preset);
  formData.append('language', payload.language);
  formData.append(
    'offsetSec',
    String(Number.isFinite(payload.offsetSec) ? Math.max(0, payload.offsetSec) : 0),
  );
  formData.append('inputMode', payload.inputMode ?? 'txt');
  formData.append('alignStrategy', payload.alignStrategy ?? 'tifa_global');
  if (
    payload.inputMode === 'lrc' &&
    payload.refineFromLine !== undefined &&
    payload.refineFromLine !== null &&
    Number.isInteger(payload.refineFromLine) &&
    payload.refineFromLine >= 1
  ) {
    formData.append('refineFromLine', String(payload.refineFromLine));
  }

  const endpoint = `${normalizeAlignBaseUrl(baseUrl)}/api/align/jobs`;
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!response.ok) {
    throw new Error(await extractErrorMessage(response, '提交 AI 对齐任务失败'));
  }

  const data = (await response.json()) as AlignJobResponse;
  if (!data?.jobId) {
    throw new Error('服务端未返回有效的对齐任务 ID');
  }
  return data;
}

export async function cancelAlignJob(
  baseUrl: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<AlignJobResponse> {
  const endpoint = `${normalizeAlignBaseUrl(baseUrl)}/api/align/jobs/${encodeURIComponent(jobId)}/cancel`;
  const response = await fetch(endpoint, {
    method: 'POST',
    signal,
  });
  if (!response.ok) {
    throw new Error(await extractErrorMessage(response, '取消对齐任务失败'));
  }
  return (await response.json()) as AlignJobResponse;
}

export async function fetchAlignJob(
  baseUrl: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<AlignJobResponse> {
  const endpoint = `${normalizeAlignBaseUrl(baseUrl)}/api/align/jobs/${encodeURIComponent(jobId)}`;
  const response = await fetch(endpoint, {
    method: 'GET',
    signal,
  });
  if (!response.ok) {
    throw new Error(await extractErrorMessage(response, '查询对齐任务状态失败'));
  }
  return (await response.json()) as AlignJobResponse;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function pollAlignJob(
  baseUrl: string,
  jobId: string,
  options: PollAlignJobOptions = {},
): Promise<AlignJobResponse> {
  const intervalMs = Math.max(150, options.intervalMs ?? 700);
  const { signal, onUpdate } = options;

  while (true) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    const job = await fetchAlignJob(baseUrl, jobId, signal);
    onUpdate?.(job);

    if (job.status === 'completed' || job.status === 'cancelled') {
      return job;
    }
    if (job.status === 'failed') {
      throw new Error(job.error || job.message || 'AI 对齐任务执行失败');
    }

    await sleepWithAbort(intervalMs, signal);
  }
}
