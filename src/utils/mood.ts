import { moods } from '../modules/library/metadata';
import type { FrozenPrediction } from '../services/evaluation';

export interface MoodResult {
  baseScores?: Record<string, number>;
  baseline?: string[];
  hybrid?: string[];
  bpm?: number;
  analysisVersion?: number;
  tags: string[];
  evidence: string[];
  source: 'local' | 'hybrid' | 'fallback';
  /** 建议生成时冻结的基础/个性化预测（含时间与模型版本） */
  frozen?: FrozenPrediction;
}

const keywords: Record<string, RegExp> = {
  浪漫: /相爱|相遇|缘分|心动|恋爱|情人|爱你|牵手|愛して|恋する|\b(love|romance|kiss)\b/gi,
  伤感: /无奈|遗憾|泪水|眼泪|悲伤|心碎|离别|失去|寂寞|悲し|涙|\b(tears|heartbreak|lonely|goodbye)\b/gi,
  平静: /宁静|平静|静谧|安静|静かな|穏やか|\b(calm|peaceful|quiet)\b/gi,
  紧张: /紧张|不安|危难|恐惧|焦虑|恐れ|\b(tension|panic|fear)\b/gi,
  治愈: /治愈|温暖|温柔|阳光|微笑|稻香|拥抱|故乡|優し|笑顔|光る|\b(sunshine|heal|warm|smile|gentle)\b/gi,
  深夜: /深夜|夜晚|孤独|寂寞|失眠|星空|月光|夜空|夜明|闇|\b(midnight|night|lonely|darkness|moon)\b/gi,
  专注: /专注|学习|自习|冥想|静か|\b(study|focus|ambient|lofi|instrumental)\b/gi,
  轻快: /轻快|奔跑|开心|快乐|跳舞|夏天|青春|晴天|踊|楽しい|\b(dance|happy|fun|summer|disco)\b/gi,
  燃系: /热血|呐喊|燃烧|冲破|战斗|不放弃|走れ|叫び|戦い|\b(fight|fire|rock|metal|power|burn)\b/gi,
  怀旧: /怀旧|回忆|从前|童年|过去|曾经|当年|那年|昨天|记得|思い出|あの日|忘れ|\b(yesterday|remember|memories|nostalgia)\b/gi,
  雨天: /下雨|雨天|雨滴|雨声|雨中|大雨|雨季|雨が|\brain(y|ing|fall)?\b/gi,
};

// 以 20 ms 为一帧，用能量增量的自相关估计节拍，过零率近似反映音色亮度。
export function describeAudio(samples: Float32Array, rate: number) {
  const frame = Math.round(rate / 50);
  const onset: number[] = [];
  let total = 0,
    crossings = 0,
    last = 0;
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let power = 0;
    for (let j = i; j < i + frame; j++) {
      power += samples[j] ** 2;
      if (j && samples[j] * samples[j - 1] < 0) crossings++;
    }
    total += power;
    const rms = Math.sqrt(power / frame);
    onset.push(Math.max(0, rms - last));
    last = rms;
  }
  if (onset.length < 150 || !total) return;
  const energy = Math.sqrt(total / (onset.length * frame));
  if (energy < 0.003) return;
  const mean = onset.reduce((a, b) => a + b, 0) / onset.length;
  const variance = onset.reduce((sum, n) => sum + (n - mean) ** 2, 0);
  let strength = 0,
    bpm = 0;
  for (let lag = 17; lag <= 45; lag++) {
    let correlation = 0;
    for (let i = lag; i < onset.length; i++)
      correlation += (onset[i] - mean) * (onset[i - lag] - mean);
    if (correlation > strength * variance) {
      strength = correlation / variance;
      bpm = Math.round(3000 / lag);
    }
  }
  return {
    energy,
    bright: crossings / samples.length > 0.13,
    bpm: strength > 0.12 ? bpm : 0,
  };
}

export function rankMoods(
  text: string,
  audio?: ReturnType<typeof describeAudio>,
  model: string[] = [],
  bias: Record<string, number> = {},
) {
  const scores = new Map<string, number>();
  const evidence: string[] = [];
  function add(tag: string, weight: number) {
    scores.set(tag, (scores.get(tag) ?? 0) + weight);
  }
  if (audio) {
    const { energy, bright, bpm } = audio;
    const loud = energy > 0.15;
    evidence.push(
      [
        bpm ? '约 ' + bpm + ' BPM' : '',
        loud ? '能量较高' : energy < 0.08 ? '能量较低' : '能量适中',
        bright ? '音色偏亮' : '音色偏暗',
      ]
        .filter(Boolean)
        .join(' · '),
    );
    if (bpm >= 115) add('轻快', bright ? 3 : 2);
    // 快节拍可能是倍速估计，燃系还需歌词、曲风或模型佐证。
    if (loud && bpm >= 120) add('燃系', 1);
    if (bpm && bpm <= 95 && !loud) add('治愈', 2);
    if (!bright && energy < 0.08) add('深夜', 2);
    if (!bright && !loud && bpm >= 85 && bpm <= 110) add('专注', 2);
  }
  for (const [tag, pattern] of Object.entries(keywords)) {
    const hits = new Set(text.toLowerCase().match(pattern));
    if (tag === '紧张' && hits.size === 1 && hits.has('危难')) continue;
    if (hits.size) {
      add(tag, Math.min(4, 1 + hits.size));
      evidence.push('关键词「' + [...hits][0] + '」');
    }
  }
  for (const [index, tag] of [...new Set(model)].entries())
    if (moods.includes(tag)) add(tag, 4 - index);
  for (const [tag, delta] of Object.entries(bias)) add(tag, delta);
  return { tags: topTags(scores), evidence, scores: Object.fromEntries(scores) };
}
export function topTags(scores: Map<string, number>) {
  return [...scores]
    .filter(([, score]) => score >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([tag]) => tag);
}
