import { it, expect } from 'vitest';
import {
  countTranslationLines,
  detectLanguage,
  detectVocal,
  displayLanguage,
  isTranslationLrcName,
  knownLanguage,
  normalizeSongVocal,
  resolveLanguageSuggestion,
  stripTranslationLines,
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
  expect(knownLanguage('zxx')).toBeUndefined();
  expect(knownLanguage('eng')).toBe('英语');
  expect(knownLanguage('中文')).toBe('国语');
  expect(knownLanguage('qqq')).toBeUndefined();
  expect(detectLanguage('zxx', '')).toEqual({
    language: '待补充',
    languageInferred: false,
  });
  expect(detectLanguage('eng', '你好')).toEqual({
    language: '英语',
    languageInferred: false,
  });
  expect(detectLanguage('', '').language).toBe('待补充');
  expect(detectLanguage('', '[00:00.00]嗯 啊 嗯嗯 啊啊啊').language).toBe('待补充');
});

it('only trusts a suggested language with lyric text or a file tag as evidence', () => {
  expect(resolveLanguageSuggestion('纯音乐', '', undefined)).toBeUndefined();
  expect(resolveLanguageSuggestion('纯音乐', '', 'zxx')).toBeUndefined();
  expect(
    resolveLanguageSuggestion('国语', '  [00:01.00]嗯啊', undefined),
  ).toBeUndefined();
  expect(resolveLanguageSuggestion('英语', 'hello world', undefined)).toBe('英语');
  expect(resolveLanguageSuggestion(undefined, 'hello world', undefined)).toBeUndefined();
});

it('separates vocal presence from language and never equates missing lyrics with instrumental', () => {
  expect(detectVocal('', '')).toBe('未知');
  expect(detectVocal('', '[00:00.00]嗯 啊 嗯嗯')).toBe('未知');
  expect(
    detectVocal(
      '',
      '[by:AI智能字幕]\n[00:00.00]本字幕由QQ音乐独家AI字幕技术生成\n[01:28.68]嗯\n[01:33.65]啊啊啊',
    ),
  ).toBe('未知');
  expect(detectVocal('', '[00:01.00]我哋喺呢度')).toBe('有词');
  expect(detectVocal('zxx', '')).toBe('纯音乐');
  expect(detectVocal('纯音乐', '')).toBe('纯音乐');
  expect(displayLanguage({ language: '待补充', vocal: '纯音乐' })).toBe('纯音乐');
  expect(displayLanguage({ language: '国语', vocal: '有词' })).toBe('国语');
});

it('migrates old data: pure music tag moves to vocal, title-guessed language resets', () => {
  const legacy = {
    language: '纯音乐',
    lrcRaw: '',
    vocal: undefined,
    languageInferred: false,
  };
  expect(normalizeSongVocal(legacy)).toEqual({
    language: '待补充',
    lrcRaw: '',
    vocal: '纯音乐',
    languageInferred: false,
  });
  const guessed = { language: '日语', lrcRaw: '', languageInferred: true };
  expect(normalizeSongVocal(guessed)).toEqual({
    language: '待补充',
    lrcRaw: '',
    vocal: '未知',
    languageInferred: false,
  });
  const sung = { language: '国语', lrcRaw: '[00:01.00]我们走吧', languageInferred: true };
  expect(normalizeSongVocal(sung)).toEqual({
    language: '国语',
    lrcRaw: '[00:01.00]我们走吧',
    vocal: '有词',
    languageInferred: true,
  });
});

it('recognises translation LRC filenames and strips bilingual translation lines', () => {
  expect(isTranslationLrcName('Aimer - 悲しみ.t.lrc')).toBe(true);
  expect(isTranslationLrcName('Aimer - 悲しみ.LRC')).toBe(false);
  const english = [
    '[00:01.00]I love you and I need you tonight',
    '[00:01.00]我深深地爱着你直到永远永远永远不会改变这份心意',
    '[00:05.00]You are the only one I want',
    '[00:05.00]你是我唯一想要的人直到世界尽头也不放手',
  ].join('\n');
  expect(countTranslationLines(english)).toBe(2);
  expect(detectLanguage('', english)).toEqual({
    language: '英语',
    languageInferred: true,
  });
  expect(stripTranslationLines(english)).not.toContain('深深');

  const japanese = [
    '[00:01.00]君のことを忘れない',
    '[00:01.00]我永远不会忘记关于你的每一件事情',
  ].join('\n');
  expect(countTranslationLines(japanese)).toBe(1);
  expect(detectLanguage('', japanese).language).toBe('日语');

  const sameTimestampChinese = [
    '[00:01.00]当整个世界因为太疲倦而睡去',
    '[00:01.00]我仿佛听到有人为爱欢呼为爱哭泣',
  ].join('\n');
  expect(countTranslationLines(sameTimestampChinese)).toBe(0);
  expect(detectLanguage('', sameTimestampChinese).language).toBe('国语');
});
