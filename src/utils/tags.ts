import { genresOf } from '../modules/library/catalog';
import { moods, scenes } from '../modules/library/metadata';

/**
 * 三维标签各自的归一化表：
 * - 曲风走 catalog 的 genreAliases（genresOf）；
 * - 场景只认场景词表及同义写法；
 * - 心情只认心情词表及同义写法。
 * 不认识的写法原样保留（用户自填词不丢），同时在 rawMoods 里留下归一化前的原值。
 */
const sceneAliases: Record<string, string> = {
  深夜: '深夜',
  夜晚: '深夜',
  晚上: '深夜',
  夜里: '深夜',
  夜间: '深夜',
  熬夜: '深夜',
  失眠: '深夜',
  睡前: '深夜',
  夜: '深夜',
  专注: '专注',
  学习: '专注',
  工作: '专注',
  自习: '专注',
  写代码: '专注',
  编程: '专注',
  看书: '专注',
  复习: '专注',
  冥想: '专注',
  办公: '专注',
  雨天: '雨天',
  下雨: '雨天',
  雨: '雨天',
  雨夜: '雨天',
  雨季: '雨天',
  阴天: '雨天',
  雨声: '雨天',
};

const moodAliases: Record<string, string> = {
  治愈: '治愈',
  温暖: '治愈',
  温柔: '治愈',
  放松: '治愈',
  舒缓: '治愈',
  舒服: '治愈',
  疗愈: '治愈',
  温馨: '治愈',
  轻快: '轻快',
  开心: '轻快',
  快乐: '轻快',
  高兴: '轻快',
  欢快: '轻快',
  元气: '轻快',
  活泼: '轻快',
  阳光: '轻快',
  燃系: '燃系',
  燃: '燃系',
  热血: '燃系',
  激情: '燃系',
  战斗: '燃系',
  振奋: '燃系',
  激动: '燃系',
  励志: '燃系',
  怀旧: '怀旧',
  回忆: '怀旧',
  复古: '怀旧',
  从前: '怀旧',
  童年: '怀旧',
  念旧: '怀旧',
  浪漫: '浪漫',
  恋爱: '浪漫',
  爱情: '浪漫',
  甜蜜: '浪漫',
  心动: '浪漫',
  伤感: '伤感',
  悲伤: '伤感',
  难过: '伤感',
  伤心: '伤感',
  忧伤: '伤感',
  心碎: '伤感',
  失落: '伤感',
  孤独: '伤感',
  寂寞: '伤感',
  平静: '平静',
  安静: '平静',
  宁静: '平静',
  静谧: '平静',
  平和: '平静',
  紧张: '紧张',
  焦虑: '紧张',
  不安: '紧张',
  恐惧: '紧张',
  紧迫: '紧张',
  压抑: '紧张',
};

const canonicalMoods = new Set(moods);

/** 归一化单个场景/心情标签；不认识的自定义词原样返回 */
export function normalizeMoodTag(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (canonicalMoods.has(value)) return value;
  return sceneAliases[value] ?? moodAliases[value] ?? value;
}

/** 归一化一组心情/场景标签，并记录被改写的原值（原样保留自定义词） */
export function normalizeMoods(values: string[] = []) {
  const tags: string[] = [];
  const raw: string[] = [];
  for (const value of values) {
    const original = value.trim();
    if (!original) continue;
    const tag = normalizeMoodTag(original);
    if (!tag) continue;
    if (tag !== original) raw.push(original);
    if (!tags.includes(tag)) tags.push(tag);
  }
  return { tags, raw: [...new Set(raw)] };
}

/** 曲风归一化（保留未识别的原值），原始输入由调用方写入 rawGenres */
export function normalizeGenres(values: string[] = []) {
  return genresOf(values);
}

/** 当前场景词表，用于把场景与心情分开处理 */
export const sceneTags = scenes;
