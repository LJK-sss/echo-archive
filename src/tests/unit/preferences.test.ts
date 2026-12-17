import { it, expect } from 'vitest';
import { matchRecording } from '../../utils/recording';
import { recordFeedback, useLearning, train } from '../../services/learning';
import { MOCK_SONGS } from '../../data/mockSongs';
it('录音目录要求版本证据且拒绝歧义', () => {
  const record = {
    id: '12345678-1234-1234-1234-123456789abc',
    title: 'Song',
    length: 123000,
    'artist-credit': [{ name: 'A' }],
    releases: [{ title: 'B', date: '2020-01-01' }],
  };
  expect(matchRecording([record], 'Song', 'A', 'B', 124)?.year).toBe(2020);
  expect(matchRecording([record], 'Song', 'A', 'B', 135)).toBeUndefined();
  expect(matchRecording([record, record], 'Song', 'A', 'B', 123)).toBeUndefined();
  expect(matchRecording([record], 'Song', 'Other', 'B', 123)).toBeUndefined();
});
it('听后反馈按训练前结果计分，单曲重复信号不叠加', () => {
  const s = {
    ...MOCK_SONGS[0],
    moods: ['轻快'],
    moodSuggestion: {
      source: 'local' as const,
      baseline: ['轻快'],
      tags: ['轻快'],
      baseScores: { 轻快: 2 },
      evidence: [],
    },
  };
  useLearning.setState({ enabled: true, examples: [] });
  recordFeedback(s, ['伤感'], true, true);
  const e = useLearning.getState().examples[0];
  expect(e.weight).toBe(1);
  expect(e.prediction).toEqual(['轻快']);
  expect(train([e, { ...e, weight: 0.3, positive: ['轻快'], source: 'batch' }])).toEqual(
    train([e]),
  );
});

it('目录匹配核验翻唱、现场、伴奏版本，不把原版资料套到其他版本', () => {
  const base = {
    id: '12345678-1234-1234-1234-123456789abc',
    title: 'Song',
    length: 123000,
    'artist-credit': [{ name: 'A' }],
    releases: [{ title: 'B', date: '2020-01-01' }],
  };
  const live = {
    ...base,
    title: 'Song (Live)',
    releases: [{ title: 'Live at B', date: '2021-05-01' }],
    tags: [{ name: 'live' }],
  };
  expect(matchRecording([live], 'Song (Live)', 'A', 'Live at B', 123)?.year).toBe(2021);
  expect(matchRecording([live], 'Song (Live)', 'A', 'Live at B', 123)?.basis).toContain(
    '版本',
  );
  // 现场版不能匹配到原版目录，原版也不能匹配到现场版目录
  expect(matchRecording([base], 'Song (Live)', 'A', 'B', 123)).toBeUndefined();
  expect(matchRecording([live], 'Song', 'A', 'Live at B', 123)).toBeUndefined();
  const cover = {
    ...base,
    title: 'Song (翻唱)',
    tags: [{ name: 'cover' }],
  };
  expect(matchRecording([base], 'Song (翻唱)', 'A', 'B', 123)).toBeUndefined();
  expect(matchRecording([cover], 'Song (翻唱)', 'A', 'B', 123)?.year).toBe(2020);
  const instrumental = {
    ...base,
    title: 'Song (伴奏)',
    tags: [{ name: 'instrumental' }],
  };
  expect(matchRecording([base], 'Song (伴奏)', 'A', 'B', 123)).toBeUndefined();
  expect(matchRecording([instrumental], 'Song (伴奏)', 'A', 'B', 123)?.year).toBe(2020);
});
