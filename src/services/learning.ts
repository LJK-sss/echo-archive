import { archiveStorage } from './archiveStorage';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Song } from '../types/music';
import { topTags } from '../utils/mood';
import { moods } from '../modules/library/metadata';
import type { AskStats } from './feedbackBudget';
import { RULES_VERSION, type FrozenPrediction } from './evaluation';

export type Example = {
  id: string;
  features: string[];
  positive: string[];
  negative: string[];
  weight: number;
  baseline: string[];
  hybrid?: string[];
  prediction: string[];
  actual: string[];
  batch?: string;
  source?: 'listen' | 'edit' | 'accept' | 'batch';
  prior?: string[];
  /** 反馈之前冻结的基础/个性化预测、时间与模型版本 */
  frozen?: FrozenPrediction;
  blind?: boolean;
  elapsedMs?: number;
  batchAdopted?: boolean;
  at?: number;
};
type Model = Record<string, Record<string, number>>;
type Learning = {
  reminders?: boolean;
  reminderMode?: 'each' | 'sample';
  snoozed?: Record<string, number>;
  plays?: Record<string, number>;
  askStats?: AskStats;
  /** 听后卡片展示时冻结、尚未反馈的预测快照（按歌曲 id） */
  pending?: Record<string, FrozenPrediction>;
  enabled: boolean;
  examples: Example[];
};
export const useLearning = create<Learning>()(
  persist<Learning>(() => ({ enabled: true, examples: [] }), {
    name: 'echo-personal-moods-v1',
    storage: archiveStorage<Learning>(),
  }),
);
export function features(song: Song, base: string[]) {
  return [
    'artist:' + song.artist,
    'language:' + song.language,
    'vocal:' + (song.vocal ?? '未知'),
    ...(song.genres ?? []).map((g) => 'genre:' + g),
    ...base.map((t) => 'cue:' + t),
    ...(song.bpm ? ['tempo:' + Math.round(song.bpm / 25)] : []),
  ];
}
function score(weights: Record<string, number>, keys: string[]) {
  return keys.reduce((sum, k) => sum + (weights[k] ?? 0), 0) / Math.sqrt(keys.length);
}
// 按反馈顺序增量更新各标签的逻辑回归系数。窗口有限，重置或移除记录后可重放。
export function train(examples: Example[]) {
  const model: Model = Object.create(null);
  const latest = new Map<string, Example>();
  for (const e of examples) {
    const prev = latest.get(e.id);
    if (!prev || prev.weight <= e.weight || e.source === 'edit' || e.source === 'listen')
      latest.set(e.id, e);
  }
  for (const e of latest.values()) {
    for (const label of moods) {
      const y = e.positive.includes(label) ? 1 : e.negative.includes(label) ? 0 : null;
      if (y === null) continue;
      const weights = (model[label] ??= {});
      const p = 1 / (1 + Math.exp(-score(weights, e.features)));
      const step = (0.65 * e.weight * (y - p)) / Math.sqrt(e.features.length);
      for (const key of e.features) weights[key] = (weights[key] ?? 0) + step;
    }
  }
  return model;
}
let cached: Example[] | undefined;
let model: Model = {};
export function preference(song: Song, base: string[]) {
  const { enabled, examples } = useLearning.getState();
  if (!enabled || !examples.length) return {};
  if (cached !== examples) {
    cached = examples;
    model = train(examples);
  }
  return biasFor(model, features(song, base));
}
export function biasFor(model: Model, keys: string[]) {
  return Object.fromEntries(
    Object.entries(model).map(([tag, w]) => [tag, Math.tanh(score(w, keys)) * 2.5]),
  );
}
// 反馈或展示前冻结两份预测：不随之后的模型更新而改变。
export function freezeForSong(song: Song, now = Date.now()): FrozenPrediction {
  const r = song.moodSuggestion;
  const baseline = r?.baseline ?? song.moods;
  let personal: string[];
  if (r?.baseScores) {
    const scores = new Map(Object.entries(r.baseScores));
    for (const [tag, delta] of Object.entries(preference(song, baseline)))
      scores.set(tag, (scores.get(tag) ?? 0) + delta);
    personal = topTags(scores);
  } else personal = r?.tags ?? song.moods;
  return {
    baseline: [...baseline],
    personal: [...personal],
    at: now,
    rules: RULES_VERSION,
    model: useLearning.getState().examples.length,
  };
}
export function recordFeedback(
  song: Song,
  actual: string[],
  manual: boolean,
  independent = false,
) {
  const { enabled, examples, pending } = useLearning.getState();
  if (!enabled) return;
  const r = song.moodSuggestion;
  const now = Date.now();
  // 听后标注用卡片展示前冻结的快照；采纳/修改用建议生成时冻结的快照。
  const frozen = independent ? pending?.[song.id] : r?.frozen;
  const baseline = frozen?.baseline ?? r?.baseline ?? song.moods;
  const prior = frozen?.baseline ?? r?.hybrid ?? r?.baseline;
  const scores = new Map(Object.entries(r?.baseScores ?? {}));
  if (!frozen && independent && r?.baseScores)
    for (const [tag, delta] of Object.entries(preference(song, baseline)))
      scores.set(tag, (scores.get(tag) ?? 0) + delta);
  const prediction = frozen
    ? frozen.personal
    : independent && r?.baseScores
      ? topTags(scores)
      : (r?.tags ?? song.moods);
  const positive =
    independent || manual
      ? actual
      : actual.filter(
          (t) => !song.moods.includes(t) || (!manual && prediction.includes(t)),
        );
  const negative = [...new Set([...prediction, ...song.moods])].filter(
    (t) => !actual.includes(t),
  );
  if (!positive.length && !negative.length) return;
  const example: Example = {
    id: song.id,
    features: features(song, baseline),
    source: independent
      ? ('listen' as const)
      : manual
        ? ('edit' as const)
        : ('accept' as const),
    weight: independent ? 1 : manual ? 0.9 : 0.6,
    prior: independent && !r?.baseScores && !frozen ? undefined : prior,
    positive,
    negative,
    baseline,
    hybrid: r?.hybrid,
    prediction,
    actual,
    blind: independent,
    at: now,
    ...(frozen ? { frozen, elapsedMs: Math.max(0, now - frozen.at) } : {}),
    ...(song.moodOrigin === 'batch' ? { batchAdopted: true } : {}),
  };
  let nextPending = pending;
  if (pending?.[song.id]) {
    nextPending = { ...pending };
    delete nextPending[song.id];
    if (!Object.keys(nextPending).length) nextPending = undefined;
  }
  useLearning.setState({
    examples: [...examples.slice(-499), example],
    ...(nextPending !== pending ? { pending: nextPending } : {}),
  });
}
export function f1(tags: string[], actual: string[]) {
  return (
    (2 * tags.filter((t) => actual.includes(t)).length) /
    Math.max(1, tags.length + actual.length)
  );
}
