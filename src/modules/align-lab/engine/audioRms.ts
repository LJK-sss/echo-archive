export const RMS_STEP_SEC = 0.025;
export const SNAP_THRESHOLD_SEC = 0.05;

function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function safeClamp(value: number, min: number, max: number): number {
  const num = safeFinite(value, min);
  if (max < min) return min;
  return Math.min(max, Math.max(min, num));
}

function roundTwo(value: number): number {
  return Number(safeFinite(value, 0).toFixed(2));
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
