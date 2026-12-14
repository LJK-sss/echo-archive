const languages = new Map<string, string>();
for (const [name, codes] of Object.entries({
  国语: 'cmn mandarin 国语 普通话',
  粤语: 'yue cantonese 粤语',
  日语: 'ja jpn japanese 日语',
  英语: 'en eng english 英语',
  韩语: 'ko kor korean 韩语',
  法语: 'fr fra fre french 法语',
  西班牙语: 'es spa spanish 西班牙语',
  德语: 'de deu ger german 德语',
  纯音乐: 'zxx',
}))
  for (const code of codes.split(' ')) languages.set(code, name);

export function detectLanguage(tag = '', lyrics = '', title = '') {
  const code = tag.trim().toLowerCase().split(/[-_]/)[0];
  const explicit = languages.get(code);
  if (explicit) return { language: explicit, languageInferred: false };
  const text = lyrics.replace(/\[[^\]]*\]/g, ' ').normalize('NFKC');
  const kana = text.match(/[ぁ-ゖァ-ヺ]/g)?.length ?? 0;
  const hangul = text.match(/[가-힣]/g)?.length ?? 0;
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latin = text.match(/[a-z]/gi)?.length ?? 0;
  const english = new Set(
    text
      .toLowerCase()
      .match(
        /\b(i|you|we|they|it|my|the|is|this|and|to|in|me|of|your|are|be|that|on|with|do|for|can|have|was|a)\b/g,
      ),
  );
  let language = '待补充';
  if (kana >= 6 && kana >= hangul && kana * 5 >= han) language = '日语';
  else if (hangul >= 6 && hangul * 5 >= han) language = '韩语';
  else if (latin > han && english.size >= 3) language = '英语';
  else if ((text.match(/[嘅咗喺唔嚟冇佢哋啲嗰畀睇俾乜嘢]/g)?.length ?? 0) >= 2)
    language = '粤语';
  else if ((han >= 20 && han >= latin) || ['zh', 'zho', 'chi', 'chinese'].includes(code))
    language = '国语';
  else if (/[ぁ-ゖァ-ヺ]/.test(title)) language = '日语';
  else if (/[가-힣]/.test(title)) language = '韩语';
  return { language, languageInferred: language !== '待补充' };
}
