import type { Song } from '../../types/music';
import { formatLrcTime } from '../../utils/lrc';
import type {
  AlignInputMode,
  AlignLanguage,
  AlignResultLine,
  ParsedSourceLine,
  TimelineBlock,
} from './types';

export const RMS_STEP_SEC = 0.025;
export const MIN_PX_PER_SEC = 50;
export const MAX_PX_PER_SEC = 240;
export const DEFAULT_PX_PER_SEC = 100;
export const MIN_BLOCK_DURATION = 0.25;
export const SNAP_THRESHOLD_SEC = 0.05;

const LRC_LINE_REGEX = /^\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\](.*)$/;
const EXTRA_LEADING_LRC_TIMESTAMPS_REGEX = /^(?:\[\d{1,3}:\d{1,2}(?:\.\d{1,3})?\])+\s*/;
const ANY_COLON_REGEX = /[:：]/;
const COLON_PREFIX_REGEX = /^([^:：]+)[:：]/;
export const HEAD_COLON_EXCLUDE_REASON =
  '含冒号，疑似制作信息（已自动去除，可点还原）';
const LRC_META_TAG_REGEX =
  /^\[(ti|ar|al|by|offset|re|ve|length|id|hash|kana|sign|qq|total):(.*)\]$/i;
const CREDIT_KEYWORDS_REGEX =
  /^(?:作词|作曲|编曲|词曲|混音(?:师|室)?|母带(?:后期处理)?(?:工程师|录音室)?|制作人|监制|出品|发行|版权|演唱|原唱|翻唱|主唱|录音(?:师|室)?|剪辑录音室|演奏|和声|吉他|贝斯|鼓手?|键盘|弦乐|词|曲|OP|SP)\s*[:：\-—/／]|^(?:©|℗|All\s+Rights\s+Reserved|Lyricist|Composer|Arranger|Arrangement|Producer|Written\s+by|Composed\s+by|Arranged\s+by|Produced\s+by|Mixed\s+by|Mastered\s+by|Lyrics?\s+by|Backing\s+Vocals?|Vocals?|Mixing|Mastering|Programmed|Recording|Recorded|Studio|Engineer|Guitar|Bass|Drums|Piano|Keyboard|Strings|Credits?)\b/i;
const SPEAKER_PREFIX_WHITELIST_REGEX =
  /^(?:男|女|合|合唱|齐|齐唱|独|独唱|童|童声|[A-D]|All|Both|Male|Female|Duet)$/i;

export function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function safeClamp(value: number, min: number, max: number): number {
  const num = safeFinite(value, min);
  if (max < min) return min;
  return Math.min(max, Math.max(min, num));
}

export function roundTwo(value: number): number {
  return Number(safeFinite(value, 0).toFixed(2));
}

export function getFileStem(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim().toLowerCase();
}

export function isAudioFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    file.type.startsWith('audio/') ||
    lower.endsWith('.mp3') ||
    lower.endsWith('.wav') ||
    lower.endsWith('.ogg') ||
    lower.endsWith('.m4a') ||
    lower.endsWith('.flac')
  );
}

export function isLyricFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith('.lrc') || lower.endsWith('.txt');
}

/**
 * Strips leading speaker/role prefix before the first ':' or '：' (any length),
 * as long as non-empty lyric text remains after the colon.
 */
export function stripShortColonPrefix(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const match = COLON_PREFIX_REGEX.exec(trimmed);
  if (!match) return trimmed;
  const rest = trimmed.slice(match[0].length).trim();
  return rest.length > 0 ? rest : trimmed;
}

function normalizeForTitleMatch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function levenshteinDistance(a: string, b: string): number {
  const aChars = Array.from(a);
  const bChars = Array.from(b);
  const m = aChars.length;
  const n = bChars.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = aChars[i - 1] === bChars[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function extractTitleCandidates(songTitle: string): string[] {
  const raw = songTitle.trim();
  if (!raw) return [];

  const parts = new Set<string>();
  parts.add(raw);

  // Main title before trailing " - Artist" / " — Artist"
  const dashSplit = raw.split(/\s+[-—–]\s+/);
  if (dashSplit.length > 1 && dashSplit[0].trim()) {
    parts.add(dashSplit[0].trim());
  }

  // Main title without parenthetical/bracketed suffixes
  const withoutParens = raw
    .replace(/[（([【][^）)\]]*[）)\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (withoutParens) {
    parts.add(withoutParens);
  }

  // Parenthetical aliases (e.g. translated title inside parentheses)
  const parenRegex = /[（([【]([^）)\]]+)[）)\]]/g;
  let match: RegExpExecArray | null = parenRegex.exec(raw);
  while (match !== null) {
    const inner = match[1].trim();
    if (inner) parts.add(inner);
    match = parenRegex.exec(raw);
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const norm = normalizeForTitleMatch(part);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    normalized.push(norm);
  }
  return normalized;
}

/**
 * Fuzzy-searches ONLY from the beginning of the first lyric line to detect
 * whether it starts with song-title metadata. Occurrences in the middle of the
 * sentence are intentionally ignored.
 */
export function detectFirstLineTitlePrefix(
  lineText: string,
  songTitle?: string,
): { matched: boolean; reason?: string } {
  if (!songTitle || !songTitle.trim()) return { matched: false };
  const normLine = normalizeForTitleMatch(lineText);
  if (!normLine) return { matched: false };

  const lineChars = Array.from(normLine);
  const candidates = extractTitleCandidates(songTitle);

  for (const cand of candidates) {
    const candChars = Array.from(cand);
    const candLen = candChars.length;
    if (candLen === 0) continue;

    // 1-character title: only match exact entire line to avoid false positives
    if (candLen === 1) {
      if (normLine === cand) {
        return {
          matched: true,
          reason: `首句开头匹配歌名「${songTitle.trim()}」（已自动去除，可点还原）`,
        };
      }
      continue;
    }

    // Exact prefix match from index 0
    if (normLine.startsWith(cand)) {
      return {
        matched: true,
        reason: `首句开头匹配歌名「${songTitle.trim()}」（已自动去除，可点还原）`,
      };
    }

    // Line is a substantial prefix of the title itself
    if (
      lineChars.length >= 2 &&
      cand.startsWith(normLine) &&
      lineChars.length / candLen >= 0.6
    ) {
      return {
        matched: true,
        reason: `首句开头匹配歌名「${songTitle.trim()}」（已自动去除，可点还原）`,
      };
    }

    // Fuzzy prefix match strictly anchored at index 0
    if (candLen >= 3) {
      const maxDist = candLen === 3 ? 1 : Math.floor(candLen * 0.25);
      if (maxDist <= 0) continue;

      // Require strong start-of-line anchor so mid-line occurrences never match
      const firstCharMatches = lineChars[0] === candChars[0];
      let headAnchorOk = firstCharMatches;
      if (!headAnchorOk && candLen >= 5 && lineChars.length >= 3) {
        const lineHead = new Set(lineChars.slice(0, 3));
        let shared = 0;
        for (let k = 0; k < 3; k += 1) {
          if (lineHead.has(candChars[k])) shared += 1;
        }
        headAnchorOk = shared >= 2;
      }
      if (!headAnchorOk) continue;

      const minPrefixLen = Math.max(2, candLen - maxDist);
      const maxPrefixLen = Math.min(lineChars.length, candLen + maxDist);
      for (let prefixLen = minPrefixLen; prefixLen <= maxPrefixLen; prefixLen += 1) {
        const prefix = lineChars.slice(0, prefixLen).join('');
        const dist = levenshteinDistance(cand, prefix);
        if (dist <= maxDist) {
          return {
            matched: true,
            reason: `首句开头模糊匹配歌名「${songTitle.trim()}」（已自动去除，可点还原）`,
          };
        }
      }
    }
  }

  return { matched: false };
}

export function parseSourceLines(
  raw: string,
  songTitle?: string,
): ParsedSourceLine[] {
  const rawLines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const total = rawLines.length;

  // Pass 1: strip timestamps & detect meta tags + gather colon-prefix frequencies across the song
  let nonMetaCount = 0;
  const preliminary = rawLines.map((rawLine, index) => {
    let originalTimeSec: number | null = null;
    let text = rawLine;
    let creditReason: string | undefined;

    const metaMatch = LRC_META_TAG_REGEX.exec(rawLine);
    const isMetaTag = Boolean(metaMatch);
    if (metaMatch) {
      text = rawLine;
      creditReason = `LRC 元数据 [${metaMatch[1].toLowerCase()}]`;
    } else {
      const lrcMatch = LRC_LINE_REGEX.exec(rawLine);
      if (lrcMatch) {
        const min = Number(lrcMatch[1]);
        const sec = Number(lrcMatch[2]);
        if (Number.isFinite(min) && Number.isFinite(sec) && sec < 60) {
          const fracRaw = lrcMatch[3] ?? '0';
          const fracSec = Number(fracRaw.padEnd(3, '0').slice(0, 3)) / 1000;
          const totalSec = min * 60 + sec + (Number.isFinite(fracSec) ? fracSec : 0);
          originalTimeSec = roundTwo(Math.max(0, totalSec));
        }
        const strippedBody = lrcMatch[4]
          .replace(EXTRA_LEADING_LRC_TIMESTAMPS_REGEX, '')
          .trim();
        text = strippedBody || '♪';
      }
    }

    const nonMetaIndex = isMetaTag ? -1 : nonMetaCount;
    if (!isMetaTag) {
      nonMetaCount += 1;
    }

    const prefixMatch = !isMetaTag ? COLON_PREFIX_REGEX.exec(text) : null;
    const colonPrefix = prefixMatch ? prefixMatch[1].trim() : null;

    return {
      rawLine,
      index,
      originalTimeSec,
      text,
      isMetaTag,
      creditReason,
      nonMetaIndex,
      colonPrefix,
    };
  });

  // Count non-credit colon prefixes to detect recurring duet/character speaker tags
  const prefixTotalCount = new Map<string, number>();
  const prefixBodyCount = new Map<string, number>();
  for (const item of preliminary) {
    if (item.isMetaTag || !item.colonPrefix) continue;
    if (CREDIT_KEYWORDS_REGEX.test(item.text)) continue;
    const key = item.colonPrefix.toLowerCase();
    prefixTotalCount.set(key, (prefixTotalCount.get(key) ?? 0) + 1);
    if (item.nonMetaIndex >= 10) {
      prefixBodyCount.set(key, (prefixBodyCount.get(key) ?? 0) + 1);
    }
  }

  // Pass 2: classify across the full song:
  // - Duet/speaker whitelist & recurring character role tags are kept with their colon prefix stripped (any length).
  // - All other lines containing ':' / '：' anywhere in the song are auto-marked excluded (restorable in 1 click).
  let checkedFirstLyricLine = false;

  return preliminary.map((item) => {
    const {
      rawLine,
      index,
      originalTimeSec,
      isMetaTag,
      colonPrefix,
    } = item;
    let { text, creditReason } = item;

    const inHeadOrTail = index < 10 || index >= Math.max(0, total - 10);
    const keywordMatch = !isMetaTag ? CREDIT_KEYWORDS_REGEX.exec(text) : null;
    const isCreditCandidate =
      isMetaTag || (inHeadOrTail && Boolean(keywordMatch)) || Boolean(keywordMatch);

    if (isCreditCandidate && !creditReason && keywordMatch) {
      creditReason = `匹配制作/版权词「${keywordMatch[0].trim()}」`;
    }

    const prefixKey = colonPrefix ? colonPrefix.toLowerCase() : null;
    const totalOcc = prefixKey ? (prefixTotalCount.get(prefixKey) ?? 0) : 0;
    const bodyOcc = prefixKey ? (prefixBodyCount.get(prefixKey) ?? 0) : 0;
    const isWhitelistedSpeaker =
      Boolean(colonPrefix) &&
      !isCreditCandidate &&
      SPEAKER_PREFIX_WHITELIST_REGEX.test(colonPrefix!);
    const isRecurringSpeaker =
      Boolean(prefixKey) &&
      !isCreditCandidate &&
      totalOcc >= 2 &&
      (bodyOcc >= 1 || totalOcc >= 3 || nonMetaCount <= 12);

    // 1. Any non-speaker line with ':' / '：' anywhere in the song is marked as excluded candidate
    const isHeadColonCandidate =
      !isMetaTag &&
      ANY_COLON_REGEX.test(text) &&
      !isWhitelistedSpeaker &&
      !isRecurringSpeaker;
    const headColonReason = isHeadColonCandidate
      ? HEAD_COLON_EXCLUDE_REASON
      : undefined;

    // 2. Strip colon prefix (any length) on retained speaker/duet lines and record stripped prefix for preview
    let strippedPrefix: string | undefined;
    if (!isMetaTag && !isCreditCandidate && !isHeadColonCandidate) {
      const stripped = stripShortColonPrefix(text);
      if (stripped !== text) {
        const matchedPrefix = COLON_PREFIX_REGEX.exec(text.trim());
        strippedPrefix = matchedPrefix ? matchedPrefix[0] : undefined;
        text = stripped;
      }
    }

    // 3. First-line title fuzzy check skips auto-excluded colon / credit lines
    let isTitlePrefixCandidate = false;
    let titleMatchReason: string | undefined;
    if (
      !isMetaTag &&
      !isCreditCandidate &&
      !isHeadColonCandidate &&
      !checkedFirstLyricLine
    ) {
      checkedFirstLyricLine = true;
      const titleCheck = detectFirstLineTitlePrefix(text, songTitle);
      if (titleCheck.matched) {
        isTitlePrefixCandidate = true;
        titleMatchReason = titleCheck.reason;
      }
    }

    return {
      id: `line-${index}-${rawLine.slice(0, 16)}`,
      lineNumber: index + 1,
      rawLine,
      text,
      originalTimeSec,
      isMetaTag,
      isCreditCandidate,
      creditReason,
      isHeadColonCandidate,
      headColonReason,
      isTitlePrefixCandidate,
      titleMatchReason,
      strippedPrefix,
    };
  });
}

export function buildTimelineBlocks(
  lines: ParsedSourceLine[],
  restoredIds: Set<string>,
  durationSec: number,
): TimelineBlock[] {
  // Keep all non-meta lines in blocks (WYSIWYG); only omit pure LRC meta tags like [ti:]/[ar:]
  const blockLines = lines.filter(
    (line) => !line.isMetaTag || restoredIds.has(line.id),
  );
  if (blockLines.length === 0) return [];

  const safeDur = Math.max(0, safeFinite(durationSec, 0));
  const timedEntries = blockLines.map((line, idx) => {
    const start =
      line.originalTimeSec !== null
        ? Math.max(0, line.originalTimeSec)
        : idx * 3.2;
    return { line, start };
  });

  timedEntries.sort((a, b) => a.start - b.start || a.line.lineNumber - b.line.lineNumber);

  const blocks: TimelineBlock[] = [];
  for (let i = 0; i < timedEntries.length; i += 1) {
    const { line, start } = timedEntries[i];
    const prevEnd = i > 0 ? blocks[i - 1].endSec : 0;
    const beginSec = roundTwo(Math.max(prevEnd, start));
    const nextStart =
      i < timedEntries.length - 1 ? timedEntries[i + 1].start : null;

    let candidateEnd =
      nextStart !== null
        ? Math.min(beginSec + 5.2, Math.max(beginSec + MIN_BLOCK_DURATION, nextStart))
        : safeDur > beginSec + MIN_BLOCK_DURATION
          ? Math.min(safeDur, beginSec + 4.0)
          : beginSec + 3.4;

    if (safeDur > 0 && i === timedEntries.length - 1 && candidateEnd > safeDur) {
      candidateEnd = Math.max(beginSec + MIN_BLOCK_DURATION, safeDur);
    }

    const isAutoExcluded =
      Boolean(line.isHeadColonCandidate) ||
      Boolean(line.isCreditCandidate && !line.isMetaTag) ||
      Boolean(line.isTitlePrefixCandidate);
    const excluded = isAutoExcluded && !restoredIds.has(line.id);
    const excludedReason = line.isHeadColonCandidate
      ? line.headColonReason
      : line.isCreditCandidate && !line.isMetaTag
        ? line.creditReason
          ? `${line.creditReason}（已自动去除，可点还原）`
          : '疑似制作/版权信息（已自动去除，可点还原）'
        : line.titleMatchReason;

    blocks.push({
      id: line.id,
      lineNumber: line.lineNumber,
      text: line.text,
      strippedPrefix: line.strippedPrefix,
      beginSec,
      endSec: roundTwo(Math.max(beginSec + MIN_BLOCK_DURATION, candidateEnd)),
      isCreditCandidate: line.isCreditCandidate || Boolean(line.isHeadColonCandidate),
      excluded,
      excludedReason,
    });
  }

  return blocks;
}

export function normalizeRmsContrast(rawRms: Float32Array): Float32Array {
  const len = rawRms.length;
  const out = new Float32Array(len);
  if (len === 0) return out;

  const sorted = Array.from(rawRms).sort((a, b) => a - b);
  const floor = sorted[Math.min(len - 1, Math.floor(len * 0.1))] ?? 0;
  const peak = sorted[len - 1] ?? 0;
  const denom = Math.max(1e-6, peak - floor);

  for (let i = 0; i < len; i += 1) {
    const ratio = Math.max(0, (rawRms[i] - floor) / denom);
    const stretched = Math.pow(ratio, 1.8);
    out[i] = safeClamp(0.04 + stretched * 0.96, 0.04, 1);
  }
  return out;
}

export function buildFallbackRms(seed: string, durationSec: number): Float32Array {
  const safeDur = Math.max(12, safeFinite(durationSec, 30));
  const frameCount = Math.max(80, Math.ceil(safeDur / RMS_STEP_SEC));
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const raw = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i += 1) {
    const t = i * RMS_STEP_SEC;
    const envelope = 0.35 + 0.65 * Math.sin((i / frameCount) * Math.PI);
    const phrase = Math.max(0, Math.sin(t * 0.95 + (hash % 11)) * 0.5 + 0.5);
    const micro = Math.abs(Math.sin(t * 6.4 + (hash % 23)));
    raw[i] = envelope * (0.62 * phrase + 0.38 * micro);
  }
  return normalizeRmsContrast(raw);
}

export function extractRmsFromAudioBuffer(
  audioBuffer: AudioBuffer,
): { rmsFrames: Float32Array; durationSec: number } {
  const duration = safeFinite(audioBuffer.duration, 0);
  if (duration <= 0 || audioBuffer.length === 0) {
    throw new Error('Empty audio');
  }

  const channelCount = Math.max(1, audioBuffer.numberOfChannels);
  const channels: Float32Array[] = [];
  for (let c = 0; c < channelCount; c += 1) {
    channels.push(audioBuffer.getChannelData(c));
  }

  const samplesPerFrame = Math.max(
    1,
    Math.floor(audioBuffer.sampleRate * RMS_STEP_SEC),
  );
  const frameCount = Math.max(1, Math.ceil(duration / RMS_STEP_SEC));
  const rawRms = new Float32Array(frameCount);
  const totalSamples = audioBuffer.length;
  const stride = Math.max(1, Math.floor(samplesPerFrame / 32));

  for (let f = 0; f < frameCount; f += 1) {
    const start = f * samplesPerFrame;
    const end = Math.min(totalSamples, start + samplesPerFrame);
    let sumSq = 0;
    let count = 0;
    for (let s = start; s < end; s += stride) {
      let mixed = 0;
      for (let c = 0; c < channelCount; c += 1) {
        mixed += channels[c][s] ?? 0;
      }
      mixed /= channelCount;
      sumSq += mixed * mixed;
      count += 1;
    }
    rawRms[f] = count > 0 ? Math.sqrt(sumSq / count) : 0;
  }

  return {
    rmsFrames: normalizeRmsContrast(rawRms),
    durationSec: roundTwo(duration),
  };
}

export function detectEnergyValleys(frames: Float32Array): number[] {
  const len = frames.length;
  if (len < 5) return [];
  const valleys: number[] = [];
  let lastValleySec = -1;

  for (let i = 2; i < len - 2; i += 1) {
    const smoothed =
      (frames[i - 1] + frames[i] * 2 + frames[i + 1]) * 0.25;
    const prevSmoothed =
      (frames[i - 2] + frames[i - 1] * 2 + frames[i]) * 0.25;
    const nextSmoothed =
      (frames[i] + frames[i + 1] * 2 + frames[i + 2]) * 0.25;

    if (
      smoothed < 0.28 &&
      smoothed <= prevSmoothed &&
      smoothed <= nextSmoothed
    ) {
      const timeSec = roundTwo(i * RMS_STEP_SEC);
      if (timeSec - lastValleySec >= 0.15) {
        valleys.push(timeSec);
        lastValleySec = timeSec;
      }
    }
  }
  return valleys;
}

export function resolveCssVarColor(
  el: HTMLElement | null,
  varName: string,
  fallback: string,
): string {
  if (!el || typeof window === 'undefined') return fallback;
  const resolved = window.getComputedStyle(el).getPropertyValue(varName).trim();
  return resolved || fallback;
}

export function findBestSnapTime(
  targetSec: number,
  candidates: number[],
  minSec: number,
  maxSec: number,
): number | null {
  let best: number | null = null;
  let bestDist = SNAP_THRESHOLD_SEC;

  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    if (cand < minSec || cand > maxSec) continue;
    const dist = Math.abs(cand - targetSec);
    if (dist <= bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return best !== null ? roundTwo(best) : null;
}

export function findActiveBlockIndex(
  blocks: TimelineBlock[],
  activeTimeSec: number,
): number {
  if (blocks.length === 0) return -1;
  const t = activeTimeSec + 0.05;
  let found = -1;
  for (let i = 0; i < blocks.length; i += 1) {
    if (blocks[i].excluded) continue;
    if (blocks[i].beginSec <= t) {
      found = i;
    } else {
      break;
    }
  }
  return found;
}

export function shiftTimelineBlocks(
  blocks: TimelineBlock[],
  deltaSec: number,
): TimelineBlock[] {
  const shifted: TimelineBlock[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const item = blocks[i];
    const span = Math.max(MIN_BLOCK_DURATION, item.endSec - item.beginSec);
    const prevEnd = i > 0 ? shifted[i - 1].endSec : 0;
    const nextBegin = roundTwo(Math.max(prevEnd, item.beginSec + deltaSec));
    const nextEnd = roundTwo(nextBegin + span);
    shifted.push({
      ...item,
      beginSec: nextBegin,
      endSec: nextEnd,
    });
  }
  return shifted;
}

export function toggleCreditBlock(
  prevBlocks: TimelineBlock[],
  candidate: ParsedSourceLine,
  isCurrentlyRestored: boolean,
): TimelineBlock[] {
  if (isCurrentlyRestored) {
    return prevBlocks.filter((b) => b.id !== candidate.id);
  }

  const startSec = roundTwo(Math.max(0, candidate.originalTimeSec ?? 0));
  const endSec = roundTwo(startSec + 2.6);
  const combined = [
    ...prevBlocks,
    {
      id: candidate.id,
      lineNumber: candidate.lineNumber,
      text: candidate.text,
      beginSec: startSec,
      endSec,
      isCreditCandidate: true,
    },
  ].sort((a, b) => a.beginSec - b.beginSec || a.lineNumber - b.lineNumber);

  // Enforce non-overlapping order cleanly while preserving existing block lengths
  const resolved: TimelineBlock[] = [];
  for (let i = 0; i < combined.length; i += 1) {
    const cur = combined[i];
    const prevEnd = i > 0 ? resolved[i - 1].endSec : 0;
    const span = Math.max(MIN_BLOCK_DURATION, cur.endSec - cur.beginSec);
    const begin = roundTwo(Math.max(prevEnd, cur.beginSec));
    const end = roundTwo(begin + span);
    resolved.push({ ...cur, beginSec: begin, endSec: end });
  }
  return resolved;
}

export function resolveDefaultSong(
  songs: Song[],
  currentSongId: string | null,
): Song | undefined {
  return (
    (currentSongId ? songs.find((s) => s.id === currentSongId) : undefined) ??
    songs.find((s) => s.lrcRaw.trim().length > 0) ??
    songs[0]
  );
}

export function createLocalAlignSong(file: File, lrcText: string): Song {
  const newId = `align-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const blobUrl = URL.createObjectURL(file);
  const cleanTitle = file.name.replace(/\.[^.]+$/, '') || '本地音频';
  return {
    id: newId,
    title: cleanTitle,
    artist: '本地对轴素材',
    album: '多轨对轴工作台',
    year: new Date().getFullYear(),
    language: '待补充',
    moods: [],
    durationSec: 0,
    coverGradient: 'from-rose-500/80 via-fuchsia-500/70 to-indigo-500/80',
    aura: {
      accent: '#f43f5e',
      c1: '#f43f5e',
      c2: '#a855f7',
      c3: '#3b82f6',
    },
    audioUrl: blobUrl,
    lrcRaw: lrcText,
    lyricsStatus: 'unreviewed',
    playCount: 0,
    isLocalBlob: true,
  };
}

export function buildBlocksForSong(song: Song | undefined): TimelineBlock[] {
  return buildTimelineBlocks(
    parseSourceLines(song?.lrcRaw ?? '', song?.title),
    new Set(),
    song?.durationSec ?? 0,
  );
}

export function computeTimelineDuration(
  blocks: TimelineBlock[],
  effectiveDurationSec: number,
): number {
  const lastBlockEnd = blocks.reduce(
    (maxEnd, block) => Math.max(maxEnd, safeFinite(block.endSec, 0)),
    0,
  );
  return Math.max(effectiveDurationSec, lastBlockEnd, 15);
}

export interface PreparedImportBatch {
  songsToLoad: Song[];
  importedAudioFiles: Array<{ songId: string; file: File }>;
  targetSongId: string | null;
  targetLyricsText: string | null;
  resetDurationToZero: boolean;
  toastType: 'success' | 'warning';
  toastMessage: string;
}

export async function prepareImportedAlignBatch(
  fileList: File[],
): Promise<PreparedImportBatch | null> {
  if (fileList.length === 0) return null;

  const audioFiles = fileList.filter(isAudioFile);
  const lyricFiles = fileList.filter(isLyricFile);
  if (audioFiles.length === 0 && lyricFiles.length === 0) {
    return {
      songsToLoad: [],
      importedAudioFiles: [],
      targetSongId: null,
      targetLyricsText: null,
      resetDurationToZero: false,
      toastType: 'warning',
      toastMessage: '请导入 .mp3/.wav 等音频文件或 .lrc/.txt 歌词文件',
    };
  }

  const lyricByStem = new Map<string, string>();
  for (const lf of lyricFiles) {
    lyricByStem.set(getFileStem(lf.name), await lf.text());
  }

  const songsToLoad: Song[] = [];
  const importedAudioFiles: Array<{ songId: string; file: File }> = [];
  let targetSongId: string | null = null;
  let targetLyricsText: string | null = null;
  let resetDurationToZero = false;
  let pairedCount = 0;

  if (audioFiles.length > 0) {
    for (let i = 0; i < audioFiles.length; i += 1) {
      const af = audioFiles[i];
      let matchedText = lyricByStem.get(getFileStem(af.name));
      if (matchedText === undefined && audioFiles.length === 1 && lyricFiles.length === 1) {
        matchedText = Array.from(lyricByStem.values())[0];
      }
      const lrcText = matchedText ?? '';
      if (matchedText !== undefined) pairedCount += 1;
      const localSong = createLocalAlignSong(af, lrcText);
      songsToLoad.push(localSong);
      importedAudioFiles.push({ songId: localSong.id, file: af });
      if (i === 0) {
        targetSongId = localSong.id;
        targetLyricsText = lrcText;
        resetDurationToZero = true;
      }
    }
  } else if (lyricFiles.length > 0) {
    targetLyricsText = Array.from(lyricByStem.values())[0] ?? '';
  }

  const toastMessage =
    pairedCount > 0
      ? `已自动配对 ${pairedCount} 组同名音频与歌词素材并载入多轨时间轴`
      : audioFiles.length > 0
        ? `已导入 ${audioFiles.length} 个本地音频素材`
        : `已载入本地歌词 ${lyricFiles[0].name} 至轨道`;

  return {
    songsToLoad,
    importedAudioFiles,
    targetSongId,
    targetLyricsText,
    resetDurationToZero,
    toastType: 'success',
    toastMessage,
  };
}

const INLINE_LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/g;
const LRC_TIMESTAMP_TEST_REGEX = /\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/;
const EXTENDED_META_TAG_REGEX =
  /^\[(ti|ar|al|by|offset|re|ve|length|id):.*\]$/i;

export function countLrcTimestampLines(raw: string): number {
  let count = 0;
  for (const rawLine of raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed || EXTENDED_META_TAG_REGEX.test(trimmed)) continue;
    if (LRC_TIMESTAMP_TEST_REGEX.test(trimmed)) {
      const textOnly = trimmed.replace(INLINE_LRC_TIMESTAMP_REGEX, '').trim();
      if (textOnly) count += 1;
    }
  }
  return count;
}

export function hasLrcTimestamps(raw: string): boolean {
  return countLrcTimestampLines(raw) > 0;
}

export function stripLrcTimestamps(raw: string): string {
  const result: string[] = [];
  for (const rawLine of raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (EXTENDED_META_TAG_REGEX.test(trimmed)) continue;
    const cleaned = trimmed.replace(INLINE_LRC_TIMESTAMP_REGEX, '').trim();
    if (!cleaned) continue;
    result.push(cleaned);
  }
  return result.join('\n');
}

/**
 * Builds lyrics text for AI alignment strictly from active (non-excluded)
 * timeline blocks with zero hidden line deletion or text mutation (WYSIWYG).
 */
export function buildAlignLyricsFromBlocks(
  blocks: TimelineBlock[],
  inputMode: AlignInputMode,
): string {
  const activeBlocks = blocks.filter((b) => !b.excluded);
  if (activeBlocks.length === 0) return '';
  if (inputMode === 'lrc') {
    return activeBlocks
      .map(
        (b) =>
          `[${formatLrcTime(Math.max(0, safeFinite(b.beginSec, 0)))}]${b.text.trim()}`,
      )
      .join('\n');
  }
  return activeBlocks
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Sanitizes manually edited or raw lyrics before submitting to the AI alignment
 * backend: applies short 1-2 char colon prefix stripping on lyric lines while
 * preserving LRC timestamps in 'lrc' mode or stripping them in 'txt' mode.
 */
export function sanitizeLyricsForAlign(
  raw: string,
  inputMode: AlignInputMode,
): string {
  const result: string[] = [];
  for (const rawLine of raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (EXTENDED_META_TAG_REGEX.test(trimmed)) {
      if (inputMode === 'lrc') result.push(trimmed);
      continue;
    }

    if (inputMode === 'lrc') {
      const lrcMatch = LRC_LINE_REGEX.exec(trimmed);
      if (lrcMatch) {
        const prefixTag = trimmed.slice(0, trimmed.indexOf(']') + 1);
        const body = lrcMatch[4].trim();
        if (!body) continue;
        const cleanedBody = CREDIT_KEYWORDS_REGEX.test(body)
          ? body
          : stripShortColonPrefix(body);
        result.push(`${prefixTag}${cleanedBody}`);
      } else {
        const cleaned = CREDIT_KEYWORDS_REGEX.test(trimmed)
          ? trimmed
          : stripShortColonPrefix(trimmed);
        if (cleaned) result.push(cleaned);
      }
    } else {
      const noTs = trimmed.replace(INLINE_LRC_TIMESTAMP_REGEX, '').trim();
      if (!noTs) continue;
      const cleaned = CREDIT_KEYWORDS_REGEX.test(noTs)
        ? noTs
        : stripShortColonPrefix(noTs);
      if (cleaned) result.push(cleaned);
    }
  }
  return result.join('\n');
}

export function inferAlignLanguageFromSong(song: Song | null): AlignLanguage {
  const lang = (song?.language ?? '').trim().toLowerCase();
  if (lang.includes('日') || lang === 'ja' || lang === 'jp') return 'ja';
  if (lang.includes('粤') || lang === 'yue' || lang.includes('cantonese')) return 'yue';
  if (lang.includes('英') || lang === 'en' || lang.includes('混') || lang.includes('zh+en')) {
    return 'zh+en';
  }
  return 'zh';
}

export function buildTimelineBlocksFromAlignResult(
  lines: AlignResultLine[],
  durationSec = 0,
): TimelineBlock[] {
  if (lines.length === 0) return [];
  const safeDur = Math.max(0, safeFinite(durationSec, 0));
  const sorted = [...lines].sort(
    (a, b) => safeFinite(a.beginSec, 0) - safeFinite(b.beginSec, 0) || a.index - b.index,
  );

  const blocks: TimelineBlock[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const line = sorted[i];
    const prevEnd = i > 0 ? blocks[i - 1].endSec : 0;
    const rawBegin = Math.max(0, safeFinite(line.beginSec, prevEnd));
    const beginSec = roundTwo(Math.max(prevEnd, rawBegin));
    const rawEnd = safeFinite(line.endSec, beginSec + MIN_BLOCK_DURATION);
    let endSec = roundTwo(Math.max(beginSec + 0.05, rawEnd));

    if (i < sorted.length - 1) {
      const nextBegin = safeFinite(sorted[i + 1].beginSec, endSec);
      if (nextBegin > beginSec + 0.05 && endSec > nextBegin) {
        endSec = roundTwo(nextBegin);
      }
    } else if (safeDur > beginSec + 0.05 && endSec > safeDur) {
      endSec = roundTwo(safeDur);
    }

    blocks.push({
      id: `ai-line-${line.index}-${line.text.slice(0, 12)}`,
      lineNumber: line.index + 1,
      text: line.text,
      beginSec,
      endSec,
      isCreditCandidate: false,
      issues: Array.isArray(line.issues) ? [...line.issues] : [],
    });
  }

  return blocks;
}

export interface AlignIssueDescriptor {
  code: string;
  label: string;
  severity: 'error' | 'warning';
  detail: string;
}

export function describeAlignIssue(issue: string): AlignIssueDescriptor {
  switch (issue) {
    case 'zero_start':
      return {
        code: issue,
        label: '0秒行',
        severity: 'error',
        detail: '入句时间 <= 0.25s，疑似未对齐到实际开唱位置',
      };
    case 'intro_squeeze':
      return {
        code: issue,
        label: '前奏挤句',
        severity: 'warning',
        detail: '开局多句挤压在前奏段，建议设置前奏偏移 offsetSec 后重试',
      };
    case 'teleport':
      return {
        code: issue,
        label: '瞬移句',
        severity: 'error',
        detail: '单句时长 <= 0.40s，疑似漏唱、跳过或词曲存在偏差',
      };
    case 'long_stretch':
      return {
        code: issue,
        label: '超长拉伸',
        severity: 'warning',
        detail: '单句时长 >= 20s，疑似尾音拖长至间奏',
      };
    case 'overlap':
      return {
        code: issue,
        label: '时间重叠',
        severity: 'error',
        detail: '结束时间晚于下一句入句时间',
      };
    default:
      return {
        code: issue,
        label: issue,
        severity: 'warning',
        detail: `检测到异常标记：${issue}`,
      };
  }
}

export function getBlockIssueSeverity(
  issues?: string[],
): 'none' | 'warning' | 'error' {
  if (!issues || issues.length === 0) return 'none';
  for (const issue of issues) {
    if (describeAlignIssue(issue).severity === 'error') {
      return 'error';
    }
  }
  return 'warning';
}

function normalizeLyricForComparison(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

/**
 * Matches each "after" timeline block to its corresponding "before" block
 * (preserving occurrence order for repeated choruses) and returns
 * `after.beginSec - before.beginSec` rounded to 2 decimal places.
 */
export function computeBeforeAfterDeltaMap(
  beforeBlocks: TimelineBlock[],
  afterBlocks: TimelineBlock[],
): Map<string, number> {
  const deltaMap = new Map<string, number>();
  if (beforeBlocks.length === 0 || afterBlocks.length === 0) return deltaMap;

  const queuesByNorm = new Map<string, number[]>();
  beforeBlocks.forEach((block, idx) => {
    const key = normalizeLyricForComparison(block.text);
    if (!key) return;
    const list = queuesByNorm.get(key);
    if (list) {
      list.push(idx);
    } else {
      queuesByNorm.set(key, [idx]);
    }
  });

  const usedBeforeIndices = new Set<number>();
  const unmatchedAfterIndices: number[] = [];

  afterBlocks.forEach((afterBlock, afterIdx) => {
    const key = normalizeLyricForComparison(afterBlock.text);
    const queue = key ? queuesByNorm.get(key) : undefined;
    if (queue && queue.length > 0) {
      const matchedIdx = queue.shift()!;
      usedBeforeIndices.add(matchedIdx);
      const delta = roundTwo(
        safeFinite(afterBlock.beginSec, 0) -
          safeFinite(beforeBlocks[matchedIdx].beginSec, 0),
      );
      deltaMap.set(afterBlock.id, delta);
    } else {
      unmatchedAfterIndices.push(afterIdx);
    }
  });

  // Fallback for 1-to-1 line correspondence when text was slightly normalized/edited
  if (beforeBlocks.length === afterBlocks.length && unmatchedAfterIndices.length > 0) {
    for (const idx of unmatchedAfterIndices) {
      if (!usedBeforeIndices.has(idx)) {
        usedBeforeIndices.add(idx);
        const delta = roundTwo(
          safeFinite(afterBlocks[idx].beginSec, 0) -
            safeFinite(beforeBlocks[idx].beginSec, 0),
        );
        deltaMap.set(afterBlocks[idx].id, delta);
      }
    }
  }

  return deltaMap;
}

export function formatShiftDeltaSec(deltaSec: number): string {
  const rounded = roundTwo(safeFinite(deltaSec, 0));
  if (rounded > 0) return `+${rounded.toFixed(2)}s`;
  if (rounded < 0) return `${rounded.toFixed(2)}s`;
  return '0.00s';
}
