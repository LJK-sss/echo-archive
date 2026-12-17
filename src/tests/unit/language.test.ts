import { it, expect } from 'vitest';
import {
  detectLanguage,
  knownLanguage,
  resolveLanguageSuggestion,
} from '../../utils/language';
it('优先使用明确语种，区分双语歌词并保留不确定项', () => {
  expect(detectLanguage('yue', '我的歌')).toEqual({
    language: '粤语',
    languageInferred: false,
  });
  expect(detectLanguage('', '[00:01.00]君のことを忘れない 我的心声')).toEqual({
    language: '日语',
    languageInferred: true,
  });
  expect(detectLanguage('', 'You and I will be together 我们会在一起').language).toBe(
    '英语',
  );
  expect(detectLanguage('', '我哋喺呢度').language).toBe('粤语');
  expect(detectLanguage('', '').language).toBe('待补充');
});
it('normalises embedded tag codes and never guesses language from the title', () => {
  expect(knownLanguage('zxx')).toBe('纯音乐');
  expect(knownLanguage('eng')).toBe('英语');
  expect(knownLanguage('中文')).toBe('国语');
  expect(knownLanguage('qqq')).toBeUndefined();
  expect(detectLanguage('zxx', '')).toEqual({
    language: '纯音乐',
    languageInferred: false,
  });
  expect(detectLanguage('eng', '你好')).toEqual({
    language: '英语',
    languageInferred: false,
  });
  expect(detectLanguage('', '').language).toBe('待补充');
  expect(detectLanguage('', '').language).toBe('待补充');
  expect(detectLanguage('', '[00:00.00]嗯 啊 嗯嗯 啊啊啊').language).toBe('待补充');
});
it('only trusts a suggested language with lyric text or a file tag as evidence', () => {
  expect(resolveLanguageSuggestion('纯音乐', '', undefined)).toBeUndefined();
  expect(
    resolveLanguageSuggestion('国语', '  [00:01.00]嗯啊', undefined),
  ).toBeUndefined();
  expect(resolveLanguageSuggestion('纯音乐', '', 'zxx')).toBe('纯音乐');
  expect(resolveLanguageSuggestion('英语', 'hello world', undefined)).toBe('英语');
  expect(resolveLanguageSuggestion(undefined, 'hello world', undefined)).toBeUndefined();
});
