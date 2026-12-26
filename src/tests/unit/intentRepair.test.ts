import { it, expect } from 'vitest';
import { parseIntent } from '../../utils/djIntent';
import { needsCatalog, trusted, sanitize } from '../../services/organize';
import { MOCK_SONGS } from '../../data/mockSongs';
it('repairs misplaced vocal while keeping exclusions', () => {
  expect(
    parseIntent({
      genres: ['纯音乐'],
      moods: ['安静', '未知心情'],
      exclude: ['rock', '英文'],
    }),
  ).toMatchObject({
    vocal: '纯音乐',
    genres: [],
    moods: ['平静'],
    exclude: ['摇滚', '英语'],
  });
  expect(
    parseIntent({ languages: '英文', genres: 'R and B', moods: '悲伤' }),
  ).toMatchObject({ genres: ['R&B'], languages: ['英语'], moods: ['伤感'] });
  expect(() => parseIntent({ genres: ['纯音乐'], vocal: '有词' })).toThrow();
  expect(() => parseIntent({ moods: ['专注'], exclude: [false] })).toThrow();
  expect(() => parseIntent({ moods: ['专注'], genres: ['不存在的曲风'] })).toThrow();
});
it('checks only missing or conflicting objective data', () => {
  const s = { ...MOCK_SONGS[0], genres: ['流行'] };
  expect(needsCatalog(s, ['year', 'genres'], {})).toBe(false);
  expect(needsCatalog(s, ['year'], { year: 1991 })).toBe(true);
  expect(needsCatalog({ ...s, year: 0 }, ['year'], {})).toBe(true);
  expect(needsCatalog({ ...s, year: 0 }, ['moods'], {})).toBe(false);
  expect(
    needsCatalog({ ...s, genresOrigin: 'manual' }, ['genres'], { genres: ['爵士'] }),
  ).toBe(false);
  expect(
    trusted(
      {
        title: 'a',
        id: 'a',
        group: 0,
        original: {},
        result: { moods: ['专注'] },
        local: { 专注: 9 },
      },
      'moods',
    ),
  ).toBe(false);
  expect(sanitize({ language: '英文', moods: '悲伤' }, ['language', 'moods'])).toEqual({
    language: '英语',
    moods: ['伤感'],
  });
});
