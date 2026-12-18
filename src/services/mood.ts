import { preference, recordFeedback, useLearning } from './learning';
import { RULES_VERSION, type FrozenPrediction } from './evaluation';
import { create } from 'zustand';
import { useMusicStore } from '../store/useMusicStore';
import { readAudioTags } from '../utils/audioTags';
import { describeAudio, rankMoods, type MoodResult } from '../utils/mood';
import { moods } from '../modules/library/metadata';
import type { Song } from '../types/music';

export const useMoodJobs = create<{ busy: string[] }>(() => ({ busy: [] }));
import { accessArchivedAudio } from '../utils/archivedAudio';
type Analysis = {
  embedded: Awaited<ReturnType<typeof readAudioTags>>;
  audio?: ReturnType<typeof describeAudio>;
};
const inflight = new Map<string, Promise<Analysis>>();
let decoding = Promise.resolve();
async function compute(decoded: AudioBuffer) {
  const samples = decoded.getChannelData(0),
    rate = decoded.sampleRate;
  let worker: Worker | undefined;
  try {
    worker = new Worker(new URL('./audio.worker.ts', import.meta.url), {
      type: 'module',
    });
    const copy = samples.slice();
    return await new Promise<Analysis['audio']>((resolve, reject) => {
      worker!.onmessage = (e) => resolve(e.data);
      worker!.onerror = reject;
      worker!.postMessage({ samples: copy, rate }, [copy.buffer]);
    });
  } catch {
    return describeAudio(samples, rate);
  } finally {
    worker?.terminate();
  }
}
async function extract(song: Song): Promise<Analysis> {
  const key = 'features:1:' + song.id;
  if (song.hasArchivedAudio) {
    const cached = await accessArchivedAudio<Analysis | undefined>('readonly', (s) =>
      s.get(key),
    ).catch(() => undefined);
    if (cached) return cached;
  }
  let embedded: Awaited<ReturnType<typeof readAudioTags>> = {};
  let audio: Analysis['audio'];

  try {
    const response = await fetch(song.audioUrl, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error();
    const blob = await response.blob();
    const tags = await readAudioTags(blob);
    embedded = tags;

    if (blob.size < 80 * 1024 * 1024) {
      const decoded = await new OfflineAudioContext(1, 1, 11025).decodeAudioData(
        await blob.arrayBuffer(),
      );
      audio = await compute(decoded);
      if (
        song.hasArchivedAudio &&
        audio &&
        useMusicStore.getState().songs.some((s) => s.id === song.id)
      )
        await accessArchivedAudio('readwrite', (s) =>
          s.put({ embedded: { ...tags, cover: undefined }, audio }, key),
        ).catch(() => undefined);
    }
  } catch {
    /* 解码失败仍可根据文字推荐 */
  }
  return { audio, embedded };
}
export async function inspectSong(song: Song) {
  let work = inflight.get(song.id);
  if (!work) {
    work = decoding.then(() => extract(song));
    inflight.set(song.id, work);
    decoding = work.then(
      () => {
        inflight.delete(song.id);
      },
      () => {
        inflight.delete(song.id);
      },
    );
  }
  const { audio, embedded } = await work;
  const lyrics = song.lrcRaw || embedded.lyrics || '';
  const genre = embedded.genre || '';
  const clean = lyrics.replace(/\[[^\]]*\]/g, ' ').trim();
  const text = [song.title, song.album, song.genres?.join(' ') || genre, clean].join(' ');
  return { text, audio, clean, embedded };
}
async function analyze(song: Song, enhance: boolean): Promise<MoodResult> {
  const { text, audio, clean } = await inspectSong(song);
  const { tags: baseline, scores: baseScores } = rankMoods(text, audio);
  const bpm = song.bpm || audio?.bpm;
  const bias = preference({ ...song, bpm }, baseline);
  const { tags, evidence } = rankMoods(text, audio, [], bias);
  const frozen: FrozenPrediction = {
    baseline: [...baseline],
    personal: [...tags],
    at: Date.now(),
    rules: RULES_VERSION,
    model: useLearning.getState().examples.length,
  };
  const local = { tags, evidence, baseline, bpm, baseScores, frozen };
  if (enhance) {
    try {
      const res = await fetch('/api/mood', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: song.title.slice(0, 120),
          lyrics: clean.slice(0, 600),
          features: audio ? local.evidence[0] : '',
        }),
        signal: AbortSignal.timeout(22000),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (
        !Array.isArray(data) ||
        !data.length ||
        data.length > 3 ||
        !data.every((tag) => moods.includes(tag))
      )
        throw Error();
      const combined = rankMoods(text, audio, data, bias);
      return {
        ...combined,
        baseline,
        bpm,
        hybrid: rankMoods(text, audio, data).tags,
        baseScores: rankMoods(text, audio, data).scores,
        frozen: { ...frozen, personal: [...combined.tags] },
        source: 'hybrid',
      };
    } catch {
      return { ...local, source: 'fallback' };
    }
  }
  return { ...local, source: 'local' };
}

// 串行解码，避免批量导入时多首完整音轨同时占用内存。
let tail = Promise.resolve();
export function recommend(ids: string[], enhance = false) {
  const pending = [...new Set(ids)].filter(
    (id) => !useMoodJobs.getState().busy.includes(id),
  );
  if (!pending.length) return;
  useMoodJobs.setState((s) => ({ busy: [...s.busy, ...pending] }));
  for (const id of pending) {
    const snapshot = useMusicStore.getState().songs.find((song) => song.id === id);
    tail = tail
      .then(async () => {
        if (!snapshot || !useMusicStore.getState().songs.some((s) => s.id === id)) return;
        const result = await analyze(snapshot, enhance);
        const state = useMusicStore.getState();
        const current = state.songs.find((s) => s.id === id);
        if (!current) return;
        if (current.lrcRaw !== snapshot.lrcRaw || current.title !== snapshot.title) {
          setTimeout(() => recommend([id]), 0);
          return;
        }
        if (current.moodOrigin === 'listen' && snapshot.moodOrigin !== 'listen') return;
        updateMood(id, { ...result, analysisVersion: 2 });
      })
      .catch(() => useMusicStore.getState().showToast('error', '分析失败，请重试'))
      .finally(() =>
        useMoodJobs.setState((s) => ({ busy: s.busy.filter((key) => key !== id) })),
      );
  }
}
export function updateMood(id: string, result?: MoodResult, accepted?: string[]) {
  const original = useMusicStore.getState().songs.find((s) => s.id === id);
  if (original && accepted)
    recordFeedback(
      original,
      [...new Set([...(original.autoMoods ? [] : original.moods), ...accepted])],
      !!original.moodSuggestion &&
        [...new Set([...original.moodSuggestion.tags, ...accepted])].some(
          (t) => original.moodSuggestion!.tags.includes(t) !== accepted.includes(t),
        ),
    );
  useMusicStore.setState((state) => {
    const songs = state.songs.map((song) => {
      if (song.id !== id) return song;
      if (accepted) {
        const fixed = song.autoMoods ? [] : song.moods;
        return {
          ...song,
          moodSuggestion: null,
          autoMoods: false,
          moodOrigin: 'accept' as const,
          moods: [...new Set([...fixed, ...accepted])],
        };
      }
      const apply =
        result &&
        result.source !== 'hybrid' &&
        (song.autoMoods || (!song.moods.length && song.autoMoods !== false));
      return {
        ...song,
        bpm: result?.bpm || song.bpm,
        moodSuggestion: result ?? null,
        ...(apply ? { moods: result.tags, autoMoods: true } : {}),
      };
    });
    return {
      songs,
      currentSong: songs.find((s) => s.id === state.currentSongId) ?? null,
    };
  });
}
export function startMoodAnalysis() {
  function scan(songs: Song[], previous: Song[]) {
    const old = new Map(previous.map((s) => [s.id, s]));
    recommend(
      songs
        .filter(
          (song) =>
            song.hasArchivedAudio &&
            song.audioUrl &&
            ((!old.has(song.id) &&
              (song.moodSuggestion === undefined ||
                (song.moodSuggestion?.source === 'local' &&
                  !song.moodSuggestion.tags.length &&
                  song.moodSuggestion.analysisVersion !== 2) ||
                song.moodSuggestion?.source === 'hybrid') &&
              song.autoMoods !== false &&
              !song.moods.length) ||
              (old.has(song.id) &&
                old.get(song.id)?.lrcRaw !== song.lrcRaw &&
                song.moodSuggestion !== null)),
        )
        .map((s) => s.id),
    );
  }
  // 已有的本地分析可直接复用，旧版模型建议仍由用户确认。
  const initial = useMusicStore.getState();
  const songs = initial.songs.map((song) => {
    if (
      song.moods.length ||
      song.autoMoods !== undefined ||
      !song.moodSuggestion ||
      song.moodSuggestion.source === 'hybrid'
    )
      return song;
    return { ...song, moods: song.moodSuggestion.tags, autoMoods: true };
  });
  if (songs.some((s, i) => s !== initial.songs[i]))
    useMusicStore.setState({
      songs,
      currentSong: songs.find((s) => s.id === initial.currentSongId) ?? null,
    });
  scan(songs, []);
  useMusicStore.subscribe((state, previous) => {
    if (state.songs !== previous.songs) scan(state.songs, previous.songs);
  });
}
