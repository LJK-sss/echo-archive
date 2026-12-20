import type { Song } from '../../../types/music';
import { formatLrcTime } from '../../../utils/lrc';
import type {
  AlignInputMode,
  AlignLanguage,
  AlignResultLine,
  TimelineBlock,
} from '../types';

const MIN_BLOCK_DURATION = 0.25;
const LRC_LINE_REGEX = /^\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\](.*)$/;
const COLON_PREFIX_REGEX = /^([^:：]+)[:：]/;
const CREDIT_KEYWORDS_REGEX =
  /^(?:作词|作曲|编曲|词曲|混音(?:师|室)?|母带(?:后期处理)?(?:工程师|录音室)?|制作人|监制|出品|发行|版权|演唱|原唱|翻唱|主唱|录音(?:师|室)?|剪辑录音室|演奏|和声|吉他|贝斯|鼓手?|键盘|弦乐|词|曲|OP|SP)\s*[:：\-—/／]|^(?:©|℗|All\s+Rights\s+Reserved|Lyricist|Composer|Arranger|Arrangement|Producer|Written\s+by|Composed\s+by|Arranged\s+by|Produced\s+by|Mixed\s+by|Mastered\s+by|Lyrics?\s+by|Backing\s+Vocals?|Vocals?|Mixing|Mastering|Programmed|Recording|Recorded|Studio|Engineer|Guitar|Bass|Drums|Piano|Keyboard|Strings|Credits?)\b/i;

const INLINE_LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/g;
const LRC_TIMESTAMP_TEST_REGEX = /\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/;
const EXTENDED_META_TAG_REGEX = /^\[(ti|ar|al|by|offset|re|ve|length|id):.*\]$/i;

function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function roundTwo(value: number): number {
  return Number(safeFinite(value, 0).toFixed(2));
}

function stripShortColonPrefix(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const match = COLON_PREFIX_REGEX.exec(trimmed);
  if (!match) return trimmed;
  const rest = trimmed.slice(match[0].length).trim();
  return rest.length > 0 ? rest : trimmed;
}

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
export function sanitizeLyricsForAlign(raw: string, inputMode: AlignInputMode): string {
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
  if (
    lang.includes('英') ||
    lang === 'en' ||
    lang.includes('混') ||
    lang.includes('zh+en')
  ) {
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

export function getBlockIssueSeverity(issues?: string[]): 'none' | 'warning' | 'error' {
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
