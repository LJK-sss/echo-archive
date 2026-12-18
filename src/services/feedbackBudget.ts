import type { Song } from '../types/music';
import { topTags } from '../utils/mood';
import { preference, useLearning } from './learning';

export type AskOutcome = 'shown' | 'skipped' | 'confirmed' | 'modified' | 'dismissed';
export type AskRecord = { id: string; artist: string; genre: string; at: number };
export type AskStats = {
  shown: number;
  skipped: number;
  confirmed: number;
  modified: number;
  dismissed: number;
  recent: AskRecord[];
};

export const EMPTY_ASK_STATS: AskStats = {
  shown: 0,
  skipped: 0,
  confirmed: 0,
  modified: 0,
  dismissed: 0,
  recent: [],
};

// 实际播放满这个比例才算「听过」；拖动/快进不算播放时间。
export const ASK_LISTEN_SHARE = 0.5;
// 基础建议与个性化建议的分歧达到这个比例时优先询问；否则只做少量随机抽样。
export const ASK_DIVERGENCE_THRESHOLD = 0.5;
export const ASK_SAMPLE_RATE = 0.25;
// 最近这段时间问过的歌手/曲风先不重复问，避免连续追问同一风格。
export const ASK_DIVERSITY_WINDOW = 12 * 3600 * 1000;
// 少于这个次数不报告比例结论，只展示计数。
export const ASK_SAMPLE_MIN = 5;

export function primaryGenre(song: Song) {
  return song.genres?.[0] ?? '';
}

export function baselineMoods(song: Song) {
  return song.moodSuggestion?.baseline ?? song.moods;
}

// 与 recordFeedback 的听后计分口径一致：基础分 + 当前偏好的重算结果。
export function personalMoods(song: Song) {
  const suggestion = song.moodSuggestion;
  if (!suggestion) return song.moods;
  if (suggestion.baseScores) {
    const scores = new Map(Object.entries(suggestion.baseScores));
    for (const [tag, delta] of Object.entries(preference(song, baselineMoods(song))))
      scores.set(tag, (scores.get(tag) ?? 0) + delta);
    return topTags(scores);
  }
  return suggestion.tags;
}

// 两套建议的对称差占并集的比例：0 表示完全一致，1 表示完全不同。
export function moodDivergence(song: Song) {
  const base = new Set(baselineMoods(song));
  const personal = new Set(personalMoods(song));
  const union = new Set([...base, ...personal]);
  if (!union.size) return 0;
  const diff = [...union].filter((tag) => base.has(tag) !== personal.has(tag)).length;
  return diff / union.size;
}

export type AskReason = 'divergence' | 'first' | 'sample' | 'none';

export function askEligible(
  song: Song,
  snoozed: Record<string, number> | undefined,
  now: number,
) {
  return (
    (snoozed?.[song.id] ?? 0) <= now &&
    (song.moodOrigin === 'batch' || (!song.moodOrigin && song.autoMoods !== false))
  );
}

export function askReason(
  song: Song,
  stats: AskStats | undefined,
  now: number,
  snoozed?: Record<string, number>,
  rng: () => number = Math.random,
): AskReason {
  if (!askEligible(song, snoozed, now)) return 'none';
  const genre = primaryGenre(song);
  const recent = (stats?.recent ?? []).filter((r) => now - r.at < ASK_DIVERSITY_WINDOW);
  if (recent.some((r) => r.artist === song.artist || (genre && r.genre === genre)))
    return 'none';
  if (moodDivergence(song) >= ASK_DIVERGENCE_THRESHOLD) return 'divergence';
  // 还没有被问过时先问一次，让用户知道有这个功能；之后才按抽样概率出现。
  if ((stats?.shown ?? 0) === 0) return 'first';
  return rng() < ASK_SAMPLE_RATE ? 'sample' : 'none';
}

export function addAsk(
  stats: AskStats | undefined,
  outcome: AskOutcome,
  song?: Song,
  now = Date.now(),
) {
  const prev = { ...EMPTY_ASK_STATS, ...(stats ?? {}) };
  const next: AskStats = { ...prev, [outcome]: (prev[outcome] ?? 0) + 1 };
  if (outcome === 'shown' && song)
    next.recent = [
      ...(prev.recent ?? []),
      { id: song.id, artist: song.artist, genre: primaryGenre(song), at: now },
    ].slice(-2);
  return next;
}

// 只在本机累计显示/跳过/确认/修改/关闭次数，不保存歌词正文。
export function recordAsk(outcome: AskOutcome, song?: Song, now = Date.now()) {
  useLearning.setState({
    askStats: addAsk(useLearning.getState().askStats, outcome, song, now),
  });
}
