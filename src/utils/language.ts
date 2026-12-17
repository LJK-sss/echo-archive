import type { VocalTag } from '../types/music';

const languages = new Map<string, string>();
for (const [name, codes] of Object.entries({
  国语: 'cmn mandarin 国语 普通话 中文',
  粤语: 'yue cantonese 粤语',
  日语: 'ja jpn japanese 日语 日文',
  英语: 'en eng english 英语 英文',
  韩语: 'ko kor korean 韩语 韩文',
  法语: 'fr fra fre french 法语',
  西班牙语: 'es spa spanish 西班牙语',
  德语: 'de deu ger german 德语',
}))
  for (const code of codes.split(' ')) languages.set(code, name);

/** 无语义的语气词，不能当作语种证据 */
const INTERJECTIONS = /[嗯啊哦呃嘿啦哈呜呀喔哟呐哼哎欸噢]/g;

/** 把文件标签里的语种代码（如 zxx、eng、中文）规范化；无法识别返回 undefined */
export function knownLanguage(tag = '') {
  return languages.get(tag.trim().toLowerCase().split(/[-_]/)[0]);
}

/** 字幕组、制作名单等说明行不是歌词证据 */
const CREDIT_LINE =
  /字幕|作词|作曲|编曲|制作人|混音|母带|原唱|翻唱|翻自|未经许可|请欣赏|纯音乐|♪/;

function lyricText(lyrics = '') {
  return lyrics
    .normalize('NFKC')
    .split(/\r?\n/)
    .map((line) => line.replace(/\[[^\]]*\]/g, ' '))
    .filter((line) => !CREDIT_LINE.test(line))
    .join(' ')
    .replace(INTERJECTIONS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasLyricText(lyrics = '') {
  return lyricText(lyrics).length >= 2;
}

/** 文件标签是否明确标注为无词/器乐（ID3 的 zxx 或中文“纯音乐”） */
export function isInstrumentalTag(tag = '') {
  const raw = tag.trim().toLowerCase();
  return raw === '纯音乐' || raw.split(/[-_]/)[0] === 'zxx';
}

/** 有无人声维度：只认文件明确标签或有效歌词文本，其余一律“未知” */
export function detectVocal(tag = '', lyrics = ''): VocalTag {
  if (isInstrumentalTag(tag)) return '纯音乐';
  return hasLyricText(lyrics) ? '有词' : '未知';
}

/** 展示用名称：纯音乐不再占用语种字段 */
export function displayLanguage(song: { language: string; vocal?: VocalTag }) {
  return song.vocal === '纯音乐' ? '纯音乐' : song.language || '待补充';
}

/**
 * 旧数据迁移到两维：language 里的“纯音乐”移到 vocal；
 * 没有歌词却靠标题猜出的语种（languageInferred）回到“待补充”。
 */
export function normalizeSongVocal<
  T extends {
    language: string;
    lrcRaw?: string;
    vocal?: VocalTag;
    languageInferred?: boolean;
  },
>(song: T): T & { vocal: VocalTag } {
  const lyrics = song.lrcRaw ?? '';
  if (song.language === '纯音乐') {
    return { ...song, language: '待补充', vocal: '纯音乐' as const };
  }
  const vocal = song.vocal ?? detectVocal('', lyrics);
  if (song.languageInferred && !hasLyricText(lyrics)) {
    return { ...song, vocal, language: '待补充', languageInferred: false };
  }
  return { ...song, vocal };
}

export function detectLanguage(tag = '', lyrics = '') {
  const explicit = knownLanguage(tag);
  if (explicit) return { language: explicit, languageInferred: false };
  if (isInstrumentalTag(tag)) return { language: '待补充', languageInferred: false };
  const text = lyricText(lyrics);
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
  else if (
    (han >= 20 && han >= latin) ||
    ['zh', 'zho', 'chi', 'chinese'].includes(tag.toLowerCase().split(/[-_]/)[0])
  )
    language = '国语';
  return { language, languageInferred: language !== '待补充' };
}

/**
 * 模型给出的语种是否可采信：必须已有歌词文本或文件语种标签作为依据。
 * 没有 LRC 不等于纯音乐，也不凭歌名/歌手猜语种，一律留空待补充。
 */
export function resolveLanguageSuggestion(
  suggested: string | undefined,
  lyrics: string,
  fileTag: string | undefined,
) {
  if (!suggested || isInstrumentalTag(suggested)) return undefined;
  if (hasLyricText(lyrics) || knownLanguage(fileTag)) return suggested;
  return undefined;
}
