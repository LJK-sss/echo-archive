import {
  MOCK_SONGS,
  PLAYLIST_SHORTCUTS,
  type PlaylistShortcutOption,
} from '../data/mockSongs';
import type { Song } from '../types/music';
import { useMusicStore } from '../store/useMusicStore';
import { accessArchivedAudio } from '../utils/archivedAudio';
import { flushStorage } from './archiveStorage';
import { useLearning, type Example } from './learning';

type Asset = { key: string; size: number; type: string };
type Manifest = {
  format: 'EchoArchive-1';
  songs: Song[];
  playlists: PlaylistShortcutOption[];
  examples: Example[];
  assets: Asset[];
};
const builtins = new Map(MOCK_SONGS.map((s) => [s.id, s]));
const invalid = () => new Error('备份格式无效或文件不完整');
const limit = 64 * 1024 * 1024;
const get = (key: string) =>
  accessArchivedAudio<Blob | undefined>('readonly', (s) => s.get(key));
function cleanSong(s: Song): Song {
  const base = builtins.get(s.id);
  return {
    id: s.id,
    title: s.title,
    artist: s.artist,
    album: s.album,
    year: s.year,
    language: s.language,
    languageInferred: s.languageInferred,
    vocal: s.vocal,
    moods: s.moods,
    rawMoods: s.rawMoods,
    autoMoods: s.autoMoods,
    moodOrigin: s.moodOrigin,
    genres: s.genres,
    rawGenres: s.rawGenres,
    genresOrigin: s.genresOrigin,
    bpm: s.bpm,
    durationSec: s.durationSec,
    lrcRaw: s.lrcRaw,
    alignedLrcRaw: s.alignedLrcRaw,
    lyricsStatus: s.lyricsStatus,
    playCount: s.playCount,
    note: s.note,
    coverGradient: base?.coverGradient ?? 'from-indigo-500 to-slate-800',
    aura: base?.aura ?? {
      accent: '#818cf8',
      c1: '#312e81',
      c2: '#134e4a',
      c3: '#1e293b',
    },
    audioUrl: base?.audioUrl ?? '',
    isDemoBrokenAudio: base?.isDemoBrokenAudio,
    hasArchivedAudio: !base,
    isLocalBlob: !base,
  };
}
export async function pack(
  audio: boolean,
  progress: (done: number, total: number) => void,
) {
  await flushStorage();
  const { songs, playlists } = useMusicStore.getState();
  const data: Manifest = {
    format: 'EchoArchive-1',
    songs: songs.map(cleanSong),
    playlists,
    examples: useLearning.getState().examples,
    assets: [],
  };
  const parts: Blob[] = [];
  async function collect(key: string, required = false) {
    const blob = await get(key);
    if (!blob) {
      if (required) throw Error('有音频未能读取，请先导出仅资料备份');
      return;
    }
    parts.push(blob);
    data.assets.push({ key, size: blob.size, type: blob.type });
  }
  for (const [i, s] of songs.entries()) {
    if (audio && !builtins.has(s.id)) await collect(s.id, true);
    await collect('cover:track:' + s.id);
    if (i % 10 === 0) progress(i + 1, songs.length);
  }
  for (const p of playlists) await collect('cover:playlist:' + p.id);
  const json = new Blob([JSON.stringify(data)]);
  if (json.size > limit) throw Error('资料超过 64 MiB，请减少单次备份的歌词或记录量');
  const header = new DataView(new ArrayBuffer(4));
  header.setUint32(0, json.size);
  return new Blob([header, json, ...parts], { type: 'application/octet-stream' });
}

const strings = (a: unknown) => Array.isArray(a) && a.every((t) => typeof t === 'string');
function idOk(id: string) {
  return (
    typeof id === 'string' &&
    /^[a-zA-Z0-9_-]{1,100}$/.test(id) &&
    !(id in Object.prototype)
  );
}
function validExample(e: Example) {
  return (
    idOk(e.id) &&
    [
      e.features,
      e.positive,
      e.negative,
      e.baseline,
      e.prediction,
      e.actual,
      e.prior ?? [],
      e.hybrid ?? [],
    ].every(strings) &&
    Number.isFinite(e.weight) &&
    e.weight >= 0 &&
    e.weight <= 10 &&
    (!e.source || ['listen', 'accept', 'batch', 'edit'].includes(e.source)) &&
    (!e.frozen ||
      (strings(e.frozen.baseline) &&
        strings(e.frozen.personal) &&
        Number.isFinite(e.frozen.at) &&
        typeof e.frozen.rules === 'string' &&
        Number.isFinite(e.frozen.model)))
  );
}
export async function unpack(file: Blob) {
  const size = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0);
  if (size > limit || size + 4 > file.size) throw invalid();
  let offset = size + 4;
  const data: Manifest = JSON.parse(await file.slice(4, offset).text());
  if (
    data.format !== 'EchoArchive-1' ||
    ![data.songs, data.playlists, data.examples, data.assets].every(Array.isArray) ||
    data.examples.length > 500 ||
    !data.examples.every(validExample)
  )
    throw invalid();
  const keys = new Set<string>(),
    ids = new Set<string>();
  for (const s of data.songs) {
    if (
      !idOk(s.id) ||
      (s.moodOrigin !== undefined &&
        !['edit', 'accept', 'listen', 'batch'].includes(s.moodOrigin)) ||
      (s.genresOrigin !== undefined &&
        !['manual', 'model', 'file'].includes(s.genresOrigin)) ||
      [s.autoMoods, s.languageInferred].some(
        (v) => v !== undefined && typeof v !== 'boolean',
      ) ||
      ids.has(s.id) ||
      !strings([
        s.title,
        s.artist,
        s.album,
        s.language,
        s.lrcRaw,
        s.note ?? '',
        s.alignedLrcRaw ?? '',
      ]) ||
      ![s.year, s.playCount, s.durationSec, s.bpm ?? 0].every(
        (n) => Number.isFinite(n) && n >= 0,
      ) ||
      ![s.moods, s.rawMoods ?? [], s.genres ?? [], s.rawGenres ?? []].every(strings) ||
      !['reviewed', 'unreviewed'].includes(s.lyricsStatus) ||
      !['有词', '纯音乐', '未知'].includes(s.vocal ?? '未知')
    )
      throw invalid();
    ids.add(s.id);
    keys.add('cover:track:' + s.id);
    if (!builtins.has(s.id)) keys.add(s.id);
  }
  const lists = new Set<string>();
  for (const p of data.playlists) {
    if (
      !idOk(p.id) ||
      lists.has(p.id) ||
      !strings([p.name, p.badge]) ||
      !strings(p.moods) ||
      !strings(p.songIds ?? []) ||
      !['all', 'reviewed', 'unreviewed'].includes(p.status)
    )
      throw invalid();
    lists.add(p.id);
    keys.add('cover:playlist:' + p.id);
  }
  const blobs = new Map<string, Blob>();
  for (const a of data.assets) {
    if (
      !keys.delete(a.key) ||
      !Number.isSafeInteger(a.size) ||
      a.size <= 0 ||
      typeof a.type !== 'string' ||
      (a.key.startsWith('cover:') &&
        !['image/webp', 'image/jpeg', 'image/png'].includes(a.type))
    )
      throw invalid();
    blobs.set(a.key, file.slice(offset, offset + a.size, a.type));
    offset += a.size;
  }
  if (offset !== file.size) throw invalid();
  return {
    songs: data.songs.map(cleanSong),
    playlists: data.playlists,
    examples: data.examples,
    blobs,
  };
}
export type Backup = Awaited<ReturnType<typeof unpack>>;
export function preview(data: Backup) {
  const state = useMusicStore.getState();
  const current = new Map(state.songs.map((s) => [s.id, s]));
  const duplicates = data.songs.filter((s) => current.has(s.id)).length;
  const missing = data.songs.filter(
    (s) => !current.has(s.id) && s.hasArchivedAudio && !data.blobs.has(s.id),
  ).length;
  const available = new Set([
    ...current.keys(),
    ...data.songs
      .filter((s) => !s.hasArchivedAudio || data.blobs.has(s.id))
      .map((s) => s.id),
  ]);
  const newLists = data.playlists.filter(
    (p) =>
      !state.playlists.some((old) => old.id === p.id) &&
      (!p.songIds?.length || p.songIds.some((id) => available.has(id))),
  ).length;
  return { duplicates, missing, newLists, add: data.songs.length - duplicates - missing };
}

export async function restore(data: Backup, replace: boolean) {
  await flushStorage();
  const previous = useMusicStore.getState();
  const before = useLearning.getState().examples;
  const songs = new Map(previous.songs.map((s) => [s.id, s]));
  const playlists = new Map(previous.playlists.map((p) => [p.id, p]));
  const writes = new Map<string, Blob>();
  const cover = (key: string) => {
    const b = data.blobs.get(key);
    if (b) writes.set(key, b);
  };
  const restored = new Set<string>();
  for (const s of data.songs) {
    const old = songs.get(s.id);
    if (old && !replace) continue;
    if (old) {
      songs.set(s.id, { ...s, audioUrl: old.audioUrl, coverUrl: old.coverUrl });
    } else if (s.hasArchivedAudio) {
      const audio = data.blobs.get(s.id);
      if (!audio) continue;
      writes.set(s.id, audio);
      songs.set(s.id, s);
    } else songs.set(s.id, s);
    restored.add(s.id);
    cover('cover:track:' + s.id);
  }
  for (const p of data.playlists) {
    if (playlists.has(p.id) && !replace) continue;
    const base = PLAYLIST_SHORTCUTS.find((x) => x.id === p.id);
    if (base && !base.songIds && ['all', 'reviewed', 'unreviewed'].includes(p.id)) {
      cover('cover:playlist:' + p.id);
      continue;
    }
    const songIds = p.songIds?.filter((id) => songs.has(id));
    if (p.songIds?.length && !songIds?.length) continue;
    playlists.set(p.id, {
      id: p.id,
      name: p.name,
      badge: p.badge,
      status: p.status,
      moods: p.moods,
      songIds,
      gradient: base?.gradient ?? 'from-indigo-500 to-slate-800',
    });
    cover('cover:playlist:' + p.id);
  }
  const examples = [
    ...before.filter((e) => !restored.has(e.id)),
    ...data.examples.filter((e) => restored.has(e.id)),
  ].slice(-500);
  const priorBlobs = new Map<string, Blob | undefined>();
  for (const key of writes.keys()) priorBlobs.set(key, await get(key));
  const saveAssets = (assets: Map<string, Blob | undefined>) =>
    accessArchivedAudio('readwrite', (store) => {
      for (const [key, blob] of assets) {
        if (blob) store.put(blob, key);
        else store.delete(key);
      }
      return store.count();
    });
  await saveAssets(writes);
  try {
    const current = useMusicStore.getState();
    if (
      current.songs !== previous.songs ||
      current.playlists !== previous.playlists ||
      useLearning.getState().examples !== before
    )
      throw Error('曲库已变化，请重新预览');
    useMusicStore.setState({
      songs: [...songs.values()],
      playlists: [...playlists.values()],
    });
    useLearning.setState({ examples });
    await flushStorage();
  } catch (error) {
    if (useLearning.getState().examples === examples) {
      useMusicStore.setState({ songs: previous.songs, playlists: previous.playlists });
      useLearning.setState({ examples: before });
    }
    await saveAssets(priorBlobs);
    await flushStorage();
    throw error;
  }
}
