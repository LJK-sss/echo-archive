import { accessArchivedAudio } from '../utils/archivedAudio';
import { normalizeMood, normalizeLanguage } from '../utils/djIntent';
import { requestAI, useAI } from './intelligence';
import { archiveStorage } from './archiveStorage';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useMusicStore } from '../store/useMusicStore';
import { moods } from '../modules/library/metadata';
import { genresOf } from '../modules/library/catalog';
import { detectVocal, knownLanguage, resolveLanguageSuggestion } from '../utils/language';
import { detectEditions } from '../utils/edition';
import type { Song } from '../types/music';
import { inspectSong } from './mood';
import { rankMoods, topTags } from '../utils/mood';
import { features, train, biasFor, useLearning, f1, type Example } from './learning';

export const labels = {
  language: '语种',
  genres: '曲风',
  moods: '情绪',
  artist: '歌手',
  album: '专辑',
  year: '年份',
  vocal: '人声',
};
export type Key = keyof typeof labels;
export const keys = Object.keys(labels) as Key[];
type Patch = Partial<
  Pick<
    Song,
    | Key
    | 'moodOrigin'
    | 'autoMoods'
    | 'languageInferred'
    | 'moodSuggestion'
    | 'rawGenres'
    | 'genresOrigin'
    | 'rawMoods'
  >
>;
export type Row = {
  reference?: import('../utils/recording').Reference;
  lookupState?: string;
  web?: boolean;
  id: string;
  title: string;
  group: number;
  original: Patch;
  result?: Patch;
  file?: Patch;
  local?: Record<string, number>;
  mixed?: Record<string, number>;
  inputs?: string[];
  cached?: boolean;
  error?: boolean;
  failure?: string;
  truth?: string[];
  applied?: Patch;
  before?: Patch;
  example?: Example;
  ms?: number;
};
interface Job {
  refresh?: boolean;
  network?: boolean;
  batch: string;
  rows: Row[];
  fields: Key[];
  weak: boolean;
  running: boolean;
  attempts: number;
}
export const useJob = create<Job>()(
  persist<Job>(
    () => ({
      batch: '',
      rows: [],
      fields: keys,
      weak: false,
      running: false,
      attempts: 0,
    }),
    {
      name: 'echo-organize-v1',
      storage: archiveStorage<Job>('rows'),
      partialize: (s) => ({ ...s, running: false }),
    },
  ),
);
export const get = useJob.getState;
export const set = useJob.setState;
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function split(songs: Song[]): Row[] {
  const ids = [
    ...new Set(songs.map((s) => (s.artist + s.title).toLowerCase().replace(/\s/g, ''))),
  ];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const n = ids.length >= 3 ? Math.max(1, Math.round(ids.length * 0.15)) : 0;
  return songs.map((s) => {
    const i = ids.indexOf((s.artist + s.title).toLowerCase().replace(/\s/g, ''));
    return {
      id: s.id,
      title: s.title,
      original: {
        ...Object.fromEntries(keys.map((k) => [k, s[k]])),
        moodOrigin: s.moodOrigin,
        rawGenres: s.rawGenres,
        genresOrigin: s.genresOrigin,
        rawMoods: s.rawMoods,
      },
      group: i < n ? 2 : i < 2 * n ? 1 : 0,
    };
  });
}
export function sanitize(data: Record<string, unknown>, fields: Key[]) {
  const patch: Patch = {};
  for (const k of fields) {
    const v = data[k];
    if (k === 'year') {
      if (
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v >= 1000 &&
        v <= new Date().getFullYear()
      )
        patch.year = v;
    } else if (k === 'vocal') {
      if (v === '有词' || v === '纯音乐') patch.vocal = v;
    } else if (k === 'moods' || k === 'genres') {
      if (!Array.isArray(v) && typeof v !== 'string') continue;
      const list = [
        ...new Set<string>(
          (Array.isArray(v) ? v : [v])
            .filter((t) => typeof t === 'string' && t.trim() && t.length < 35)
            .map((t) => t.trim()),
        ),
      ];
      const result =
        k === 'moods'
          ? list.map(normalizeMood).filter((t) => moods.includes(t))
          : genresOf(list);
      if (result.length) patch[k] = result.slice(0, 3);
    } else if (
      typeof v === 'string' &&
      v.trim() &&
      v.length < 120 &&
      !['未知', '待补充', '未知歌手'].includes(v.trim())
    )
      patch[k] = k === 'language' ? normalizeLanguage(v.trim()) : v.trim();
  }
  return patch;
}
class OrganizeFailure extends Error {}
export function needsCatalog(song: Song, fields: Key[], file: Patch) {
  return fields.some((k) => {
    if (
      k === 'moods' ||
      k === 'vocal' ||
      k === 'language' ||
      (k === 'genres' && song.genresOrigin === 'manual')
    )
      return false;
    const value = song[k];
    if (!value || ['', '未知歌手', '待补充', '本地导入'].includes(String(value)))
      return true;
    return !!file[k] && !!String(file[k]) && !same(value, file[k]);
  });
}
type Stored = { signature: string; expires: number; response: Record<string, unknown> };
async function signatureFor(body: string, provider: string) {
  if (!globalThis.crypto?.subtle || !provider) return '';
  const bytes = new TextEncoder().encode(JSON.stringify([provider, body]));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).join('.');
}
async function analyze(song: Song, fields: Key[], provider: string) {
  const start = performance.now();
  const { text, audio, clean, embedded: e } = await inspectSong(song);
  const editions = detectEditions(song.title, song.album);
  const a = rankMoods(text, audio);
  const file: Patch = {
    artist: e.artist,
    album: e.album,
    year: e.year,
    genres: genresOf(e.rawGenres),
    ...(editions.includes('instrumental') ? {} : { language: knownLanguage(e.language) }),
    vocal: detectVocal(e.language, clean, editions),
  };

  const network =
    !!get().network &&
    useAI.getState().catalog !== false &&
    needsCatalog(song, fields, file);
  const body = JSON.stringify({
    fields,
    network,
    duration: song.durationSec,
    title: song.title.slice(0, 120),
    artist: song.artist.slice(0, 120),
    album: song.album.slice(0, 120),
    lyrics: clean.slice(0, 600),
    features: audio ? a.evidence[0].slice(0, 100) : '',
  });
  const key = 'organize:v1:' + song.id;
  const signature = await signatureFor(body, provider);
  const stored =
    signature && !get().refresh
      ? await accessArchivedAudio<Stored | undefined>('readonly', (s) =>
          s.get(key),
        ).catch(() => undefined)
      : undefined;
  const hit =
    stored && stored.signature === signature && stored.expires > Date.now()
      ? stored.response
      : undefined;
  async function load() {
    const response = await requestAI('/api/organize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(48000),
      body,
    });
    if (response.status === 429)
      cooldown =
        Date.now() +
        Math.min(
          120000,
          Math.max(5000, Number(response.headers.get('Retry-After')) * 1000 || 5000),
        );
    if ([401, 503].includes(response.status)) {
      stop = true;
      const reason = await response.json().catch(() => null);
      throw new OrganizeFailure(
        response.status === 401
          ? '体验码未通过'
          : reason?.code === 'MODEL_AUTH_FAILED'
            ? '模型密钥验证失败，请更新服务端密钥后重试'
            : '模型服务不可用，请检查配置',
      );
    }
    if (!response.ok)
      throw new OrganizeFailure(
        response.status === 429
          ? '请求过于频繁'
          : response.status === 401
            ? '体验码未通过'
            : '服务返回 HTTP ' + response.status,
      );
    return response.json();
  }
  const raw = hit ?? (await load());
  const data = network ? raw.suggestions : raw;
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new OrganizeFailure('返回格式异常');
  const result = sanitize(data, fields);
  if (!Object.keys(result).length) throw new OrganizeFailure('没有可用的字段建议');
  if (result.language === '纯音乐' && fields.includes('vocal')) {
    if (detectVocal(e.language, clean, editions) === '纯音乐') result.vocal = '纯音乐';
  }
  if (result.language) {
    const language = resolveLanguageSuggestion(
      result.language,
      clean,
      e.language,
      editions,
    );
    if (language) result.language = language;
    else delete result.language;
  }
  if (result.vocal && result.vocal !== detectVocal(e.language, clean, editions))
    delete result.vocal;

  if (!hit && signature && !raw.unavailable && Object.keys(result).length) {
    await accessArchivedAudio('readwrite', (s) =>
      s.put({ signature, response: raw, expires: Date.now() + 7 * 86400000 }, key),
    ).catch(() => undefined);
  }
  return {
    result,
    reference: raw.reference,
    web: raw.web,
    cached: !!hit,
    lookupState: network
      ? raw.unavailable
        ? '目录暂不可用'
        : raw.reference
          ? '目录匹配'
          : editions.length
            ? '未找到同版本目录'
            : '未找到唯一版本'
      : undefined,
    file,
    inputs: features({ ...song, bpm: song.bpm || audio?.bpm }, a.tags),
    local: a.scores,
    mixed: rankMoods(text, audio, result.moods).scores,
    ms: Math.round(performance.now() - start),
  };
}
let cooldown = 0;
let stop = false;
export function stopAfterCurrent() {
  stop = true;
}
export async function run(retry: boolean, provider = '') {
  if (get().running) return;
  stop = false;
  set({ running: true });
  try {
    const waiting = get().rows.filter((r) => !r.result && !!r.error === retry);
    let cursor = 0;
    async function lane(firstOnly = false) {
      while (cursor < waiting.length) {
        const row = waiting[cursor++];
        while (!stop && Date.now() < cooldown)
          await new Promise((resolve) => setTimeout(resolve, 250));
        if (stop) break;
        const song = useMusicStore.getState().songs.find((s) => s.id === row.id);
        let patch: Partial<Row> = { error: true, failure: '歌曲已移出曲库' };
        if (song) {
          set({ attempts: get().attempts + 1 });
          try {
            patch = {
              ...(await analyze(song, get().fields, provider)),
              error: false,
              failure: undefined,
            };
          } catch (err) {
            patch.failure =
              err instanceof OrganizeFailure
                ? err.message
                : err instanceof Error && err.name === 'TimeoutError'
                  ? '请求超时'
                  : err instanceof SyntaxError
                    ? '返回格式异常'
                    : '读取或请求失败';
          }
        }
        set({ rows: get().rows.map((r) => (r.id === row.id ? { ...r, ...patch } : r)) });
        if (firstOnly) return;
      }
    }
    await lane(true);
    if (!stop) await Promise.all([lane(), lane(), lane()]);
  } finally {
    set({ running: false });
  }
}
export function predict(
  scores: Record<string, number> = {},
  bias: Record<string, number> = {},
) {
  const m = new Map(Object.entries(scores));
  for (const [tag, b] of Object.entries(bias)) m.set(tag, (m.get(tag) || 0) + b);
  return topTags(m);
}
export function example(
  r: Row,
  actual: string[],
  weight: number,
  batch: string,
): Example {
  const baseline = predict(r.local),
    hybrid = predict(r.mixed);
  return {
    id: r.id,
    batch,
    weight,
    features: r.inputs!,
    actual,
    positive: actual,
    negative: [...new Set([...baseline, ...hybrid, ...(r.result?.moods ?? [])])].filter(
      (t) => !actual.includes(t),
    ),
    baseline,
    hybrid,
    prediction: hybrid,
    blind: false,
    at: Date.now(),
  };
}
export function report(rows: Row[], weak: boolean, group: number) {
  const samples = rows.flatMap((r) =>
    r.group
      ? []
      : r.example
        ? [r.example]
        : weak && r.result?.moods
          ? [example(r, r.result.moods, 0.1, '')]
          : [],
  );
  const model = train(samples);
  const test = rows.filter(
    (r) => r.group === group && r.truth?.length && r.result?.moods,
  );
  const metrics = ['本地', '本地 + 模型', '本地 + 偏好', '模型混合 + 偏好'].map(
    (label, i) => {
      const scores = test.map((r) =>
        f1(
          predict(i % 2 ? r.mixed : r.local, i >= 2 ? biasFor(model, r.inputs!) : {}),
          r.truth!,
        ),
      );
      return {
        label,
        f1: scores.reduce((a, b) => a + b, 0) / (scores.length || 1),
        change: scores.filter((v) => v < 1).length / (scores.length || 1),
      };
    },
  );
  return { count: test.length, trained: samples.length, metrics };
}
export function trusted(r: Row, k: Key) {
  const value = r.result?.[k];
  if (!value) return false;
  if (k === 'genres' && r.original.genresOrigin === 'manual') return false;
  if (k === 'album' && r.reference?.album && r.reference.album !== value) return false;
  if (k === 'year' && r.reference?.year && r.reference.year !== value) return false;
  if (k === 'moods') return false;
  if (k === 'vocal')
    return (
      (!r.original.vocal || r.original.vocal === '未知') && same(value, r.file?.vocal)
    );
  return (
    (!r.original[k] ||
      ['待补充', '未知歌手', '本地导入', ''].includes(String(r.original[k]))) &&
    same(value, r.file?.[k])
  );
}
export function apply(id?: string, choice?: Patch, undo = false, trainBatch = false) {
  const job = get(),
    store = useMusicStore.getState(),
    learning = useLearning.getState();
  let examples = learning.examples,
    count = 0;
  const updated = new Map<string, Song>();
  const rows = job.rows.map((r) => {
    if ((id && r.id !== id) || !r.result || r.group || !!r.applied !== undo) return r;
    const s = store.songs.find((s) => s.id === r.id);
    if (!s || s.title !== r.title) return r;
    if (
      trainBatch &&
      (!r.result.moods || (s.moods.length && !s.autoMoods) || s.autoMoods === false)
    )
      return r;
    const patch: Patch = trainBatch
      ? { moods: r.result.moods }
      : undo
        ? { ...r.before! }
        : (choice ??
          Object.fromEntries(
            keys.filter((k) => trusted(r, k)).map((k) => [k, r.result?.[k]]),
          ));
    if (!undo && !trainBatch && patch.genres) {
      patch.rawGenres = patch.genres;
      patch.genresOrigin = 'model';
    }
    const names = Object.keys(undo ? r.applied! : patch) as (keyof Patch)[];
    if (
      !names.length ||
      names.some((k) => !same(s[k], (undo ? r.applied : r.original)?.[k]))
    )
      return r;
    let ex: Example | undefined;
    if (!undo && patch.moods && s.moodOrigin !== r.original.moodOrigin) return r;
    if (!undo && patch.moods) {
      patch.moodOrigin = !id
        ? 'batch'
        : same(patch.moods, r.result.moods)
          ? 'accept'
          : 'edit';
      patch.autoMoods = false;
      patch.moodSuggestion = null;
      if (learning.enabled) {
        ex = example(
          r,
          patch.moods,
          !id ? (r.reference ? 0.4 : 0.3) : same(patch.moods, r.result.moods) ? 0.6 : 0.9,
          job.batch,
        );
        ex.source = patch.moodOrigin;
        examples = [...examples, ex];
      }
    }
    if (!undo && (patch.language || patch.vocal)) patch.languageInferred = false;
    if (undo) examples = examples.filter((e) => e.batch !== job.batch || e.id !== r.id);
    const next = { ...s, ...patch };
    // Restore optional fields omitted by JSON serialization.
    if (undo)
      for (const key of Object.keys(r.applied!) as (keyof Patch)[])
        if (patch[key] === undefined) delete next[key];
    updated.set(s.id, next);
    count++;
    return {
      ...r,
      example: ex,
      applied: undo ? undefined : patch,
      before: undo
        ? undefined
        : Object.fromEntries(Object.keys(patch).map((k) => [k, s[k as keyof Patch]])),
    };
  });
  if (count) {
    const songs = store.songs.map((s) => updated.get(s.id) ?? s);
    set({ rows });
    useMusicStore.setState({
      songs,
      currentSong: songs.find((s) => s.id === store.currentSongId) ?? null,
    });
    useLearning.setState({ examples: examples.slice(-500) });
  }
  return count;
}
