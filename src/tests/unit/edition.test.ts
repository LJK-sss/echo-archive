import { it, expect } from 'vitest';
import { detectEditions, editionCompatible, editionLabel } from '../../utils/edition';
import {
  detectLanguage,
  detectVocal,
  resolveLanguageSuggestion,
} from '../../utils/language';

it('detects live, cover, instrumental and remix editions without false positives', () => {
  expect(detectEditions('唯一 (Live)', '天赐的声音第三季 第2期')).toEqual(['live']);
  expect(detectEditions('迷宫 (Live版)')).toEqual(['live']);
  expect(detectEditions('出山（改编版）')).toEqual(['remix']);
  expect(detectEditions('United (L.A.O.S Remix)')).toEqual(['remix']);
  expect(
    detectEditions(
      '渚～坂の下の別れ (Warm Piano Arrange)',
      'CLANNAD remix album -memento-',
    ),
  ).toEqual(['remix']);
  expect(detectEditions('某歌 伴奏')).toEqual(['instrumental']);
  expect(detectEditions('Song (Instrumental)')).toEqual(['instrumental']);
  expect(detectEditions('Song (Karaoke Version)')).toEqual(['instrumental']);
  expect(detectEditions('翻唱：某人', '翻唱合集')).toEqual(['cover']);
  expect(detectEditions('Live Forever', 'Oasis')).toEqual([]);
  expect(detectEditions('Alive', 'Studio Album')).toEqual([]);
  expect(detectEditions('Cover Me', 'Studio Album')).toEqual([]);
  expect(editionLabel(['live', 'remix'])).toBe('现场版、改编/混音');
});

it('requires catalog candidates to carry the same edition', () => {
  expect(editionCompatible([], [])).toBe(true);
  expect(editionCompatible(['live'], ['live'])).toBe(true);
  expect(editionCompatible(['live'], [])).toBe(false);
  expect(editionCompatible([], ['live'])).toBe(false);
  expect(editionCompatible(['live'], ['live', 'remix'])).toBe(false);
});

it('treats an instrumental edition as pure music and keeps language empty', () => {
  expect(detectVocal('', '', ['instrumental'])).toBe('纯音乐');
  expect(detectLanguage('', '[00:01.00]我们走吧我们走吧', ['instrumental'])).toEqual({
    language: '待补充',
    languageInferred: false,
  });
  expect(
    resolveLanguageSuggestion('国语', '[00:01.00]我们走吧我们走吧', undefined, [
      'instrumental',
    ]),
  ).toBeUndefined();
  expect(detectVocal('', '[00:01.00]我们走吧', ['live'])).toBe('有词');
});
