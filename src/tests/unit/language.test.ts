import { it, expect } from 'vitest';
import { detectLanguage } from '../../utils/language';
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
  expect(detectLanguage('', '', '稻香').language).toBe('待补充');
});
