import { it, expect } from 'vitest';
import { genresOf } from '../../modules/library/catalog';
import { MOCK_SONGS } from '../../data/mockSongs';
import { retrieve } from '../../utils/retrieve';
import { useLearning, recordFeedback, preference, f1 } from '../../services/learning';

it('normalizes genres and respects hard constraints before ranking', () => {
  expect(genresOf(['R and B，R&B', 'Blues', '自定义'])).toEqual([
    'R&B',
    '蓝调',
    '自定义',
  ]);
  const tracks = MOCK_SONGS.map((s) => ({ ...s, genres: ['R&B'] }));
  expect(
    retrieve('2000 到 2010 年的国语 R&B，别太伤感', tracks).map((t) => t.song.title),
  ).toEqual(['稻香']);
  expect(retrieve('像稻香一样', tracks).some((t) => t.song.title === '稻香')).toBe(false);
  expect(retrieve('不要怀旧', tracks).every((t) => !t.song.moods.includes('怀旧'))).toBe(
    true,
  );
});
it('learns positive and negative corrections and honours opt out', () => {
  const song = { ...MOCK_SONGS[0], moods: ['轻快'] };
  useLearning.setState({ enabled: true, examples: [] });
  recordFeedback(song, ['伤感'], true);
  const weights = preference(song, ['轻快']);
  expect(weights['伤感']).toBeGreaterThan(0);
  expect(weights['轻快']).toBeLessThan(0);
  useLearning.setState({ enabled: false });
  recordFeedback(song, ['怀旧'], true);
  expect(useLearning.getState().examples).toHaveLength(1);
  expect(preference(song, ['轻快'])).toEqual({});
  expect(f1(['轻快', '浪漫'], ['浪漫', '伤感'])).toBe(0.5);
  useLearning.setState({ enabled: true, examples: [] });
});
