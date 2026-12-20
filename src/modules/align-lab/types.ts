export interface ParsedSourceLine {
  id: string;
  lineNumber: number;
  rawLine: string;
  text: string;
  originalTimeSec: number | null;
  isMetaTag?: boolean;
  isCreditCandidate: boolean;
  creditReason?: string;
  isHeadColonCandidate?: boolean;
  headColonReason?: string;
  isTitlePrefixCandidate?: boolean;
  titleMatchReason?: string;
  strippedPrefix?: string;
}

export interface TimelineBlock {
  id: string;
  lineNumber: number;
  text: string;
  strippedPrefix?: string;
  beginSec: number;
  endSec: number;
  isCreditCandidate: boolean;
  excluded?: boolean;
  excludedReason?: string;
  issues?: string[];
}

export interface DragState {
  blockId: string;
  mode: 'move' | 'resize-left' | 'resize-right';
  startClientX: number;
  startScrollLeft: number;
  origBegin: number;
  origEnd: number;
  minBegin: number;
  maxEnd: number;
}

export type RmsSource = 'pcm' | 'fallback';

export interface LoudnessTrackData {
  rmsFrames: Float32Array;
  vocalRmsFrames?: Float32Array | null;
  rmsSource: RmsSource;
  decodedDurationSec: number;
}

export interface VisibleTimeWindow {
  startSec: number;
  endSec: number;
}

export type AlignPreset = 'fast' | 'hq';
export type AlignLanguage = 'zh' | 'zh+en' | 'ja' | 'yue';
export type AlignInputMode = 'txt' | 'lrc';
export type AlignStrategy = 'lrc_anchor' | 'tifa_global' | 'whisper_tifa';
export type AlignJobStatus =
  | 'queued'
  | 'transcoding'
  | 'separating'
  | 'whisper_anchoring'
  | 'aligning'
  | 'postprocessing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AuditionTrackMode = 'original' | 'vocals';

export interface AlignGpuInfo {
  available: boolean;
  name: string | null;
  totalVramMb?: number | null;
  freeVramMb?: number | null;
  allocatedVramMb?: number | null;
  cudaVersion?: string | null;
  torchVersion?: string | null;
}

export interface AlignPresetInfo {
  label: string;
  modelFilename: string;
  description: string;
}

export interface AlignHealthResponse {
  status: string;
  gpu: AlignGpuInfo;
  ffmpegReady: boolean;
  tifaReady: boolean;
  whisperReady: boolean;
  strategies: AlignStrategy[];
  inputModes: AlignInputMode[];
  presets: Record<string, AlignPresetInfo>;
  languages: string[];
}

export interface AlignResultLine {
  index: number;
  beginSec: number;
  endSec: number;
  text: string;
  issues: string[];
}

export interface AlignHealthReport {
  totalLines: number;
  badScore: number;
  zeroStartCount: number;
  early3Count: number;
  introSqueeze: boolean;
  teleportCount: number;
  stretchCount: number;
  overlapCount: number;
  overlapsFixedCount: number;
  tailsTrimmedCount: number;
  skippedTokensCount: number;
  skippedRatio: number;
  mismatchWarning: boolean;
  mismatchReason: string | null;
  summary: string;
}

export interface AlignJobTiming {
  transcodeSec: number;
  separateSec: number;
  whisperSec?: number;
  alignSec: number;
  postprocessSec: number;
  totalSec: number;
}

export interface AlignWhisperInfo {
  segmentCount: number;
  matchedLineCount: number;
  overlapRatio: number;
  detectedLanguage?: string | null;
  windowCount?: number;
}

export interface AlignPreprocessedInfo {
  rawLineCount: number;
  alignedLineCount: number;
  creditsRemovedCount: number;
  translationsStrippedCount: number;
  bilingualMode?: string | null;
  lrcAnchorCount?: number;
}

export interface AlignJobResult {
  alignedLrcRaw: string;
  lines: AlignResultLine[];
  healthReport: AlignHealthReport;
  vocalsAudioUrl: string | null;
  cacheKey: string | null;
  durationSec: number;
  cacheHit: boolean;
  separateVocals: boolean;
  preset: string;
  language: string;
  offsetSec: number;
  inputMode?: AlignInputMode | string;
  alignStrategy?: AlignStrategy | string;
  strategyUsed?: AlignStrategy | string;
  strategyNote?: string | null;
  whisperInfo?: AlignWhisperInfo | null;
  preprocessedInfo?: AlignPreprocessedInfo | null;
  timing?: AlignJobTiming;
  vramPeakMb?: number | null;
}

export interface AlignJobResponse {
  jobId: string;
  status: AlignJobStatus;
  progress: number;
  message: string;
  elapsedSec?: number;
  error?: string | null;
  result?: AlignJobResult | null;
}

export interface PreAlignSnapshot {
  sourceLrcRaw: string;
  restoredLineIds: string[];
  blocks: TimelineBlock[];
}
