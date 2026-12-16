import { expect, it } from 'vitest';
import type { Song } from '../../types/music';
import {
  split,
  report,
  example,
  sanitize,
  apply,
  get,
  set,
  type Row,
} from '../../services/organize';
import { useMusicStore } from '../../store/useMusicStore';
import { useLearning } from '../../services/learning';
it('分组隔离同名同歌手，清洗模型字段', () => {
  const songs = Array.from(
    { length: 100 },
    (_, i) => ({ artist: 'A', title: String(i) }) as Song,
  );
  const rows = split([...songs, songs[0]]);
  expect(rows[0].group).toBe(rows[100].group);
  expect(
    [0, 1, 2].map((g) => rows.slice(0, 100).filter((r) => r.group === g).length),
  ).toEqual([70, 15, 15]);
  expect(
    sanitize({ genres: ['blues'], moods: ['坏', '平静'], year: 3000, artist: 'x' }, [
      'genres',
      'moods',
      'year',
    ]),
  ).toEqual({ genres: ['蓝调'], moods: ['平静'] });
});
const row: Row = {
  id: 'a',
  title: 'A',
  group: 0,
  inputs: ['artist:A'],
  original: { moods: ['平静'] },
  local: { 平静: 2 },
  mixed: { 治愈: 4 },
  result: { moods: ['治愈'] },
};
it('实验弱标签只用训练集，测试答案不参与训练', () => {
  const test = {
    ...row,
    group: 2,
    truth: ['治愈'],
    example: example(row, ['治愈'], 1, 't'),
  };
  expect(report([row, test], false, 2).trained).toBe(0);
  const stats = report([row, test], true, 2);
  expect(stats.trained).toBe(1);
  expect(stats.metrics.map((m) => m.f1)).toEqual([0, 1, 0, 1]);
});
it('批量跳过人工标签，撤销跳过后续修改，回滚移除对应反馈', () => {
  const song = {
    ...row.original,
    id: 'a',
    title: 'A',
    audioUrl: '',
    autoMoods: false,
  } as Song;
  set({ rows: [row], batch: 'test' });
  useMusicStore.setState({ songs: [song] });
  expect(apply(undefined, undefined, false, true)).toBe(0);
  useMusicStore.setState({ songs: [{ ...song, autoMoods: true }] });
  expect(apply(undefined, undefined, false, true)).toBe(1);
  expect(get().rows[0].example?.weight).toBe(0.3);
  const saved = useMusicStore.getState().songs;
  useMusicStore.setState({ songs: [song] });
  expect(apply(undefined, undefined, true)).toBe(0);
  useMusicStore.setState({ songs: saved });
  expect(apply(undefined, undefined, true)).toBe(1);
  expect(useLearning.getState().examples).toHaveLength(0);
  expect(useMusicStore.getState().songs[0].moods).toEqual(['平静']);
});
