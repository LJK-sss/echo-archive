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
it('按人声匹配纯音乐，排除语言和曲风别名，不把未知人声当作器乐', () => {
  const base = MOCK_SONGS[0];
  const tracks = [
    { ...base, id: 'i', language: '待补充', vocal: '纯音乐' as const, genres: ['古典'] },
    { ...base, id: 'u', language: '待补充', vocal: '未知' as const, genres: ['蓝调'] },
    { ...base, id: 'e', language: '英语', vocal: '有词' as const, genres: ['摇滚'] },
  ];
  const ids = (query: string) =>
    retrieve(query, tracks)
      .map((r) => r.song.id)
      .sort();
  expect(ids('想听纯音乐')).toEqual(['i']);
  expect(ids('不要英文歌')).toEqual(['i', 'u']);
  expect(ids('不要纯音乐')).toEqual(['e', 'u']);
  expect(ids('排除 Blues')).not.toContain('u');
});
it('区分曲风别名、英文词内片段及含有指令的完整歌名', () => {
  const tracks = ['R&B', '蓝调', '配乐', '钢琴'].map((genre, i) => ({
    ...MOCK_SONGS[0],
    id: String(i),
    genres: [genre],
    title: ['别问', 'Lost Stars', '配乐集', '钢琴恋曲'][i],
    vocal: '有词' as const,
  }));
  const ids = (query: string) =>
    retrieve(query, tracks)
      .map((r) => r.song.id)
      .sort();
  expect(ids('Rhythm and Blues')).toEqual(['0']);
  expect(ids('节奏布鲁斯')).toEqual(['0']);
  expect(ids('不要 rhythm and blues')).toEqual(['1', '2', '3']);
  expect(ids('Lost')).toEqual(['1']);
  expect(ids('来点OST')).toEqual(['2']);
  expect(ids('别问')).toEqual(['0']);
  expect(ids('钢琴')).toEqual(['3']);
});

it('写作业优先专注，无直接匹配才回退，保留排除条件', () => {
  const base = { ...MOCK_SONGS[0], language: '国语', vocal: '有词' as const };
  const tracks = [
    { ...base, id: 'calm', moods: ['平静'] },
    { ...base, id: 'loud', moods: ['燃系'], vocal: '纯音乐' as const },
    { ...base, id: 'instrument', moods: [], vocal: '纯音乐' as const },
  ];
  const query = '来些适合我写作业的歌';
  expect(
    retrieve(query, [...tracks, { ...base, id: 'study', moods: ['专注'] }]).map(
      (r) => r.song.id,
    ),
  ).toEqual(['study']);
  expect(retrieve(query, tracks).map((r) => r.song.id)).toEqual(['calm', 'instrument']);
  expect(retrieve('刷题，不要纯音乐', tracks).map((r) => r.song.id)).toEqual(['calm']);
  expect(retrieve('写作业的日语歌', tracks)).toEqual([]);
});
