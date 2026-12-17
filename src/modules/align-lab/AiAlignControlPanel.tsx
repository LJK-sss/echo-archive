import { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileText,
  Loader2,
  Pin,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  Timer,
  WifiOff,
  X,
} from 'lucide-react';
import { formatLrcTime } from '../../utils/lrc';
import { DEFAULT_ALIGN_API_URL } from './alignApi';
import {
  countLrcTimestampLines,
  describeAlignIssue,
  stripLrcTimestamps,
} from './alignEngine';
import type {
  AlignHealthResponse,
  AlignInputMode,
  AlignJobResponse,
  AlignJobResult,
  AlignJobStatus,
  AlignLanguage,
  AlignPreset,
  AlignStrategy,
} from './types';

function buildPipelineStages(
  includeWhisper: boolean,
  isCancelled: boolean,
): Array<{ key: AlignJobStatus; label: string }> {
  const stages: Array<{ key: AlignJobStatus; label: string }> = [
    { key: 'queued', label: '排队' },
    { key: 'transcoding', label: '转码' },
    { key: 'separating', label: '人声分离' },
  ];
  if (includeWhisper) {
    stages.push({ key: 'whisper_anchoring', label: 'Whisper 锚定' });
  }
  stages.push(
    { key: 'aligning', label: 'TIFA 对齐' },
    { key: 'postprocessing', label: '后处理' },
    isCancelled
      ? { key: 'cancelled', label: '已取消' }
      : { key: 'completed', label: '完成' },
  );
  return stages;
}

const LANGUAGE_OPTIONS: Array<{ value: AlignLanguage; label: string }> = [
  { value: 'zh', label: 'zh（国语）' },
  { value: 'zh+en', label: 'zh+en（中英）' },
  { value: 'ja', label: 'ja（日语）' },
  { value: 'yue', label: 'yue（粤语）' },
];

export type EngineConnectionStatus = 'checking' | 'online' | 'offline';

export interface AiAlignControlPanelProps {
  apiBaseUrl: string;
  onSaveApiBaseUrl: (nextUrl: string) => void;
  engineStatus: EngineConnectionStatus;
  healthInfo: AlignHealthResponse | null;
  engineError: string | null;
  onRefreshHealth: () => void;

  separateVocals: boolean;
  onSeparateVocalsChange: (value: boolean) => void;
  preset: AlignPreset;
  onPresetChange: (value: AlignPreset) => void;
  language: AlignLanguage;
  onLanguageChange: (value: AlignLanguage) => void;
  offsetSec: number;
  onOffsetSecChange: (value: number) => void;
  inputMode: AlignInputMode;
  onInputModeChange: (value: AlignInputMode) => void;
  alignStrategy: AlignStrategy;
  onAlignStrategyChange: (value: AlignStrategy) => void;
  activeTimeSec: number;

  plainLyricsDraft: string;
  onPlainLyricsDraftChange: (value: string) => void;
  onResetPlainLyricsFromTrack: () => void;

  isAligning: boolean;
  activeJob: AlignJobResponse | null;
  jobError: string | null;
  canStartAlign: boolean;
  onStartAlign: () => void;
  onCancelAlign: () => void;
  onDismissCancelledJob: () => void;

  alignResult: AlignJobResult | null;
  canUndoAlign: boolean;
  onUndoAlign: () => void;
  onAuditionAt: (targetSec: number) => void;
  lockedLineNumber?: number | null;
  totalActiveLines?: number;
  onClearAnchorLock?: () => void;
}

export function AiAlignControlPanel({
  apiBaseUrl,
  onSaveApiBaseUrl,
  engineStatus,
  healthInfo,
  engineError,
  onRefreshHealth,
  separateVocals,
  onSeparateVocalsChange,
  preset,
  onPresetChange,
  language,
  onLanguageChange,
  offsetSec,
  onOffsetSecChange,
  inputMode,
  onInputModeChange,
  alignStrategy,
  onAlignStrategyChange,
  activeTimeSec,
  plainLyricsDraft,
  onPlainLyricsDraftChange,
  onResetPlainLyricsFromTrack,
  isAligning,
  activeJob,
  jobError,
  canStartAlign,
  onStartAlign,
  onCancelAlign,
  onDismissCancelledJob,
  alignResult,
  canUndoAlign,
  onUndoAlign,
  onAuditionAt,
  lockedLineNumber = null,
  totalActiveLines = 0,
  onClearAnchorLock,
}: AiAlignControlPanelProps) {
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState(apiBaseUrl);
  const [isLyricsDrawerOpen, setIsLyricsDrawerOpen] = useState(false);

  const cleanedLineCount = stripLrcTimestamps(plainLyricsDraft)
    .split('\n')
    .filter(Boolean).length;
  const anchorLineCount = countLrcTimestampLines(plainLyricsDraft);

  const whisperReady = Boolean(healthInfo?.whisperReady);
  const isJobCancelled = activeJob?.status === 'cancelled';
  const includeWhisperStage =
    alignStrategy === 'whisper_tifa' || activeJob?.status === 'whisper_anchoring';
  const pipelineStages = buildPipelineStages(includeWhisperStage, isJobCancelled);

  const currentStageIndex = activeJob
    ? pipelineStages.findIndex((s) => s.key === activeJob.status)
    : -1;

  const anomalousLines = alignResult
    ? alignResult.lines.filter((line) => line.issues.length > 0)
    : [];

  const handleOpenConfig = () => {
    setUrlDraft(apiBaseUrl);
    setIsConfigOpen((prev) => !prev);
  };

  const handleConfirmUrl = () => {
    onSaveApiBaseUrl(urlDraft);
    setIsConfigOpen(false);
  };

  const gpuDisplayName = healthInfo?.gpu?.available
    ? healthInfo.gpu.name || 'CUDA GPU'
    : 'CPU 模式';

  return (
    <div className="glass-panel rounded-3xl p-4 space-y-3.5">
      {/* Row 1: Local Engine Status & Config Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/70 pb-3 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="accent-soft-bg accent-text inline-flex h-8 w-8 items-center justify-center rounded-xl">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                AI 自动对轴引擎（人声分离 + LRC/Whisper 锚点 + TIFA）
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                对接本地 GPU 推理服务，离线时手动波形与拖拽工作台仍可正常使用
              </p>
            </div>
          </div>

          {/* Engine Status Badge */}
          {engineStatus === 'checking' && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-white/15 dark:bg-white/10 dark:text-slate-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>正在检测本地引擎...</span>
            </span>
          )}
          {engineStatus === 'online' && (
            <span
              title={`服务地址：${apiBaseUrl} · GPU：${gpuDisplayName} · FFmpeg：${healthInfo?.ffmpegReady ? '就绪' : '未就绪'} · TIFA：${healthInfo?.tifaReady ? '就绪' : '未就绪'} · Whisper：${whisperReady ? '就绪' : '未检测到'}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <Cpu className="h-3 w-3" />
              <span className="max-w-[220px] truncate">{gpuDisplayName}</span>
              {whisperReady && (
                <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold">
                  Whisper
                </span>
              )}
            </span>
          )}
          {engineStatus === 'offline' && (
            <span
              title={engineError || `无法连接至 ${apiBaseUrl}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300"
            >
              <WifiOff className="h-3 w-3" />
              <span>本地引擎离线（仅手动模式）</span>
            </span>
          )}
          {(!separateVocals || preset === 'hq') && (
            <button
              type="button"
              onClick={handleOpenConfig}
              title="已修改默认人声分离设置，点击展开设置面板查看或还原"
              className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 transition hover:bg-indigo-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 dark:text-indigo-300"
            >
              <span>
                {!separateVocals ? '跳过分离' : 'HQ 高保真'}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onRefreshHealth}
            aria-label="重新检测对齐后端状态"
            title="重新检测对齐后端状态"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/80 bg-white/70 text-slate-600 transition hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-white/15 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-white/15 dark:hover:text-white"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${engineStatus === 'checking' ? 'animate-spin' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={handleOpenConfig}
            aria-expanded={isConfigOpen}
            aria-label="配置对齐后端地址与高级分离参数"
            title="配置对齐后端地址与高级分离参数（人声分离策略 / 模型预设）"
            className={`flex h-8 w-8 items-center justify-center rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
              isConfigOpen
                ? 'accent-soft-bg accent-text border-transparent'
                : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-white/15 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-white/15 dark:hover:text-white'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Engine & Advanced Settings Panel */}
      {isConfigOpen && (
        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white/60 p-3 dark:border-white/15 dark:bg-white/5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label
              htmlFor="align-backend-url-input"
              className="shrink-0 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              后端地址
            </label>
            <input
              id="align-backend-url-input"
              type="url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmUrl();
              }}
              placeholder={DEFAULT_ALIGN_API_URL}
              className="min-w-0 flex-1 rounded-xl border border-slate-200/80 bg-white/85 px-3 py-1.5 font-mono text-xs text-slate-800 outline-none transition focus:border-rose-400 dark:border-white/15 dark:bg-slate-900/70 dark:text-slate-100"
            />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setUrlDraft(DEFAULT_ALIGN_API_URL)}
                className="rounded-xl border border-slate-200/80 bg-white/70 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-white/15 dark:bg-white/10 dark:text-slate-300"
              >
                默认
              </button>
              <button
                type="button"
                onClick={handleConfirmUrl}
                className="accent-btn rounded-xl px-3 py-1.5 text-xs font-bold text-white shadow transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
              >
                保存并检测
              </button>
              <button
                type="button"
                onClick={() => setIsConfigOpen(false)}
                aria-label="关闭引擎与高级参数设置"
                title="关闭引擎与高级参数设置"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-3 md:grid-cols-2 dark:border-white/10">
            {/* Advanced Option 1: Vocal Separation */}
            <div className="rounded-xl border border-slate-200/70 bg-white/45 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="mb-2 border-b border-slate-200/70 pb-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
                人声分离策略（默认推荐）
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={separateVocals}
                  disabled={isAligning}
                  onClick={() => onSeparateVocalsChange(true)}
                  className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 ${
                    separateVocals
                      ? 'accent-soft-bg accent-text border-transparent'
                      : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                  }`}
                >
                  先分离人声（推荐）
                </button>
                <button
                  type="button"
                  aria-pressed={!separateVocals}
                  disabled={isAligning}
                  onClick={() => onSeparateVocalsChange(false)}
                  className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 ${
                    !separateVocals
                      ? 'accent-soft-bg accent-text border-transparent'
                      : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                  }`}
                >
                  跳过分离（干声）
                </button>
              </div>
            </div>

            {/* Advanced Option 2: Model Preset */}
            <div className="rounded-xl border border-slate-200/70 bg-white/45 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="mb-2 border-b border-slate-200/70 pb-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
                分离模型预设
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={preset === 'fast'}
                  disabled={isAligning || !separateVocals}
                  onClick={() => onPresetChange('fast')}
                  title={
                    healthInfo?.presets?.fast?.description ||
                    '轻量 MDX-Net 人声分离模型，速度快、显存占用低'
                  }
                  className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-45 ${
                    preset === 'fast'
                      ? 'accent-soft-bg accent-text border-transparent'
                      : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                  }`}
                >
                  fast 轻量快速
                </button>
                <button
                  type="button"
                  aria-pressed={preset === 'hq'}
                  disabled={isAligning || !separateVocals}
                  onClick={() => onPresetChange('hq')}
                  title={
                    healthInfo?.presets?.hq?.description ||
                    'BS-Roformer 高保真模型，去伴奏与和声更干净'
                  }
                  className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-45 ${
                    preset === 'hq'
                      ? 'accent-soft-bg accent-text border-transparent'
                      : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                  }`}
                >
                  hq 高保真
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Row 2: Core AI Alignment Options (2x2 balanced grid; distinct non-pill group headers) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Option Group 1: Lyrics Input Mode */}
        <div className="rounded-2xl border border-slate-200/70 bg-white/45 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="mb-2 border-b border-slate-200/70 pb-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
            歌词输入模式
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={inputMode === 'lrc'}
              disabled={isAligning}
              onClick={() => onInputModeChange('lrc')}
              title="保留歌词中的 [mm:ss.xx] 时间戳作为粗锚点，按 ±3.0s 分窗精修"
              className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 ${
                inputMode === 'lrc'
                  ? 'accent-soft-bg accent-text border-transparent'
                  : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
              }`}
            >
              保留已有 LRC 锚点（精修）
            </button>
            <button
              type="button"
              aria-pressed={inputMode === 'txt'}
              disabled={isAligning}
              onClick={() => onInputModeChange('txt')}
              title="忽略旧时间戳，按纯歌词重新全局对齐或 Whisper 锚定对齐"
              className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 ${
                inputMode === 'txt'
                  ? 'accent-soft-bg accent-text border-transparent'
                  : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
              }`}
            >
              纯文本重对齐（TXT）
            </button>
          </div>
        </div>

        {/* Option Group 2: Alignment Strategy */}
        <div className="rounded-2xl border border-slate-200/70 bg-white/45 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="mb-2 border-b border-slate-200/70 pb-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
            对齐策略
          </div>
          {inputMode === 'lrc' ? (
            <div className="space-y-1">
              <button
                type="button"
                aria-pressed={alignStrategy === 'lrc_anchor'}
                disabled={isAligning}
                onClick={() => onAlignStrategyChange('lrc_anchor')}
                title="基于 LRC 原始时间戳 ±3.0s 分窗精修，锚点不足时自动回退全局对齐"
                className="accent-soft-bg accent-text w-full rounded-xl border border-transparent px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50"
              >
                LRC 锚点分窗精修（自动联动）
              </button>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  当前检测到 {anchorLineCount} 个时间戳锚点，锚点不足时后端将自动回退
                </p>
                {lockedLineNumber !== null && totalActiveLines > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      lockedLineNumber >= totalActiveLines
                        ? 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'border-indigo-500/35 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                    }`}
                  >
                    <Pin className="h-2.5 w-2.5 shrink-0" />
                    <span>
                      {lockedLineNumber >= totalActiveLines
                        ? `已锁定至第 ${lockedLineNumber} 句（无后续待重跑）`
                        : `已锁定至第 ${lockedLineNumber} 句（仅重跑后续 ${totalActiveLines - lockedLineNumber} 句）`}
                    </span>
                    {onClearAnchorLock && (
                      <button
                        type="button"
                        disabled={isAligning}
                        onClick={onClearAnchorLock}
                        aria-label="清除锚点锁定"
                        title="清除锚点锁定，恢复全曲精修"
                        className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full transition hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:opacity-40 dark:hover:bg-white/15"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={alignStrategy === 'tifa_global'}
                disabled={isAligning}
                onClick={() => onAlignStrategyChange('tifa_global')}
                title="使用 TIFA 全局强制对齐，速度更快"
                className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 ${
                  alignStrategy === 'tifa_global'
                    ? 'accent-soft-bg accent-text border-transparent'
                    : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                }`}
              >
                TIFA 标准对齐
              </button>
              <button
                type="button"
                aria-pressed={alignStrategy === 'whisper_tifa'}
                disabled={isAligning || !whisperReady}
                onClick={() => onAlignStrategyChange('whisper_tifa')}
                title={
                  !whisperReady
                    ? '未检测到本地 Whisper 模型，请在 align-backend 配置 faster-whisper-large-v3 后重试'
                    : '先用本地 faster-whisper-large-v3 提取 VAD 粗锚点并快筛错歌，再由 TIFA 分窗精细收口'
                }
                className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-45 ${
                  alignStrategy === 'whisper_tifa' && whisperReady
                    ? 'accent-soft-bg accent-text border-transparent'
                    : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                }`}
              >
                Whisper + TIFA 强力防跑飞
              </button>
            </div>
          )}
        </div>

        {/* Option Group 3: Language Override */}
        <div className="rounded-2xl border border-slate-200/70 bg-white/45 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="mb-2 border-b border-slate-200/70 pb-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
            语种覆写
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={language === opt.value}
                disabled={isAligning}
                onClick={() => onLanguageChange(opt.value)}
                className={`rounded-xl border px-2 py-1 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 ${
                  language === opt.value
                    ? 'accent-soft-bg accent-text border-transparent'
                    : 'border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/5 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Option Group 4: Intro Offset */}
        <div className="rounded-2xl border border-slate-200/70 bg-white/45 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="mb-2 border-b border-slate-200/70 pb-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:text-slate-300">
            前奏裁剪偏移（秒）
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={0}
              step={0.5}
              disabled={isAligning}
              aria-label="前奏裁剪偏移秒数"
              value={Number.isFinite(offsetSec) ? offsetSec : 0}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                onOffsetSecChange(
                  Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
                );
              }}
              className="w-full min-w-0 rounded-xl border border-slate-200/80 bg-white/85 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-800 outline-none transition focus:border-rose-400 disabled:opacity-50 dark:border-white/15 dark:bg-slate-900/70 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={isAligning}
              onClick={() =>
                onOffsetSecChange(Number(Math.max(0, activeTimeSec).toFixed(1)))
              }
              aria-label="将当前播放头位置设为前奏偏移"
              title={`将当前播放头位置（${formatLrcTime(activeTimeSec)}）设为前奏偏移`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white/75 text-slate-600 transition hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 dark:border-white/15 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-white/15"
            >
              <Timer className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Row 3: Plain Lyrics Drawer Trigger & Primary AI Align Action */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          aria-expanded={isLyricsDrawerOpen}
          onClick={() => setIsLyricsDrawerOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/70 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
        >
          <FileText className="accent-text h-3.5 w-3.5" />
          <span>
            {inputMode === 'lrc'
              ? `待对齐 LRC 歌词编辑（${cleanedLineCount} 句 · ${anchorLineCount} 锚点）`
              : `待对齐纯歌词编辑（${cleanedLineCount} 行）`}
          </span>
          {isLyricsDrawerOpen ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canUndoAlign && !isAligning && (
            <button
              type="button"
              onClick={onUndoAlign}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/75 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>撤销回对齐前</span>
            </button>
          )}

          {isAligning ? (
            <button
              type="button"
              onClick={onCancelAlign}
              aria-label="取消当前 AI 对齐任务并释放 GPU 队列"
              title="中止后端 GPU 计算并释放对齐任务队列"
              className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/15 px-4 py-2 text-xs font-bold text-red-700 transition hover:bg-red-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 dark:text-red-300"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>取消任务</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!canStartAlign}
              onClick={onStartAlign}
              title={
                engineStatus !== 'online'
                  ? '请先启动本地 align-backend 服务'
                  : cleanedLineCount === 0
                    ? '请先展开并填入待对齐歌词文本'
                    : inputMode === 'lrc'
                      ? '提交当前音频与带时间戳的 LRC 文本至本地引擎执行锚点精修'
                      : '提交当前音频与纯歌词至本地引擎执行自动对轴'
              }
              className="accent-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold text-white shadow-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI 自动对轴</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Lyrics Drawer */}
      {isLyricsDrawerOpen && (
        <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white/55 p-3 dark:border-white/15 dark:bg-black/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              {inputMode === 'lrc'
                ? '编辑或粘贴 LRC 歌词（保留 [mm:ss.xx] 时间戳作为粗锚点，按 lrc_anchor 精修）'
                : '粘贴或修改纯歌词文本（发起对齐时将自动剥离旧 LRC 时间戳与元标签）'}
            </span>
            <button
              type="button"
              disabled={isAligning}
              onClick={onResetPlainLyricsFromTrack}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white/75 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-50 dark:border-white/15 dark:bg-white/10 dark:text-slate-300"
            >
              <RotateCcw className="h-3 w-3" />
              <span>
                {inputMode === 'lrc' ? '从当前轨道恢复 LRC' : '从当前轨道提取纯歌词'}
              </span>
            </button>
          </div>
          <textarea
            rows={5}
            disabled={isAligning}
            value={plainLyricsDraft}
            onChange={(e) => onPlainLyricsDraftChange(e.target.value)}
            placeholder={
              inputMode === 'lrc'
                ? '[00:12.34]每行可保留 LRC 时间戳，直接粘贴即可...'
                : '每行一句歌词，直接粘贴即可...'
            }
            className="w-full rounded-xl border border-slate-200/80 bg-white/85 p-2.5 font-mono text-xs leading-relaxed text-slate-800 outline-none transition focus:border-rose-400 disabled:opacity-60 dark:border-white/15 dark:bg-slate-900/75 dark:text-slate-100"
          />
        </div>
      )}

      {/* Multi-Stage Job Progress Bar (active or cancelled) */}
      {activeJob && (isAligning || isJobCancelled) && (
        <div
          className={`space-y-2.5 rounded-2xl border p-3 ${
            isJobCancelled
              ? 'border-amber-500/35 bg-amber-500/[0.07] dark:border-amber-400/25 dark:bg-amber-500/[0.08]'
              : 'border-rose-400/30 bg-rose-500/[0.06] dark:border-rose-400/20 dark:bg-rose-500/[0.08]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {isJobCancelled ? (
                <Ban className="h-4 w-4 text-amber-600 dark:text-amber-300" />
              ) : (
                <Loader2 className="accent-text h-4 w-4 animate-spin" />
              )}
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                {activeJob.message ||
                  (isJobCancelled
                    ? '已取消对齐任务并释放 GPU 队列'
                    : '正在处理对齐任务...')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                {Math.min(100, Math.max(0, Math.round(activeJob.progress)))}%
              </span>
              {isJobCancelled && (
                <button
                  type="button"
                  onClick={onDismissCancelledJob}
                  aria-label="关闭已取消任务提示"
                  title="关闭已取消任务提示"
                  className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
            <div
              style={{
                width: `${Math.min(100, Math.max(4, activeJob.progress))}%`,
                backgroundColor: isJobCancelled
                  ? '#f59e0b'
                  : 'var(--accent, #f43f5e)',
              }}
              className="h-full rounded-full transition-all duration-300"
            />
          </div>

          <div
            className={`grid grid-cols-3 gap-1.5 ${
              pipelineStages.length >= 7 ? 'sm:grid-cols-7' : 'sm:grid-cols-6'
            }`}
          >
            {pipelineStages.map((stage, idx) => {
              const isCancelledStage = stage.key === 'cancelled';
              const isDone = !isJobCancelled && currentStageIndex > idx;
              const isCurrent = currentStageIndex === idx;
              return (
                <div
                  key={stage.key}
                  className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    isCancelledStage
                      ? 'bg-amber-500/20 text-amber-800 ring-1 ring-amber-500/40 dark:text-amber-200'
                      : isCurrent
                        ? 'accent-soft-bg accent-text ring-1 ring-rose-400/50'
                        : isDone
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white/50 text-slate-400 dark:bg-white/5 dark:text-slate-500'
                  }`}
                >
                  {isCancelledStage && <Ban className="h-3 w-3 shrink-0" />}
                  {isDone && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                  {isCurrent && !isCancelledStage && (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                  )}
                  <span className="truncate">{stage.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Job Error Banner */}
      {jobError && !isAligning && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">AI 自动对轴未能完成</p>
            <p className="mt-0.5 opacity-90">{jobError}</p>
          </div>
        </div>
      )}

      {/* Alignment Result Review & Health Report */}
      {alignResult && !isAligning && (
        <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white/55 p-3 dark:border-white/15 dark:bg-white/[0.04]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  alignResult.healthReport.badScore === 0 &&
                  !alignResult.healthReport.mismatchWarning
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : alignResult.healthReport.badScore >= 25 ||
                        alignResult.healthReport.mismatchWarning
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                {alignResult.healthReport.badScore === 0 &&
                !alignResult.healthReport.mismatchWarning ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                <span>体检异常分 badScore={alignResult.healthReport.badScore}</span>
              </span>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                自动修复 {alignResult.healthReport.overlapsFixedCount} 处重叠 /{' '}
                {alignResult.healthReport.tailsTrimmedCount} 处长尾音
              </span>
              {alignResult.timing && (
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  耗时 {alignResult.timing.totalSec.toFixed(1)}s
                  {alignResult.cacheHit ? '（命中人声缓存）' : ''}
                </span>
              )}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              满意后请点击顶部「一键写回曲库并同步播放器」
            </span>
          </div>

          <p className="text-xs text-slate-700 dark:text-slate-200">
            {alignResult.healthReport.summary}
          </p>

          {alignResult.strategyNote && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              策略说明：{alignResult.strategyNote}
            </p>
          )}

          {alignResult.healthReport.mismatchWarning &&
            alignResult.healthReport.mismatchReason && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{alignResult.healthReport.mismatchReason}</span>
              </div>
            )}

          {anomalousLines.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-200/70 pt-2 dark:border-white/10">
              <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                异常句快捷复核（共 {anomalousLines.length} 句，点击跳转试听）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {anomalousLines.map((line) => {
                  const labels = line.issues.map(
                    (code) => describeAlignIssue(code).label,
                  );
                  return (
                    <button
                      key={`${line.index}-${line.beginSec}`}
                      type="button"
                      onClick={() => onAuditionAt(line.beginSec)}
                      title={`第 ${line.index + 1} 句 [${formatLrcTime(line.beginSec)}] ${line.text} — ${labels.join('、')}`}
                      className="inline-flex max-w-[260px] items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-700 transition hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 dark:text-red-300"
                    >
                      <Play className="h-2.5 w-2.5 shrink-0 fill-current" />
                      <span className="shrink-0 font-mono font-bold">
                        {formatLrcTime(line.beginSec)}
                      </span>
                      <span className="shrink-0 rounded bg-red-500/20 px-1 text-[10px] font-bold">
                        {labels[0]}
                      </span>
                      <span className="truncate">{line.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
