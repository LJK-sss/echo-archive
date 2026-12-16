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
