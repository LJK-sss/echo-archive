import { it, expect } from 'vitest';
import { normalizeGenres, normalizeMoodTag, normalizeMoods } from '../../utils/tags';

it('normalizes scenes and feelings with their own synonym tables', () => {
  expect(normalizeMoodTag('晚上')).toBe('深夜');
  expect(normalizeMoodTag('学习')).toBe('专注');
  expect(normalizeMoodTag('下雨')).toBe('雨天');
  expect(normalizeMoodTag('悲伤')).toBe('伤感');
  expect(normalizeMoodTag('开心')).toBe('轻快');
  expect(normalizeMoodTag('悠闲')).toBe('悠闲');
  expect(normalizeMoodTag('  ')).toBe('');
});

it('keeps raw aliases while leaving custom words untouched', () => {
  expect(normalizeMoods(['晚上', '开心', '悠闲', '伤感'])).toEqual({
    tags: ['深夜', '轻快', '悠闲', '伤感'],
    raw: ['晚上', '开心'],
  });
  expect(normalizeMoods(['深夜', '专注'])).toEqual({
    tags: ['深夜', '专注'],
    raw: [],
  });
  expect(normalizeMoods([])).toEqual({ tags: [], raw: [] });
});

it('normalizes genres separately and keeps unknown genres as-is', () => {
  expect(normalizeGenres(['pop', 'R and B', '民谣', '自定义'])).toEqual([
    '流行',
    'R&B',
    '民谣',
    '自定义',
  ]);
  expect(normalizeGenres([])).toEqual([]);
});
