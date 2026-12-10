import type { LrcLine } from '../types/music';

const LRC_LINE_REGEX = /^\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\](.*)$/;

/**
 * 将秒数格式化为标准 LRC 时间标签 mm:ss.xx
 */
export function formatLrcTime(totalSec: number): string {
  const clamped = Math.max(0, Number.isFinite(totalSec) ? totalSec : 0);
  const minutes = Math.floor(clamped / 60);
  const seconds = Math.floor(clamped % 60);
  const centiseconds = Math.round((clamped - Math.floor(clamped)) * 100);
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const cs = String(centiseconds === 100 ? 99 : centiseconds).padStart(2, '0');
  return `${mm}:${ss}.${cs}`;
}

/**
 * 界面展示用短时长格式化 mm:ss；未知时长（<=0 或非法值）兜底返回 --:--
 */
export function formatDisplayTime(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    return '--:--';
  }
  const minutes = Math.floor(totalSec / 60);
  const seconds = Math.floor(totalSec % 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * 解析 LRC 原始文本，自动过滤非法行并按时间升序排列
 */
export function parseLrc(raw: string): LrcLine[] {
  if (!raw.trim()) return [];
  const lines: LrcLine[] = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const match = LRC_LINE_REGEX.exec(trimmed);
    if (!match) continue;

    const min = Number(match[1]);
    const sec = Number(match[2]);
    if (sec >= 60) continue;

    const fracRaw = match[3] ?? '0';
    const fracSec = Number(fracRaw.padEnd(3, '0').slice(0, 3)) / 1000;
    const timeSec = Number((min * 60 + sec + fracSec).toFixed(2));
    const text = match[4].trim();

    lines.push({
      timeSec,
      text: text || '♪',
    });
  }

  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * 将结构化 LRC 行重新序列化为标准文本
 */
export function serializeLrc(lines: LrcLine[]): string {
  return lines
    .map((line) => `[${formatLrcTime(line.timeSec)}]${line.text}`)
    .join('\n');
}

/**
 * 对 LRC 原始文本执行整体时间轴偏移（如 +0.5s / -0.5s），负值自动钳制为 00:00.00
 */
export function shiftLrcOffset(raw: string, deltaSec: number): string {
  const parsed = parseLrc(raw);
  if (parsed.length === 0) return raw;

  const shifted = parsed.map((line) => ({
    ...line,
    timeSec: Math.max(0, Number((line.timeSec + deltaSec).toFixed(2))),
  }));

  return serializeLrc(shifted);
}

/**
 * 对单行歌词时间戳执行微调（如 -0.1s / +0.1s），负值自动钳制为 0 并重新按时间排序
 */
export function shiftSingleLrcLine(
  lines: LrcLine[],
  index: number,
  deltaSec: number,
): LrcLine[] {
  if (index < 0 || index >= lines.length) return lines;
  return lines
    .map((line, i) =>
      i === index
        ? {
            ...line,
            timeSec: Math.max(0, Number((line.timeSec + deltaSec).toFixed(2))),
          }
        : line,
    )
    .sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * 根据当前播放时间查找高亮歌词索引；若尚未到达第一句返回 -1
 */
export function findActiveLrcIndex(lines: LrcLine[], currentTimeSec: number): number {
  if (lines.length === 0) return -1;
  let activeIndex = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeSec <= currentTimeSec + 0.05) {
      activeIndex = i;
    } else {
      break;
    }
  }
  return activeIndex;
}

/**
 * 校验用户编辑后的 LRC 文本格式是否合法（至少含一条合法时间戳）
 */
export function validateLrcRaw(raw: string): { valid: boolean; error?: string } {
  const trimmedLines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (trimmedLines.length === 0) {
    return { valid: false, error: '歌词内容不能为空。' };
  }

  const invalidLineIndex = trimmedLines.findIndex((line) => !LRC_LINE_REGEX.test(line));
  if (invalidLineIndex !== -1) {
    return {
      valid: false,
      error: `第 ${invalidLineIndex + 1} 行缺少合法的 [mm:ss.xx] 时间戳格式。`,
    };
  }

  const parsed = parseLrc(raw);
  if (parsed.length === 0) {
    return { valid: false, error: '请确保秒数在 00–59 之间。' };
  }

  return { valid: true };
}
