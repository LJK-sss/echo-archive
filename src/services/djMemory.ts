import { resetVectors } from './semantic';
import { parseIntent, describe, type Plan } from '../utils/djIntent';
import { preference, useLearning } from './learning';
import type { Song } from '../types/music';
const storage = 'echo-dj-intents-v1';
const norm = (s: string) =>
  s
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[。？！!?]+$/, '');
type Entry = { text: string; plan: Plan };
export function read(): Entry[] {
  try {
    const rows = JSON.parse(localStorage.getItem(storage) ?? '[]');
    return rows
      .filter((r: Entry) => typeof r?.text === 'string')
      .slice(0, 100)
      .map((r: Entry) => ({ text: r.text, plan: parseIntent(r.plan) }));
  } catch {
    return [];
  }
}
function write(entries: Entry[]) {
  try {
    if (entries.length)
      localStorage.setItem(storage, JSON.stringify(entries.slice(0, 100)));
    else localStorage.removeItem(storage);
    return true;
  } catch {
    return false;
  }
}
export function remember(text: string, plan: Plan) {
  return write([
    { text: norm(text), plan },
    ...read().filter((r) => r.text !== norm(text)),
  ]);
}
export function clearMemory() {
  resetVectors();
  return write([]);
}
// 只允许省略礼貌语、量词等外壳；不丢弃任何未识别修饰语或否定。
function core(text: string, scene: string) {
  const key = norm(scene);
  if (key.length < 2 || !text.includes(key)) return false;
  return !text
    .replace(key, '')
    .replace(
      /请|帮我|给我|我想听|我想|我在|我|推荐|来点|来些|一些|适合|的时候|时候|时|听|的|歌曲|音乐|歌|吧|谢谢|[，, ]/g,
      '',
    );
}
export function recall(text: string) {
  const q = norm(text),
    rows = read();
  const exact = rows.find((r) => r.text === q);
  if (exact) return exact.plan;
  const similar = rows.filter(
    ({ text, plan: p }) =>
      p.moods.length &&
      describe(p) === p.moods.join(' · ') &&
      core(text, p.scene) &&
      core(q, p.scene),
  );
  if (
    similar.length >= 2 &&
    similar.every((r) => describe(r.plan) === describe(similar[0].plan))
  )
    return similar[0].plan;
}
export function findSongs(p: Plan, songs: Song[]) {
  const { enabled, plays } = useLearning.getState();
  const results: { song: Song; reason: string; score: number; detail?: string }[] = [],
    fallback: typeof results = [];
  for (const song of songs) {
    if (!song.audioUrl || song.isDemoBrokenAudio) continue;
    const language = song.vocal === '纯音乐' ? '纯音乐' : song.language;
    const artists = [song.artist, ...song.artist.split(/[、,，;；/]/)].map(norm);
    const tags = [
      ...artists,
      song.title,
      language,
      song.vocal ?? '',
      ...song.moods,
      ...(song.genres ?? []),
    ].map(norm);
    if (
      p.exclude.some((t) => tags.includes(norm(t))) ||
      (p.vocal && p.vocal !== song.vocal && p.vocal !== language) ||
      (p.languages.length && !p.languages.includes(language)) ||
      (p.artists.length && !p.artists.some((a) => artists.includes(norm(a)))) ||
      (p.titles.length && !p.titles.some((t) => norm(song.title) === norm(t))) ||
      (p.genres.length && !p.genres.some((g) => song.genres?.includes(g))) ||
      (p.from && (!song.year || song.year < p.from)) ||
      (p.to && (!song.year || song.year > p.to))
    )
      continue;
    const matches = p.moods.filter((t) => song.moods.includes(t));
    const near = p.moods.length && !matches.length;
    if (
      near &&
      (!p.moods.includes('专注') ||
        (!song.moods.includes('平静') && language !== '纯音乐') ||
        song.moods.some((t) => ['燃系', '紧张'].includes(t)))
    )
      continue;
    const bias = enabled ? preference(song, song.moods) : {};
    const score =
      matches.reduce(
        (a, t) => a + 1 + 1 / (1 + p.moods.indexOf(t)) + (bias[t] ?? 0) * 0.2,
        0,
      ) + (enabled ? Math.min(0.35, (plays?.[song.id] ?? 0) * 0.07) : 0);
    const reason = [
      near ? '相近推荐' : '',
      ...matches,
      song.artist,
      language,
      ...p.genres.filter((g) => song.genres?.includes(g)),
      song.year,
    ]
      .filter(Boolean)
      .join(' · ');
    const detail = [
      near ? '未命中专注，按平静或纯音乐放宽匹配' : '',
      matches.length ? '命中情绪 · ' + matches.join('、') : '',
      p.genres.length ? '曲风符合' : '',
      p.languages.length ? '语种符合' : '',
      p.vocal ? '人声符合' : '',
      p.artists.length ? '歌手符合' : '',
      p.titles.length ? '歌名符合' : '',
      p.from || p.to ? '年份符合' : '',
      p.exclude.length ? '已应用排除条件' : '',
      enabled && plays?.[song.id] ? '收听记录参与排序' : '',
      matches.some((t) => bias[t]) ? '个人偏好参与排序' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    (near ? fallback : results).push({ song, score, reason, detail });
  }
  return (results.length ? results : fallback)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}
