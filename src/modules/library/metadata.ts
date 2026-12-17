import type { LanguageTag, MoodTag, VocalTag } from '../../types/music';
export const colors: Record<LanguageTag, string> = {
  国语: 'from-violet-500 to-pink-500',
  日语: 'from-sky-400 to-blue-700',
  英语: 'from-amber-400 to-rose-500',
  粤语: 'from-emerald-400 to-cyan-700',
  待补充: 'from-slate-400 to-indigo-900',
};
export const languages = Object.keys(colors) as LanguageTag[];
export const vocals: VocalTag[] = ['有词', '纯音乐', '未知'];
export const scenes = ['深夜', '专注', '雨天'];
export const moods: MoodTag[] = [
  '治愈',
  '轻快',
  '燃系',
  '怀旧',
  '浪漫',
  '伤感',
  '平静',
  '紧张',
  ...scenes,
];

export function splitTitle(name: string) {
  const parts = /^(.+?)\s+-\s+(.+)$/.exec(name);
  return { title: parts?.[2].trim() || name, artist: parts?.[1].trim() || '未知歌手' };
}
