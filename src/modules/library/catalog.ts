import type { Song } from '../../types/music';
import { formatDisplayTime } from '../../utils/lrc.js';
import { displayLanguage } from '../../utils/language.js';
export const genreAliases: Record<string, string[]> = {
  流行: ['pop', '流行', '流行乐'],
  摇滚: ['rock', '摇滚'],
  'R&B': ['r&b', 'rnb', 'r and b', 'rhythm and blues', '节奏布鲁斯'],
  蓝调: ['blues', '蓝调', '布鲁斯'],
  爵士: ['jazz', '爵士'],
  古典: ['classical', '古典'],
  电子: ['electronic', 'edm', '电子'],
  嘻哈: ['hip hop', 'hip-hop', 'rap', '嘻哈'],
  民谣: ['folk', '民谣'],
  独立: ['indie', '独立'],
  配乐: ['soundtrack', 'ost', '配乐'],
  乡村: ['country', '乡村'],
};
export function genresOf(values: string[] = []) {
  return [
    ...new Set(
      values
        .flatMap((v) => v.split(/[,，;；、/]/))
        .map((s) => s.trim())
        .filter(Boolean)
        .map(
          (s) =>
            Object.keys(genreAliases).find((k) =>
              genreAliases[k].includes(s.toLowerCase()),
            ) ?? s,
        ),
    ),
  ];
}
export const columns: Record<string, (s: Song) => string> = {
  歌手: (s) => s.artist,
  专辑: (s) => s.album,
  语种: (s) => displayLanguage(s),
  人声: (s) => s.vocal ?? '未知',
  曲风: (s) => s.genres?.join(' · ') || '—',
  情绪标签: (s) => s.moods.join(' · ') || '—',
  年份: (s) => String(s.year || '—'),
  BPM: (s) => String(s.bpm || '—'),
  播放次数: (s) => String(s.playCount),
  复核状态: (s) => (s.lyricsStatus === 'reviewed' ? '已复核' : '待复核'),
  时长: (s) => formatDisplayTime(s.durationSec),
};
export const defaults = ['歌手', '专辑', '时长'];
export function readColumns() {
  try {
    const saved = JSON.parse(localStorage.getItem('echo-columns') || 'null');
    if (Array.isArray(saved))
      return Object.keys(columns).filter((key) => saved.includes(key));
  } catch {
    return defaults;
  }
  return localStorage.getItem('echo-show-review') === 'true'
    ? [...defaults, '复核状态']
    : defaults;
}
