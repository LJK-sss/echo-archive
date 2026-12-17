import { formatDisplayTime } from '../../../utils/lrc';
import { RMS_STEP_SEC } from '../alignEngine';

export const RULER_HEIGHT = 36;
export const WAVE_HEIGHT = 92;
export const LYRIC_HEIGHT = 76;
export const TOTAL_TRACK_HEIGHT = RULER_HEIGHT + WAVE_HEIGHT + LYRIC_HEIGHT * 2;

export interface DrawRulerTrackParams {
  canvas: HTMLCanvasElement;
  width: number;
  height?: number;
  dpr: number;
  scrollLeft: number;
  pxPerSec: number;
  isDark: boolean;
}

export interface DrawWaveformTrackParams {
  canvas: HTMLCanvasElement;
  width: number;
  height?: number;
  dpr: number;
  scrollLeft: number;
  pxPerSec: number;
  playheadTimeSec: number;
  rmsFrames: Float32Array;
  vocalRmsFrames: Float32Array | null;
  showVocalOverlay: boolean;
  accentColor: string;
  isDark: boolean;
}

export interface DrawVisibleTracksParams {
  rulerCanvas: HTMLCanvasElement | null;
  waveCanvas: HTMLCanvasElement | null;
  width: number;
  dpr: number;
  scrollLeft: number;
  pxPerSec: number;
  playheadTimeSec: number;
  rmsFrames: Float32Array;
  vocalRmsFrames: Float32Array | null;
  showVocalOverlay: boolean;
  accentColor: string;
  isDark: boolean;
}

function syncCanvasSize(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
): void {
  const targetW = Math.floor(width * dpr);
  const targetH = Math.floor(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
}

export function drawRulerTrack({
  canvas,
  width,
  height = RULER_HEIGHT,
  dpr,
  scrollLeft,
  pxPerSec,
  isDark,
}: DrawRulerTrackParams): void {
  syncCanvasSize(canvas, width, height, dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const startSec = Math.max(0, scrollLeft / pxPerSec);
  const endSec = (scrollLeft + width) / pxPerSec;

  const majorStep = pxPerSec >= 130 ? 1 : pxPerSec >= 75 ? 2 : 5;
  const subStep = majorStep === 1 ? 0.1 : majorStep === 2 ? 0.5 : 1;
  const firstSub = Math.floor(startSec / subStep) * subStep;

  ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'top';

  for (
    let t = firstSub;
    t <= endSec + subStep;
    t = Number((t + subStep).toFixed(2))
  ) {
    if (t < 0) continue;
    const x = t * pxPerSec - scrollLeft;
    if (x < -30 || x > width + 30) continue;

    const isMajor =
      Math.abs(t % majorStep) < 0.001 ||
      Math.abs((t % majorStep) - majorStep) < 0.001;
    const isHalf = !isMajor && Math.abs((t * 2) % 1) < 0.01;

    ctx.strokeStyle = isMajor
      ? isDark
        ? 'rgba(241, 245, 249, 0.45)'
        : 'rgba(15, 23, 42, 0.4)'
      : isHalf
        ? isDark
          ? 'rgba(241, 245, 249, 0.24)'
          : 'rgba(15, 23, 42, 0.22)'
        : isDark
          ? 'rgba(241, 245, 249, 0.12)'
          : 'rgba(15, 23, 42, 0.12)';

    const tickTop = isMajor ? 16 : isHalf ? 23 : 28;
    const crispX = dpr > 1 ? Math.round(x * dpr) / dpr : Math.round(x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(crispX, tickTop);
    ctx.lineTo(crispX, height);
    ctx.lineWidth = 1;
    ctx.stroke();

    if (isMajor) {
      ctx.fillStyle = isDark
        ? 'rgba(226, 232, 240, 0.78)'
        : 'rgba(30, 41, 59, 0.78)';
      ctx.fillText(formatDisplayTime(t), x + 3, 4);
    }
  }
  ctx.restore();
}

export function drawWaveformTrack({
  canvas,
  width,
  height = WAVE_HEIGHT,
  dpr,
  scrollLeft,
  pxPerSec,
  playheadTimeSec,
  rmsFrames,
  vocalRmsFrames,
  showVocalOverlay,
  accentColor,
  isDark,
}: DrawWaveformTrackParams): void {
  syncCanvasSize(canvas, width, height, dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const centerY = height * 0.52;
  const maxAmp = height * 0.44;
  const playheadLocalX = playheadTimeSec * pxPerSec - scrollLeft;

  // Subtle centerline
  ctx.strokeStyle = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(15, 23, 42, 0.08)';
  ctx.beginPath();
  ctx.moveTo(0, Math.round(centerY) + 0.5);
  ctx.lineTo(width, Math.round(centerY) + 0.5);
  ctx.lineWidth = 1;
  ctx.stroke();

  const frames = rmsFrames;
  const vocalFrames = showVocalOverlay ? vocalRmsFrames ?? null : null;
  const hasVocalOverlay = Boolean(vocalFrames && vocalFrames.length > 0);
  const totalFrames = frames.length;
  const stepPx = 2;
  const playedPts: Array<{ x: number; y: number }> = [];
  const unplayedPts: Array<{ x: number; y: number }> = [];

  const sampleFromFrames = (source: Float32Array, worldX: number): number => {
    const len = source.length;
    if (len === 0) return 0;
    const t0 = Math.max(0, worldX / pxPerSec);
    const t1 = Math.max(t0, (worldX + stepPx) / pxPerSec);
    const idx0 = Math.floor(t0 / RMS_STEP_SEC);
    const idx1 = Math.floor(t1 / RMS_STEP_SEC);
    if (idx0 >= len) return 0;
    let peak = 0;
    const endIdx = Math.min(len - 1, Math.max(idx0, idx1));
    for (let i = Math.max(0, idx0); i <= endIdx; i += 1) {
      if (source[i] > peak) peak = source[i];
    }
    return peak;
  };

  const sampleWorldAmp = (worldX: number): number => {
    if (totalFrames === 0) return 0.04;
    return sampleFromFrames(frames, worldX);
  };

  // Draw mirrored bars in 2px world-anchored columns to prevent subpixel shimmer during scroll
  const firstWorldX = Math.floor(scrollLeft / stepPx) * stepPx;
  const maxWorldX = scrollLeft + width;
  for (let worldX = firstWorldX; worldX < maxWorldX; worldX += stepPx) {
    const x = worldX - scrollLeft;
    const ampRatio = sampleWorldAmp(worldX);
    if (ampRatio <= 0) continue;
    const h = Math.max(2, ampRatio * maxAmp);
    const isPlayed = x <= playheadLocalX;
    const topY = centerY - h;

    if (isPlayed) {
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = hasVocalOverlay ? 0.36 : 0.78;
      playedPts.push({ x, y: topY });
    } else {
      ctx.fillStyle = isDark
        ? hasVocalOverlay
          ? 'rgba(241, 245, 249, 0.14)'
          : 'rgba(241, 245, 249, 0.24)'
        : hasVocalOverlay
          ? 'rgba(100, 116, 139, 0.16)'
          : 'rgba(100, 116, 139, 0.28)';
      ctx.globalAlpha = 1;
      if (playedPts.length > 0 && unplayedPts.length === 0) {
        unplayedPts.push(playedPts[playedPts.length - 1]);
      }
      unplayedPts.push({ x, y: topY });
    }

    ctx.fillRect(x, topY, 1.5, h * 2);
  }

  // Top envelope curve for unplayed segment
  if (unplayedPts.length > 1) {
    ctx.globalAlpha = hasVocalOverlay ? 0.55 : 1;
    ctx.strokeStyle = isDark
      ? 'rgba(241, 245, 249, 0.42)'
      : 'rgba(71, 85, 105, 0.45)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(unplayedPts[0].x, unplayedPts[0].y);
    for (let i = 1; i < unplayedPts.length; i += 1) {
      ctx.lineTo(unplayedPts[i].x, unplayedPts[i].y);
    }
    ctx.stroke();
  }

  // Top envelope curve for played segment
  if (playedPts.length > 1) {
    ctx.globalAlpha = hasVocalOverlay ? 0.55 : 0.95;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(playedPts[0].x, playedPts[0].y);
    for (let i = 1; i < playedPts.length; i += 1) {
      ctx.lineTo(playedPts[i].x, playedPts[i].y);
    }
    ctx.stroke();
  }

  // Overlay pure vocal RMS envelope in high-contrast emerald/cyan when available
  if (vocalFrames && vocalFrames.length > 0) {
    const vocalPlayedPts: Array<{ x: number; y: number }> = [];
    const vocalUnplayedPts: Array<{ x: number; y: number }> = [];

    for (let worldX = firstWorldX; worldX < maxWorldX; worldX += stepPx) {
      const x = worldX - scrollLeft;
      const vAmp = sampleFromFrames(vocalFrames, worldX);
      if (vAmp <= 0.045) continue;
      const vh = Math.max(1.5, vAmp * maxAmp);
      const isPlayed = x <= playheadLocalX;
      const topY = centerY - vh;

      if (isPlayed) {
        ctx.fillStyle = isDark
          ? 'rgba(45, 212, 191, 0.72)'
          : 'rgba(13, 148, 136, 0.72)';
        ctx.globalAlpha = 1;
        vocalPlayedPts.push({ x, y: topY });
      } else {
        ctx.fillStyle = isDark
          ? 'rgba(52, 211, 153, 0.45)'
          : 'rgba(16, 185, 129, 0.45)';
        ctx.globalAlpha = 1;
        if (vocalPlayedPts.length > 0 && vocalUnplayedPts.length === 0) {
          vocalUnplayedPts.push(vocalPlayedPts[vocalPlayedPts.length - 1]);
        }
        vocalUnplayedPts.push({ x, y: topY });
      }

      ctx.fillRect(x, topY, 1.5, vh * 2);
    }

    if (vocalUnplayedPts.length > 1) {
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = isDark ? '#34d399' : '#059669';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(vocalUnplayedPts[0].x, vocalUnplayedPts[0].y);
      for (let i = 1; i < vocalUnplayedPts.length; i += 1) {
        ctx.lineTo(vocalUnplayedPts[i].x, vocalUnplayedPts[i].y);
      }
      ctx.stroke();
    }

    if (vocalPlayedPts.length > 1) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = isDark ? '#2dd4bf' : '#0d9488';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(vocalPlayedPts[0].x, vocalPlayedPts[0].y);
      for (let i = 1; i < vocalPlayedPts.length; i += 1) {
        ctx.lineTo(vocalPlayedPts[i].x, vocalPlayedPts[i].y);
      }
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function drawVisibleTrackCanvases({
  rulerCanvas,
  waveCanvas,
  width,
  dpr,
  scrollLeft,
  pxPerSec,
  playheadTimeSec,
  rmsFrames,
  vocalRmsFrames,
  showVocalOverlay,
  accentColor,
  isDark,
}: DrawVisibleTracksParams): void {
  if (rulerCanvas) {
    drawRulerTrack({
      canvas: rulerCanvas,
      width,
      dpr,
      scrollLeft,
      pxPerSec,
      isDark,
    });
  }

  if (waveCanvas) {
    drawWaveformTrack({
      canvas: waveCanvas,
      width,
      dpr,
      scrollLeft,
      pxPerSec,
      playheadTimeSec,
      rmsFrames,
      vocalRmsFrames,
      showVocalOverlay,
      accentColor,
      isDark,
    });
  }
}
