import { detectEditions, editionCompatible } from './edition.js';
export type Reference = {
  apple?: boolean;
  id: string;
  album?: string;
  year?: number;
  tags: string[];
  basis: string;
};
type Candidate = {
  id: string;
  title: string;
  length?: number;
  'artist-credit'?: { name: string }[];
  releases?: { title: string; date?: string }[];
  tags?: { name: string }[];
};
function norm(s: string) {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, '');
}
export function matchRecording(
  rows: Candidate[],
  title: string,
  artist: string,
  album: string,
  duration: number,
) {
  const hits: Reference[] = [];
  const editions = detectEditions(title, album);
  for (const r of rows) {
    if (
      !/^[a-f0-9-]{36}$/i.test(r.id) ||
      norm(r.title) !== norm(title) ||
      !r['artist-credit']?.some((a) => norm(a.name) === norm(artist))
    )
      continue;
    const release = r.releases?.find(
      (x) => album && album !== '待补充' && norm(x.title) === norm(album),
    );
    const candidateEditions = detectEditions(
      r.title,
      release?.title,
      ...(r.tags?.map((t) => t.name) ?? []),
    );
    if (!editionCompatible(editions, candidateEditions)) continue;
    const timed = !!r.length && duration > 0;
    if (timed && Math.abs(r.length! / 1000 - duration) > 4) continue;
    if (!release && !timed) continue;
    hits.push({
      id: r.id,
      album: release?.title,
      year: Number(release?.date?.slice(0, 4)) || undefined,
      tags: (r.tags ?? []).slice(0, 6).map((t) => t.name.slice(0, 35)),
      basis: [
        '歌名',
        '歌手',
        release ? '专辑' : '',
        timed ? '时长' : '',
        editions.length ? '版本' : '',
      ]
        .filter(Boolean)
        .join('、'),
    });
  }
  return hits.length === 1 ? hits[0] : undefined;
}
let next = 0;
const cache = new Map<string, { time: number; value?: Reference }>();
export async function lookup(
  title: string,
  artist: string,
  album: string,
  duration: number,
) {
  if (!artist || artist === '未知歌手') return;
  const key = JSON.stringify([title, artist, album, duration]);
  const prior = cache.get(key);
  if (prior && Date.now() - prior.time < 86400000) return prior.value;
  const wait = Math.max(0, next - Date.now());
  if (wait > 4500) return;
  next = Date.now() + wait + 1100;
  await new Promise((r) => setTimeout(r, wait));
  const clean = (s: string) => s.replace(/["\\]/g, ' ');
  const args = new URLSearchParams({
    query: 'recording:"' + clean(title) + '" AND artist:"' + clean(artist) + '"',
    fmt: 'json',
    limit: '10',
  });
  let value: Reference | undefined;
  try {
    const response = await fetch('https://musicbrainz.org/ws/2/recording?' + args, {
      headers: {
        'User-Agent': 'EchoArchive/0.1 (https://github.com/LJK-sss/echo-archive)',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw Error();
    value = matchRecording(
      (await response.json()).recordings,
      title,
      artist,
      album,
      duration,
    );
  } catch {
    /* try the secondary catalog below */
  }
  if (!value) value = await apple(title, artist, album, duration);
  if (cache.size >= 500) cache.delete(cache.keys().next().value!);
  cache.set(key, { time: Date.now(), value });
  return value;
}
let nextApple = 0;
type AppleTrack = {
  trackId: number;
  artistName: string;
  trackName: string;
  collectionName: string;
  trackTimeMillis: number;
  releaseDate: string;
  primaryGenreName: string;
};
async function apple(
  title: string,
  artist: string,
  album: string,
  duration: number,
): Promise<Reference | undefined> {
  const wait = Math.max(0, nextApple - Date.now());
  if (wait > 10000) throw Error();
  nextApple = Date.now() + wait + 3100;
  await new Promise((r) => setTimeout(r, wait));
  const response = await fetch(
    'https://itunes.apple.com/search?' +
      new URLSearchParams({ term: artist + ' ' + title, entity: 'song', limit: '15' }),
    { signal: AbortSignal.timeout(4500) },
  );
  if (!response.ok) throw Error();
  const tracks: AppleTrack[] = (await response.json()).results;
  const editions = detectEditions(title, album);
  const hits = tracks.filter(
    (t) =>
      Number.isInteger(t.trackId) &&
      norm(t.trackName) === norm(title) &&
      norm(t.artistName) === norm(artist) &&
      (!duration || Math.abs(duration - t.trackTimeMillis / 1000) <= 4) &&
      editionCompatible(
        editions,
        detectEditions(t.trackName, t.collectionName, t.primaryGenreName),
      ),
  );
  const exact = hits.filter((t) => album && norm(t.collectionName) === norm(album));
  const choices = exact.length ? exact : hits;
  if (choices.length !== 1 || (!duration && !exact.length)) return;
  const t = choices[0];
  return {
    apple: true,
    id: String(t.trackId),
    basis: [
      '歌名',
      '歌手',
      exact.length ? '专辑' : '',
      duration ? '时长' : '',
      editions.length ? '版本' : '',
    ]
      .filter(Boolean)
      .join('、'),
    album: t.collectionName,
    year: Number(t.releaseDate?.slice(0, 4)) || undefined,
    tags: [t.primaryGenreName].filter(Boolean),
  };
}
