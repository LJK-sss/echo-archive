import type { Song } from '../types/music';
import { genreAliases } from '../modules/library/catalog';
import { parseSceneIntentLocal } from './aiMatcher';
import { preference, useLearning } from '../services/learning';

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
  const negative =
    query.match(/(?:不想听|排除|不要|别|不喜欢)\s*[^，。；、,\s]{1,10}/g) ?? [];
  let positive = query;
  for (const word of negative) positive = positive.replace(word, '');
  const excluded = parseSceneIntentLocal(negative.join(' '));
  const omit = [
    ...excluded.matchedMoods,
    ...excluded.matchedLanguages,
    ...Object.keys(genreAliases).filter((g) =>
      negative.some((x) => genreAliases[g].some((a) => x.includes(a))),
    ),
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
  const genres = Object.keys(genreAliases).filter((g) =>
    genreAliases[g].some((a) => positive.includes(a)),
  );
  for (const g of new Set(songs.flatMap((s) => s.genres ?? [])))
    if (positive.includes(g.toLowerCase()) && !genres.includes(g)) genres.push(g);
  const seed = songs.find(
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
  const results = [];
  const { enabled, plays } = useLearning.getState();
  for (const song of songs) {
    if (song.isDemoBrokenAudio || !song.audioUrl || song.id === seed?.id) continue;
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
    results.push({ song, reason, score });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 10);
}
