import type { Song } from '../types/music';
import { genreAliases } from '../modules/library/catalog';
import { parseSceneIntentLocal } from './aiMatcher';
import { preference, useLearning } from '../services/learning';

// Match longer aliases first so "Rhythm and Blues" never also selects Blues.
const aliases = new Map(
  Object.entries(genreAliases).flatMap(([genre, names]) =>
    names.map((name) => [name, genre] as const),
  ),
);
const genrePattern = new RegExp(
  [...aliases.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => (/[a-z]/.test(name) ? '(?<![a-z])' + name + '(?![a-z])' : name))
    .join('|'),
  'g',
);
function queryGenres(text: string) {
  return [...new Set((text.match(genrePattern) ?? []).map((name) => aliases.get(name)!))];
}

function languageOf(song: Song) {
  return song.vocal === '纯音乐' ? '纯音乐' : song.language;
}
function vector(s: Song) {
  return new Set(
    [
      s.artist,
      languageOf(s),
      ...s.moods,
      ...(s.genres ?? []),
      ...(s.year ? [Math.floor(s.year / 10) * 10 + '年代'] : []),
    ].filter((v) => !['待补充', '未知歌手'].includes(v)),
  );
}
function similarity(a: Set<string>, b: Set<string>) {
  return [...a].filter((k) => b.has(k)).length / Math.sqrt(Math.max(1, a.size * b.size));
}
export function retrieve(prompt: string, songs: Song[]) {
  const query = prompt.toLowerCase().trim();
  if (!query) return [];
  const exactTitle = songs.some(
    (s) => s.title.toLowerCase() === query && s.audioUrl && !s.isDemoBrokenAudio,
  );
  const negative = exactTitle
    ? []
    : (query.match(
        /(?:不想听|排除|不要|别|不喜欢)\s*(?:rhythm and blues|r and b|hip hop|[^，。；、,\s]+)/g,
      ) ?? []);
  let positive = query;
  for (const word of negative) positive = positive.replace(word, '');
  const excluded = parseSceneIntentLocal(negative.join(' '));
  const omit = [
    ...excluded.matchedMoods,
    ...excluded.matchedLanguages,
    ...queryGenres(negative.join(' ')),
  ];
  const intent = parseSceneIntentLocal(positive);
  const knownLanguages = new Set(songs.map((s) => s.language));
  for (const lang of knownLanguages)
    if (lang !== '待补充' && positive.includes(lang.toLowerCase()))
      intent.matchedLanguages.push(lang);
  const custom = [...new Set(songs.flatMap((s) => s.moods))].filter((tag) =>
    positive.includes(tag.toLowerCase()),
  );
  const years = (positive.match(/(?:19|20)\d{2}/g) ?? []).map(Number);
  const genres = queryGenres(positive);
  for (const g of new Set(songs.flatMap((s) => s.genres ?? [])))
    if (
      !Object.prototype.hasOwnProperty.call(genreAliases, g) &&
      positive.includes(g.toLowerCase()) &&
      !genres.includes(g)
    )
      genres.push(g);
  const seed = exactTitle
    ? undefined
    : songs.find(
        (s) => positive.includes(s.title.toLowerCase()) && /类似|像|相似/.test(positive),
      );
  const wanted = new Set([
    ...intent.matchedMoods,
    ...custom,
    ...genres,
    ...(seed ? vector(seed) : []),
  ]);
  const artists = songs
    .filter((s) => s.artist !== '未知歌手' && positive.includes(s.artist.toLowerCase()))
    .map((s) => s.artist);
  const terms = positive.split(/[，。\s,]+/).filter(Boolean);
  const focus = intent.matchedMoods.includes('专注');
  const alternatives: { song: Song; reason: string; score: number; detail?: string }[] =
    [];
  const results = [];
  const { enabled, plays } = useLearning.getState();
  for (const song of songs) {
    if (song.isDemoBrokenAudio || !song.audioUrl || song.id === seed?.id) continue;
    if (exactTitle) {
      if (song.title.toLowerCase() === query)
        results.push({
          song,
          reason: [song.artist, languageOf(song)].join(' · '),
          score: 4,
        });
      continue;
    }
    const tags = vector(song);
    if (
      omit.some((t) => tags.has(t)) ||
      negative.some((x) => [...tags, song.title].some((t) => x.includes(t.toLowerCase())))
    )
      continue;
    if (
      years.length &&
      (!song.year || song.year < Math.min(...years) || song.year > Math.max(...years))
    )
      continue;
    if (
      intent.matchedLanguages.length &&
      !intent.matchedLanguages.includes(languageOf(song))
    )
      continue;
    if (genres.length && !genres.some((g) => song.genres?.includes(g))) continue;
    if (artists.length && !artists.includes(song.artist)) continue;
    const matches = [...wanted].filter((t) => tags.has(t));
    if (focus && !song.moods.includes('专注')) {
      const clues = [
        song.moods.includes('平静') ? '平静' : '',
        song.vocal === '纯音乐' ? '纯音乐' : '',
      ].filter(Boolean);
      if (clues.length && !song.moods.some((m) => ['燃系', '紧张'].includes(m))) {
        alternatives.push({
          song,
          score: clues.length,
          reason: ['相近推荐', ...clues, song.artist].join(' · '),
        });
      }
      continue;
    }
    const direct =
      positive.includes(song.title.toLowerCase()) ||
      terms.some((term) =>
        [song.title, song.artist, song.album, ...tags].some((t) =>
          t.toLowerCase().includes(term),
        ),
      );

    const similarityScore = similarity(tags, wanted);
    if (
      !direct &&
      !matches.length &&
      !years.length &&
      !artists.length &&
      !intent.matchedLanguages.length &&
      !negative.length
    )
      continue;
    const reason = [
      ...new Set([
        ...matches,
        song.artist,
        languageOf(song),
        ...(song.year ? [String(song.year)] : []),
      ]),
    ].join(' · ');
    const bias = preference(song, song.moods);
    const score =
      (direct ? 4 : 0) +
      similarityScore * 5 +
      (enabled ? Math.min(0.35, (plays?.[song.id] ?? 0) * 0.07) : 0) +
      matches.reduce((n, t) => n + (bias[t] ?? 0) * 0.2, 0);
    const detail = [
      direct ? '命中搜索词' : '',
      matches.length ? '命中标签 · ' + matches.join('、') : '',
      years.length ? '年份符合' : '',
      artists.length ? '歌手符合' : '',
      intent.matchedLanguages.length ? '语种符合' : '',
      negative.length ? '已应用排除条件' : '',
      enabled && plays?.[song.id] ? '收听记录参与排序' : '',
      matches.some((t) => bias[t]) ? '个人偏好参与排序' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    results.push({ song, reason, score, detail });
  }
  return (results.length ? results : alternatives)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}
