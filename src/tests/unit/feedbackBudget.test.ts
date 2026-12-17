import { beforeEach, it, expect } from 'vitest';
import {
  addAsk,
  askReason,
  moodDivergence,
  personalMoods,
  recordAsk,
  EMPTY_ASK_STATS,
} from '../../services/feedbackBudget';
import { useLearning } from '../../services/learning';
import { MOCK_SONGS } from '../../data/mockSongs';
import type { Song } from '../../types/music';

const baseSong = MOCK_SONGS[0];
function song(patch: Partial<Song> = {}): Song {
  return { ...baseSong, moods: [], ...patch };
}

beforeEach(() => {
  useLearning.setState({ enabled: true, examples: [], askStats: undefined, snoozed: {} });
});

it('分歧度按基础建议与个性化建议的对称差计算', () => {
  expect(moodDivergence(song({ moods: [] }))).toBe(0);
  const diverged = song({
    moods: ['轻快'],
    autoMoods: true,
    moodSuggestion: {
      source: 'local',
      baseline: ['伤感'],
      tags: ['轻快'],
      baseScores: { 轻快: 2 },
      evidence: [],
    },
  });
  expect(personalMoods(diverged)).toEqual(['轻快']);
  expect(moodDivergence(diverged)).toBe(1);
  const same = song({
    moods: ['轻快'],
    autoMoods: true,
    moodSuggestion: {
      source: 'local',
      baseline: ['轻快'],
      tags: ['轻快'],
      baseScores: { 轻快: 2 },
      evidence: [],
    },
  });
  expect(moodDivergence(same)).toBe(0);
});

it('优先问分歧大的歌，低分歧只做少量随机抽样', () => {
  const diverged = song({
    id: 'a',
    artist: '歌手甲',
    genres: ['流行'],
    moods: ['轻快'],
    autoMoods: true,
    moodSuggestion: {
      source: 'local',
      baseline: ['伤感'],
      tags: ['轻快'],
      baseScores: { 轻快: 2 },
      evidence: [],
    },
  });
  expect(askReason(diverged, EMPTY_ASK_STATS, 1000, {}, () => 0.99)).toBe('divergence');
  const steady = song({
    id: 'b',
    artist: '歌手甲',
    genres: ['流行'],
    moods: ['轻快'],
    autoMoods: true,
    moodSuggestion: {
      source: 'local',
      baseline: ['轻快'],
      tags: ['轻快'],
      baseScores: { 轻快: 2 },
      evidence: [],
    },
  });
  expect(askReason(steady, EMPTY_ASK_STATS, 1000, {}, () => 0.1)).toBe('first');
  const asked = { ...EMPTY_ASK_STATS, shown: 1 };
  expect(askReason(steady, asked, 1000, {}, () => 0.1)).toBe('sample');
  expect(askReason(steady, asked, 1000, {}, () => 0.9)).toBe('none');
});

it('最近 12 小时问过的歌手或曲风先跳过，过期后恢复', () => {
  const target = song({
    id: 'c',
    artist: '歌手乙',
    genres: ['摇滚'],
    moods: ['轻快'],
    autoMoods: true,
    moodSuggestion: {
      source: 'local',
      baseline: ['伤感'],
      tags: ['轻快'],
      baseScores: { 轻快: 2 },
      evidence: [],
    },
  });
  const now = 10 * 86400000;
  const recent = {
    ...EMPTY_ASK_STATS,
    shown: 1,
    recent: [{ id: 'x', artist: '歌手乙', genre: '流行', at: now - 1000 }],
  };
  expect(askReason(target, recent, now, {}, () => 0.99)).toBe('none');
  const sameGenre = {
    ...EMPTY_ASK_STATS,
    shown: 1,
    recent: [{ id: 'x', artist: '歌手丙', genre: '摇滚', at: now - 1000 }],
  };
  expect(askReason(target, sameGenre, now, {}, () => 0.99)).toBe('none');
  const old = {
    ...EMPTY_ASK_STATS,
    shown: 1,
    recent: [{ id: 'x', artist: '歌手乙', genre: '摇滚', at: now - 13 * 3600000 }],
  };
  expect(askReason(target, old, now, {}, () => 0.99)).toBe('divergence');
});

it('已人工标注或 7 天内问过的歌不再问，批量采纳仍可问', () => {
  const now = 5000;
  const asked = { ...EMPTY_ASK_STATS, shown: 1 };
  const target = song({
    id: 'd',
    moods: ['轻快'],
    autoMoods: false,
    moodOrigin: 'listen',
  });
  expect(askReason(target, EMPTY_ASK_STATS, now, {})).toBe('none');
  expect(askReason({ ...target, moodOrigin: 'batch' }, asked, now, {}, () => 0.1)).toBe(
    'sample',
  );
  expect(
    askReason({ ...target, moodOrigin: 'batch' }, asked, now, { d: now + 1 }, () => 0.1),
  ).toBe('none');
  // 演示曲目自带的心情标签还没有被本人确认，也应进入提问范围
  const demo = song({ id: 'e', moods: ['治愈', '怀旧'], autoMoods: undefined });
  expect(askReason(demo, EMPTY_ASK_STATS, now, {}, () => 0.9)).toBe('first');
  expect(askReason(demo, asked, now, {}, () => 0.9)).toBe('none');
  expect(askReason({ ...demo, autoMoods: false }, asked, now, {}, () => 0.9)).toBe(
    'none',
  );
});

it('只累计计数，最近询问只保留两条且不含歌词', () => {
  let stats = addAsk(undefined, 'shown', song({ id: '1', artist: '甲' }), 100);
  stats = addAsk(stats, 'shown', song({ id: '2', artist: '乙' }), 200);
  stats = addAsk(stats, 'shown', song({ id: '3', artist: '丙' }), 300);
  stats = addAsk(stats, 'skipped');
  expect(stats.shown).toBe(3);
  expect(stats.skipped).toBe(1);
  expect(stats.recent.map((r) => r.id)).toEqual(['2', '3']);
  expect(Object.keys(stats.recent[0])).toEqual(['id', 'artist', 'genre', 'at']);
  recordAsk('shown', song({ id: '4', artist: '丁' }), 400);
  recordAsk('modified');
  const stored = useLearning.getState().askStats;
  expect(stored?.shown).toBe(1);
  expect(stored?.modified).toBe(1);
});
