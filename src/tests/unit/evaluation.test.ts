import { it, expect } from 'vitest';
import { MOCK_SONGS } from '../../data/mockSongs';
import {
  freezeForSong,
  recordFeedback,
  useLearning,
  type Example,
} from '../../services/learning';
import { buildEvaluation, RULES_VERSION } from '../../services/evaluation';

const baseSong = {
  ...MOCK_SONGS[0],
  id: 'eval-song',
  title: '测试曲',
  artist: '测试歌手',
  album: '测试专辑',
  genres: ['流行'],
  moods: ['轻快'],
  moodSuggestion: {
    source: 'local' as const,
    baseline: ['轻快', '伤感'],
    tags: ['轻快'],
    baseScores: { 轻快: 3, 伤感: 1 },
    evidence: [],
  },
};

function example(over: Partial<Example>): Example {
  return {
    id: 'eval-song',
    features: [],
    positive: ['轻快'],
    negative: [],
    weight: 1,
    baseline: ['轻快'],
    prediction: ['轻快'],
    actual: ['轻快'],
    ...over,
  };
}

it('反馈前冻结的两份预测不随之后模型变化，并记录时间与版本', () => {
  useLearning.setState({ enabled: true, examples: [], pending: undefined });
  const song = baseSong;
  const snap = freezeForSong(song, 1000);
  expect(snap).toEqual({
    baseline: ['轻快', '伤感'],
    personal: ['轻快'],
    at: 1000,
    rules: RULES_VERSION,
    model: 0,
  });
  // 冻结后新增反馈让模型偏向「伤感」，但本条记录仍用冻结时的预测。
  useLearning.setState({
    examples: [
      example({
        id: 'other',
        positive: ['伤感'],
        baseline: ['伤感'],
        prediction: ['伤感'],
        actual: ['伤感'],
      }),
    ],
    pending: { [song.id]: snap },
  });
  recordFeedback(song, ['伤感'], true, true);
  const state = useLearning.getState();
  const e = state.examples[state.examples.length - 1];
  expect(e.source).toBe('listen');
  expect(e.prediction).toEqual(['轻快']);
  expect(e.prior).toEqual(['轻快', '伤感']);
  expect(e.frozen).toEqual(snap);
  expect(e.blind).toBe(true);
  expect(e.elapsedMs).toBeGreaterThanOrEqual(0);
  expect(state.pending).toBeUndefined();
});

it('盲测配对单列采纳数据并标记重复反馈、批量采纳、版本与未冻结', () => {
  const songs = [
    { ...baseSong, id: 'a', title: 'A', artist: '甲', genres: ['流行'] },
    { ...baseSong, id: 'b', title: 'B', artist: '乙', genres: ['摇滚'] },
    { ...baseSong, id: 'c', title: 'C', artist: '甲', genres: ['流行'] },
    { ...baseSong, id: 'live', title: 'D (Live)', artist: '丙', genres: [] },
    { ...baseSong, id: 'dup-name', title: 'E', artist: '丁', genres: ['民谣'] },
    { ...baseSong, id: 'dup-name-2', title: 'E', artist: '丁', genres: ['民谣'] },
    { ...baseSong, id: 'batch', title: 'F', artist: '戊', genres: ['电子'] },
  ];
  const frozen = (baseline: string[], personal: string[], at = 100) => ({
    baseline,
    personal,
    at,
    rules: RULES_VERSION,
    model: 0,
  });
  const examples: Example[] = [
    example({
      id: 'a',
      source: 'listen',
      actual: ['伤感'],
      frozen: frozen(['轻快'], ['伤感']),
      at: 200,
      elapsedMs: 3000,
    }),
    example({
      id: 'b',
      source: 'listen',
      actual: ['轻快'],
      frozen: frozen(['轻快'], ['轻快'], 300),
      at: 300,
    }),
    example({
      id: 'c',
      source: 'listen',
      actual: ['轻快', '怀旧'],
      frozen: frozen(['轻快'], ['伤感'], 400),
      at: 400,
    }),
    example({
      id: 'a',
      source: 'listen',
      actual: ['轻快'],
      frozen: frozen(['轻快'], ['伤感']),
    }),
    example({
      id: 'batch',
      source: 'listen',
      actual: ['轻快'],
      frozen: frozen(['轻快'], ['轻快']),
      batchAdopted: true,
    }),
    example({
      id: 'live',
      source: 'listen',
      actual: ['轻快'],
      frozen: frozen(['轻快'], ['轻快']),
    }),
    example({
      id: 'dup-name',
      source: 'listen',
      actual: ['轻快'],
      frozen: frozen(['轻快'], ['轻快']),
    }),
    example({ id: 'c', source: 'listen', actual: ['轻快'] }),
    example({ id: 'a', source: 'accept', actual: ['伤感'], prediction: ['伤感'] }),
  ];
  const report = buildEvaluation(examples, songs);
  expect(report.total).toBe(9);
  expect(report.paired.map((p) => p.example.id)).toEqual(['a', 'b', 'c']);
  expect(report.paired.map((p) => p.outcome)).toEqual(['win', 'tie', 'loss']);
  expect(report.summary).toMatchObject({
    n: 3,
    win: 1,
    tie: 1,
    loss: 1,
    avgMs: 1000,
  });
  expect(report.enough).toBe(false);
  expect(report.timeSplit).toBeUndefined();
  expect(report.artists[0].key).toBe('甲');
  expect(report.genres[0]).toMatchObject({ key: '流行', stats: { n: 2 } });
  expect(report.genres.map((g) => g.key)).toEqual(['流行', '摇滚']);
  expect(report.nonBlind).toEqual([
    { source: 'accept', label: '逐首采纳', n: 1, agree: 1, avgF1: 1 },
  ]);
  const excluded = Object.fromEntries(report.excluded.map((x) => [x.reason, x.count]));
  expect(excluded).toMatchObject({
    duplicate: 1,
    batch: 1,
    edition: 1,
    sameName: 1,
    unfrozen: 1,
  });
});

it('盲测样本足够时给出按时间前后半段对比', () => {
  const frozen = (personal: string[], at: number) => ({
    baseline: ['轻快'],
    personal,
    at,
    rules: RULES_VERSION,
    model: 0,
  });
  const examples = Array.from({ length: 10 }, (_, i) =>
    example({
      id: 's' + i,
      source: 'listen',
      actual: [i < 5 ? '轻快' : '伤感'],
      frozen: frozen(['伤感'], 100 + i),
      at: 500 + i,
      elapsedMs: 1000,
    }),
  );
  const songs = examples.map((e) => ({
    ...baseSong,
    id: e.id,
    title: '曲' + e.id,
    artist: '同一歌手',
    genres: ['流行'],
  }));
  const report = buildEvaluation(examples, songs);
  expect(report.enough).toBe(true);
  expect(report.timeSplit?.early).toMatchObject({ n: 5, personalF1: 0, loss: 5 });
  expect(report.timeSplit?.late).toMatchObject({ n: 5, personalF1: 1, win: 5 });
});
