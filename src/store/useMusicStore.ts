import { archiveStorage } from '../services/archiveStorage';
const idSets = new WeakMap<Song[], Set<string>>();
const savedSongs = new WeakMap<Song[], Song[]>();
const savedTracks = new WeakMap<Song, Song>();
function persistTrack(song: Song) {
  if (!song.hasArchivedAudio) return song;
  let saved = savedTracks.get(song);
  if (!saved) {
    saved = { ...song, audioUrl: '', coverUrl: undefined };
    savedTracks.set(song, saved);
  }
  return saved;
}
import { genresOf } from '../modules/library/catalog';
import { detectLanguage, detectVocal, normalizeSongVocal } from '../utils/language';
import { detectEditions } from '../utils/edition';
import { readAudioTags } from '../utils/audioTags';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { MOCK_SONGS, PLAYLIST_SHORTCUTS } from '../data/mockSongs';
import type {
  LanguageTag,
  MoodTag,
  MusicStore,
  MusicStoreState,
  PlayMode,
  Song,
  StylePreset,
  VocalTag,
  ThemeMode,
} from '../types/music';
import { shiftLrcOffset } from '../utils/lrc';
import { accessArchivedAudio } from '../utils/archivedAudio';
import { splitTitle } from '../modules/library/metadata';

function cloneInitialSongs(): Song[] {
  return MOCK_SONGS.map((song) =>
    normalizeSongVocal({
      ...song,
      moods: [...song.moods],
      aura: { ...song.aura },
    }),
  );
}

function resolveCurrentSong(songs: Song[], currentSongId: string | null): Song | null {
  if (!currentSongId) return null;
  return songs.find((s) => s.id === currentSongId) ?? null;
}

function getInitialState(): MusicStoreState {
  const songs = cloneInitialSongs();
  const queue = songs.map((song) => song.id);
  const currentSongId = queue[0] ?? null;
  return {
    songs,
    queue,
    currentSongId,
    currentSong: resolveCurrentSong(songs, currentSongId),
    isPlaying: false,
    playMode: 'sequence',
    currentTime: 0,
    seekVersion: 0,
    volume: 0.75,
    theme: 'dark',
    stylePreset: 'auto',
    activeTab: 'library',
    playlists: PLAYLIST_SHORTCUTS,
    activeShortcutId: 'all',
    statusFilter: 'all',
    searchQuery: '',
    searchMode: 'fuzzy',
    selectedLanguages: [],
    selectedVocals: [],
    selectedMoods: [],
    lyricsModalSongId: null,
    isNowPlayingOpen: false,
    toasts: [],
    failedSongIds: [],
    consecutiveErrorCount: 0,
  };
}

function makeToastId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const PLAY_MODE_ORDER: PlayMode[] = ['sequence', 'single', 'shuffle'];

interface ShuffleSession {
  order: string[];
  cursor: number;
}

const shuffleSession: ShuffleSession = {
  order: [],
  cursor: -1,
};

function fisherYatesShuffle(items: readonly string[]): string[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildShuffleOrder(
  queue: readonly string[],
  options?: { pinFirstId?: string | null; avoidFirstId?: string | null },
): string[] {
  const uniqueQueue = Array.from(new Set(queue));
  if (uniqueQueue.length <= 1) return uniqueQueue;

  const pinFirstId = options?.pinFirstId ?? null;
  if (pinFirstId && uniqueQueue.includes(pinFirstId)) {
    const rest = uniqueQueue.filter((id) => id !== pinFirstId);
    return [pinFirstId, ...fisherYatesShuffle(rest)];
  }

  const shuffled = fisherYatesShuffle(uniqueQueue);
  const avoidFirstId = options?.avoidFirstId ?? null;
  if (avoidFirstId && shuffled[0] === avoidFirstId) {
    const swapIdx = 1 + Math.floor(Math.random() * (shuffled.length - 1));
    [shuffled[0], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[0]];
  }
  return shuffled;
}

function resetShuffleSession(): void {
  shuffleSession.order = [];
  shuffleSession.cursor = -1;
}

function isShuffleOrderInSync(queue: readonly string[]): boolean {
  const uniqueQueue = Array.from(new Set(queue));
  if (shuffleSession.order.length !== uniqueQueue.length) return false;
  const queueSet = new Set(uniqueQueue);
  return shuffleSession.order.every((id) => queueSet.has(id));
}

function rebuildShuffleSession(
  queue: readonly string[],
  currentSongId: string | null,
): void {
  if (queue.length === 0) {
    resetShuffleSession();
    return;
  }
  const pinFirstId =
    currentSongId && queue.includes(currentSongId) ? currentSongId : null;
  shuffleSession.order = buildShuffleOrder(queue, { pinFirstId });
  shuffleSession.cursor = pinFirstId ? 0 : -1;
}

function ensureShuffleSession(
  queue: readonly string[],
  currentSongId: string | null,
): void {
  if (!isShuffleOrderInSync(queue)) {
    rebuildShuffleSession(queue, currentSongId);
    return;
  }
  if (currentSongId) {
    const idx = shuffleSession.order.indexOf(currentSongId);
    if (idx >= 0) {
      shuffleSession.cursor = idx;
    } else {
      rebuildShuffleSession(queue, currentSongId);
    }
  }
}

export const useMusicStore = create<MusicStore>()(
  persist(
    (set, get) => ({
      ...getInitialState(),

      play: () => {
        const state = get();
        if (!state.currentSongId) {
          const fallbackId = state.queue[0] ?? state.songs[0]?.id ?? null;
          if (!fallbackId) return;
          state.playSong(fallbackId);
          return;
        }
        set({
          isPlaying: true,
          currentSong: resolveCurrentSong(state.songs, state.currentSongId),
          consecutiveErrorCount: 0,
        });
      },

      pause: () => set({ isPlaying: false }),

      seek: (timeInSeconds) =>
        set((state) => ({
          currentTime: Math.max(0, Number.isFinite(timeInSeconds) ? timeInSeconds : 0),
          seekVersion: state.seekVersion + 1,
        })),

      loadTrackPaused: (song) => {
        const state = get();
        const inStore = state.songs.find((s) => s.id === song.id);
        const nextSongs = inStore ? state.songs : [song, ...state.songs];
        const targetSong = inStore ?? song;

        set({
          songs: nextSongs,
          currentSongId: targetSong.id,
          currentSong: targetSong,
          isPlaying: false,
          currentTime: 0,
          seekVersion: state.seekVersion + 1,
          failedSongIds: state.failedSongIds.filter((id) => id !== targetSong.id),
          consecutiveErrorCount: 0,
        });
      },

      playSong: (songId) => {
        const state = get();
        const target = state.songs.find((s) => s.id === songId);
        if (!target) return;

        if (state.playMode === 'shuffle' && state.queue.includes(songId)) {
          ensureShuffleSession(state.queue, songId);
        }

        set({
          currentSongId: songId,
          currentSong: target,
          isPlaying: true,
          currentTime: 0,
          seekVersion: state.seekVersion + 1,
          failedSongIds: state.failedSongIds.filter((id) => id !== songId),
          consecutiveErrorCount: 0,
        });
      },

      playQueue: (songIds, startIndex = 0) => {
        const state = get();
        const validIds = Array.from(new Set(songIds)).filter((id) =>
          state.songs.some((s) => s.id === id),
        );
        if (validIds.length === 0) return;

        const safeIndex = Math.max(0, Math.min(startIndex, validIds.length - 1));
        const nextId = validIds[safeIndex];
        if (state.playMode === 'shuffle') {
          rebuildShuffleSession(validIds, nextId);
        } else {
          resetShuffleSession();
        }
        set({
          queue: validIds,
          currentSongId: nextId,
          currentSong: resolveCurrentSong(state.songs, nextId),
          isPlaying: true,
          currentTime: 0,
          seekVersion: state.seekVersion + 1,
          failedSongIds: [],
          consecutiveErrorCount: 0,
        });
      },

      addToQueue: (songId) => {
        const state = get();
        const song = state.songs.find((s) => s.id === songId);
        if (!song) return;

        if (state.queue.includes(songId)) {
          state.showToast('info', `《${song.title}》已在播放队列中`);
          return;
        }

        const nextQueue = [...state.queue, songId];
        const nextCurrentId = state.currentSongId ?? songId;
        if (state.playMode === 'shuffle') {
          rebuildShuffleSession(nextQueue, nextCurrentId);
        }
        set({
          queue: nextQueue,
          currentSongId: nextCurrentId,
          currentSong: resolveCurrentSong(state.songs, nextCurrentId),
        });
        state.showToast('success', `已将《${song.title}》加入播放队列`);
      },

      addManyToQueue: (songIds) => {
        const state = get();
        const validIds = songIds.filter((id) => state.songs.some((s) => s.id === id));
        const newIds = validIds.filter((id) => !state.queue.includes(id));

        if (newIds.length === 0) {
          state.showToast('info', '所选曲目均已在播放队列中');
          return;
        }

        const nextQueue = [...state.queue, ...newIds];
        const nextCurrentId = state.currentSongId ?? newIds[0];
        if (state.playMode === 'shuffle') {
          rebuildShuffleSession(nextQueue, nextCurrentId);
        }
        set({
          queue: nextQueue,
          currentSongId: nextCurrentId,
          currentSong: resolveCurrentSong(state.songs, nextCurrentId),
        });
        state.showToast('success', `已将 ${newIds.length} 首曲目加入播放队列`);
      },

      removeFromQueue: (songId) => {
        const state = get();
        const nextQueue = state.queue.filter((id) => id !== songId);
        let nextCurrentId = state.currentSongId;
        let nextIsPlaying = state.isPlaying;

        if (state.currentSongId === songId) {
          nextCurrentId = nextQueue[0] ?? null;
          if (!nextCurrentId) nextIsPlaying = false;
        }

        if (state.playMode === 'shuffle') {
          rebuildShuffleSession(nextQueue, nextCurrentId);
        } else if (nextQueue.length === 0) {
          resetShuffleSession();
        }

        set({
          queue: nextQueue,
          currentSongId: nextCurrentId,
          currentSong: resolveCurrentSong(state.songs, nextCurrentId),
          isPlaying: nextIsPlaying,
          currentTime: state.currentSongId === songId ? 0 : state.currentTime,
        });
      },

      clearQueue: () => {
        resetShuffleSession();
        set({
          queue: [],
          currentSongId: null,
          currentSong: null,
          isPlaying: false,
          currentTime: 0,
          failedSongIds: [],
          consecutiveErrorCount: 0,
        });
      },

      addImportedSongs: (importedSongs) => {
        if (importedSongs.length === 0) return;
        const state = get();
        const existingIds = new Set(state.songs.map((s) => s.id));
        const fresh = importedSongs
          .filter((s) => !existingIds.has(s.id))
          .map((s) => ({ ...s, isLocalBlob: true }));

        if (fresh.length === 0) return;

        const nextSongs = [...fresh, ...state.songs];
        set({
          songs: nextSongs,
          currentSong: resolveCurrentSong(nextSongs, state.currentSongId),
          activeTab: 'library',
        });
        state.showToast('success', `已成功导入 ${fresh.length} 首本地曲目`);
      },

      removeSongFromLibrary: async (songId) => {
        const song = get().songs.find((item) => item.id === songId);
        if (!song) return;

        if (!song.hasArchivedAudio && typeof indexedDB !== 'undefined')
          void accessArchivedAudio('readwrite', (store) => {
            store.delete('organize:v1:' + songId);
            return store.delete('cover:track:' + songId);
          }).catch(() => get().showToast('error', '封面清理失败'));
        if (song.hasArchivedAudio) {
          try {
            await accessArchivedAudio('readwrite', (store) => {
              store.delete('organize:v1:' + songId);
              store.delete('tags:1:' + songId);
              store.delete('features:1:' + songId);
              store.delete('cover:track:' + songId);
              return store.delete(songId);
            });
          } catch {
            get().showToast('error', '无法移除已归档的音频，请重试。');
            return;
          }
        }
        const state = get();
        const songs = state.songs.filter((item) => item.id !== songId);
        const queue = state.queue.filter((id) => id !== songId);
        const removesCurrent = state.currentSongId === songId;
        const currentSongId = removesCurrent ? (queue[0] ?? null) : state.currentSongId;

        set({
          songs,
          queue,
          currentSongId,
          currentSong: resolveCurrentSong(songs, currentSongId),
          lyricsModalSongId:
            state.lyricsModalSongId === songId ? null : state.lyricsModalSongId,
          failedSongIds: state.failedSongIds.filter((id) => id !== songId),
          ...(removesCurrent && {
            isPlaying: false,
            currentTime: 0,
            seekVersion: state.seekVersion + 1,
            isNowPlayingOpen: false,
          }),
        });

        if (
          song.isLocalBlob &&
          song.audioUrl.startsWith('blob:') &&
          !songs.some((item) => item.audioUrl === song.audioUrl)
        ) {
          URL.revokeObjectURL(song.audioUrl);
          if (song.coverUrl?.startsWith('blob:')) URL.revokeObjectURL(song.coverUrl);
        }
        state.showToast('success', `已将《${song.title}》移出曲库`);
      },

      togglePlay: () => {
        const state = get();
        if (state.isPlaying) {
          state.pause();
        } else {
          state.play();
        }
      },

      setIsPlaying: (playing) => set({ isPlaying: playing }),

      setCurrentTime: (timeSec, triggerSeek = false) =>
        set((state) => ({
          currentTime: Math.max(0, timeSec),
          seekVersion: triggerSeek ? state.seekVersion + 1 : state.seekVersion,
        })),

      setVolume: (volume) =>
        set({
          volume: Math.max(0, Math.min(1, volume)),
        }),

      nextSong: (isAutoEnded = false) => {
        const state = get();
        if (
          state.queue.length === 0 &&
          !(isAutoEnded && state.playMode === 'single' && state.currentSongId)
        ) {
          if (isAutoEnded) set({ isPlaying: false, currentTime: 0 });
          return;
        }

        if (isAutoEnded && state.playMode === 'single' && state.currentSongId) {
          set({
            currentTime: 0,
            seekVersion: state.seekVersion + 1,
            isPlaying: true,
          });
          return;
        }

        if (state.playMode === 'shuffle' && state.queue.length > 1) {
          ensureShuffleSession(state.queue, state.currentSongId);
          let nextCursor = shuffleSession.cursor + 1;
          if (nextCursor >= shuffleSession.order.length) {
            const lastPlayedId =
              shuffleSession.order[shuffleSession.order.length - 1] ??
              state.currentSongId;
            shuffleSession.order = buildShuffleOrder(state.queue, {
              avoidFirstId: lastPlayedId,
            });
            nextCursor = 0;
          }
          shuffleSession.cursor = nextCursor;
          const nextId = shuffleSession.order[nextCursor];
          set({
            currentSongId: nextId,
            currentSong: resolveCurrentSong(state.songs, nextId),
            currentTime: 0,
            seekVersion: state.seekVersion + 1,
            isPlaying: true,
          });
          return;
        }

        const currentIndex = state.currentSongId
          ? state.queue.indexOf(state.currentSongId)
          : -1;
        const nextIndex = (currentIndex + 1) % state.queue.length;
        const nextId = state.queue[nextIndex];
        set({
          currentSongId: nextId,
          currentSong: resolveCurrentSong(state.songs, nextId),
          currentTime: 0,
          seekVersion: state.seekVersion + 1,
          isPlaying: true,
        });
      },

      prevSong: () => {
        const state = get();
        if (state.queue.length === 0) return;

        if (state.playMode === 'shuffle' && state.queue.length > 1) {
          ensureShuffleSession(state.queue, state.currentSongId);
          const prevCursor =
            shuffleSession.cursor > 0
              ? shuffleSession.cursor - 1
              : shuffleSession.order.length - 1;
          shuffleSession.cursor = prevCursor;
          const prevId = shuffleSession.order[prevCursor];
          set({
            currentSongId: prevId,
            currentSong: resolveCurrentSong(state.songs, prevId),
            currentTime: 0,
            seekVersion: state.seekVersion + 1,
            isPlaying: true,
          });
          return;
        }

        const currentIndex = state.currentSongId
          ? state.queue.indexOf(state.currentSongId)
          : 0;
        const safeCurrentIndex = currentIndex >= 0 ? currentIndex : 0;
        const prevIndex =
          (safeCurrentIndex - 1 + state.queue.length) % state.queue.length;
        const prevId = state.queue[prevIndex];
        set({
          currentSongId: prevId,
          currentSong: resolveCurrentSong(state.songs, prevId),
          currentTime: 0,
          seekVersion: state.seekVersion + 1,
          isPlaying: true,
        });
      },

      cyclePlayMode: () => {
        const state = get();
        const idx = PLAY_MODE_ORDER.indexOf(state.playMode);
        const nextMode = PLAY_MODE_ORDER[(idx + 1) % PLAY_MODE_ORDER.length];
        const labelMap: Record<PlayMode, string> = {
          sequence: '列表循环',
          single: '单曲循环',
          shuffle: '随机播放',
        };
        if (nextMode === 'shuffle') {
          rebuildShuffleSession(state.queue, state.currentSongId);
        } else {
          resetShuffleSession();
        }
        set({ playMode: nextMode });
        state.showToast('info', `播放模式已切换为：${labelMap[nextMode]}`);
      },

      setPlayMode: (mode) => {
        const state = get();
        if (mode === 'shuffle') {
          rebuildShuffleSession(state.queue, state.currentSongId);
        } else {
          resetShuffleSession();
        }
        set({ playMode: mode });
      },

      updateSongLyrics: (songId, newLrcRaw) => {
        set((state) => {
          const nextSongs = state.songs.map((song) => {
            if (song.id !== songId) return song;
            const editions = detectEditions(song.title, song.album);
            return {
              ...song,
              ...(song.vocal !== '纯音乐' &&
              (song.language === '待补充' || song.languageInferred)
                ? detectLanguage('', newLrcRaw, editions)
                : {}),
              ...(!song.vocal || song.vocal === '未知'
                ? { vocal: detectVocal('', newLrcRaw, editions) }
                : {}),
              lrcRaw: newLrcRaw,
              lyricsStatus: 'reviewed' as const,
            };
          });
          return {
            songs: nextSongs,
            currentSong: resolveCurrentSong(nextSongs, state.currentSongId),
          };
        });
      },

      shiftSongLyricsOffset: (songId, deltaSec) => {
        set((state) => {
          const nextSongs = state.songs.map((song) =>
            song.id === songId
              ? {
                  ...song,
                  lrcRaw: shiftLrcOffset(song.lrcRaw, deltaSec),
                  lyricsStatus: 'reviewed' as const,
                }
              : song,
          );
          return {
            songs: nextSongs,
            currentSong: resolveCurrentSong(nextSongs, state.currentSongId),
          };
        });
      },

      incrementPlayCount: (songId) => {
        set((state) => {
          const nextSongs = state.songs.map((song) =>
            song.id === songId ? { ...song, playCount: song.playCount + 1 } : song,
          );
          return {
            songs: nextSongs,
            currentSong: resolveCurrentSong(nextSongs, state.currentSongId),
          };
        });
      },

      toggleTheme: () =>
        set((state) => ({
          theme: state.theme === 'light' ? 'dark' : 'light',
        })),

      setTheme: (theme) => set({ theme }),

      setStylePreset: (stylePreset) => set({ stylePreset }),

      setActiveTab: (tab) => set({ activeTab: tab }),

      applyPlaylistShortcut: (shortcutId) => {
        const shortcut =
          get().playlists.find((s) => s.id === shortcutId) ?? PLAYLIST_SHORTCUTS[0];
        set({
          activeTab: 'library',
          activeShortcutId: shortcut.id,
          searchQuery: '',
          selectedLanguages: [],
          selectedVocals: [],
          selectedMoods: [...shortcut.moods],
          statusFilter: shortcut.status,
        });
      },

      setStatusFilter: (statusFilter) => set({ statusFilter }),

      setSearchQuery: (query) => set({ searchQuery: query }),

      setSearchMode: (mode) => set({ searchMode: mode }),

      toggleLanguageFilter: (lang: LanguageTag) =>
        set((state) => ({
          selectedLanguages: state.selectedLanguages.includes(lang)
            ? state.selectedLanguages.filter((item) => item !== lang)
            : [...state.selectedLanguages, lang],
        })),

      toggleVocalFilter: (vocal: VocalTag) =>
        set((state) => ({
          selectedVocals: state.selectedVocals.includes(vocal)
            ? state.selectedVocals.filter((item) => item !== vocal)
            : [...state.selectedVocals, vocal],
        })),

      toggleMoodFilter: (mood: MoodTag) =>
        set((state) => ({
          selectedMoods: state.selectedMoods.includes(mood)
            ? state.selectedMoods.filter((item) => item !== mood)
            : [...state.selectedMoods, mood],
        })),

      resetFilters: () =>
        set({
          activeShortcutId: 'all',
          statusFilter: 'all',
          searchQuery: '',
          selectedLanguages: [],
          selectedVocals: [],
          selectedMoods: [],
        }),

      openLyricsModal: (songId) => set({ lyricsModalSongId: songId }),

      closeLyricsModal: () => set({ lyricsModalSongId: null }),

      openNowPlaying: () => set({ isNowPlayingOpen: true }),

      closeNowPlaying: () => set({ isNowPlayingOpen: false }),

      setNowPlayingOpen: (open) => set({ isNowPlayingOpen: open }),

      reloadDemoQueue: () => {
        const state = get();
        const existingIdSet = new Set(state.songs.map((s) => s.id));
        const demoIds = MOCK_SONGS.map((s) => s.id).filter((id) => existingIdSet.has(id));
        const restoredQueue =
          demoIds.length > 0 ? demoIds : state.songs.map((song) => song.id);
        if (restoredQueue.length === 0) return;

        const keepCurrent =
          state.currentSongId && restoredQueue.includes(state.currentSongId);
        const nextCurrentId = keepCurrent ? state.currentSongId : restoredQueue[0];

        if (state.playMode === 'shuffle') {
          rebuildShuffleSession(restoredQueue, nextCurrentId);
        } else {
          resetShuffleSession();
        }

        set({
          queue: restoredQueue,
          currentSongId: nextCurrentId,
          currentSong: resolveCurrentSong(state.songs, nextCurrentId),
          isPlaying: keepCurrent ? state.isPlaying : false,
          currentTime: keepCurrent ? state.currentTime : 0,
          failedSongIds: [],
          consecutiveErrorCount: 0,
        });
        state.showToast('success', `已重新载入全部 ${restoredQueue.length} 首演示曲目`);
      },

      resetConsecutiveErrors: () => set({ consecutiveErrorCount: 0 }),

      showToast: (type, message) => {
        const id = makeToastId();
        set((state) => ({
          toasts: [...state.toasts.slice(-3), { id, type, message }],
        }));
      },

      dismissToast: (id) =>
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        })),

      handleAudioError: (songId) => {
        const state = get();
        const failedSong = state.songs.find((s) => s.id === songId);
        const nextConsecutive = state.consecutiveErrorCount + 1;
        const updatedFailed = state.failedSongIds.includes(songId)
          ? state.failedSongIds
          : [...state.failedSongIds, songId];

        if (nextConsecutive > 3) {
          set({
            failedSongIds: updatedFailed,
            consecutiveErrorCount: nextConsecutive,
            isPlaying: false,
          });
          state.showToast('error', '连续超过 3 首音轨加载失败，已触发熔断并停止播放');
          return;
        }

        const currentIndex = state.queue.indexOf(songId);
        const total = state.queue.length;
        let nextValidId: string | undefined;
        if (total > 0) {
          const start = currentIndex >= 0 ? currentIndex + 1 : 0;
          for (let offset = 0; offset < total; offset += 1) {
            const candidate = state.queue[(start + offset) % total];
            if (candidate !== songId && !updatedFailed.includes(candidate)) {
              nextValidId = candidate;
              break;
            }
          }
        }

        if (!nextValidId) {
          set({
            failedSongIds: updatedFailed,
            consecutiveErrorCount: nextConsecutive,
            isPlaying: false,
          });
          state.showToast(
            'error',
            `《${failedSong?.title ?? songId}》音频加载失败，当前队列已无可用曲目`,
          );
          return;
        }

        const nextSongObj = state.songs.find((s) => s.id === nextValidId) ?? null;
        if (state.playMode === 'shuffle') {
          ensureShuffleSession(state.queue, nextValidId);
        }
        set({
          failedSongIds: updatedFailed,
          consecutiveErrorCount: nextConsecutive,
          currentSongId: nextValidId,
          currentSong: nextSongObj,
          currentTime: 0,
          seekVersion: state.seekVersion + 1,
          isPlaying: true,
        });
        state.showToast(
          'warning',
          `《${failedSong?.title ?? songId}》音频加载失败，已自动跳过至《${nextSongObj?.title ?? nextValidId}》`,
        );
      },

      resetStoreForTest: () => {
        resetShuffleSession();
        set(getInitialState());
      },
    }),
    {
      name: 'echo-archive-storage',
      storage: archiveStorage<Partial<MusicStoreState>>('songs'),
      version: 3,
      migrate: (persistedState, version) => {
        const base = getInitialState();
        const incoming =
          (persistedState as
            | Partial<{
                songs: Song[];
                queue: string[];
                currentSongId: string | null;
                playMode: PlayMode;
                volume: number;
                theme: ThemeMode;
                stylePreset: StylePreset;
              }>
            | undefined) ?? {};
        const fallbackCurrentId = base.currentSongId ?? '';

        if (version < 2 && Array.isArray(incoming.songs)) {
          const existing = incoming.songs;
          const additions = base.songs
            .filter(
              (song) =>
                song.audioUrl.endsWith('.mp3') &&
                !existing.some((old) => old.audioUrl === song.audioUrl),
            )
            .map((song) => ({ ...song, id: 'mp3-' + song.id }));
          return {
            ...incoming,
            songs: [...existing, ...additions].map((song) => normalizeSongVocal(song)),
          };
        }

        return {
          songs: (Array.isArray(incoming.songs) ? incoming.songs : base.songs).map(
            (song) => normalizeSongVocal(song),
          ),
          queue: Array.isArray(incoming.queue) ? incoming.queue : base.queue,
          currentSongId: incoming.currentSongId ?? fallbackCurrentId,
          playMode: incoming.playMode ?? base.playMode,
          volume: typeof incoming.volume === 'number' ? incoming.volume : base.volume,
          theme: incoming.theme ?? base.theme,
          stylePreset: incoming.stylePreset ?? base.stylePreset,
        };
      },
      partialize: (state) => {
        const persistentSongs =
          savedSongs.get(state.songs) ??
          state.songs
            .filter(
              (song) =>
                song.hasArchivedAudio ||
                (!song.isLocalBlob && !song.audioUrl.startsWith('blob:')),
            )
            .map(persistTrack);
        savedSongs.set(state.songs, persistentSongs);
        const persistentIdSet =
          idSets.get(persistentSongs) ?? new Set(persistentSongs.map((s) => s.id));
        idSets.set(persistentSongs, persistentIdSet);
        const persistentQueue = state.queue.every((id) => persistentIdSet.has(id))
          ? state.queue
          : state.queue.filter((id) => persistentIdSet.has(id));
        const persistentCurrentId =
          state.currentSongId && persistentIdSet.has(state.currentSongId)
            ? state.currentSongId
            : (persistentQueue[0] ?? persistentSongs[0]?.id ?? null);

        return {
          playlists: state.playlists,
          songs: persistentSongs,
          queue: persistentQueue,
          currentSongId: persistentCurrentId,
          playMode: state.playMode,
          volume: state.volume,
          theme: state.theme,
          stylePreset: state.stylePreset,
        };
      },
      merge: (persistedState, currentState) => {
        const incoming = (persistedState as Partial<MusicStoreState> | undefined) ?? {};
        const safeSongs = Array.isArray(incoming.songs)
          ? incoming.songs.filter(
              (song) =>
                song.hasArchivedAudio ||
                (!song.isLocalBlob && !song.audioUrl.startsWith('blob:')),
            )
          : currentState.songs;

        const safeIdSet = new Set(safeSongs.map((s) => s.id));
        const safeQueue = Array.isArray(incoming.queue)
          ? incoming.queue.filter((id) => safeIdSet.has(id))
          : currentState.queue;
        const safeCurrentId =
          incoming.currentSongId && safeIdSet.has(incoming.currentSongId)
            ? incoming.currentSongId
            : (safeQueue[0] ?? safeSongs[0]?.id ?? null);

        const safePlayMode = incoming.playMode ?? currentState.playMode;
        if (safePlayMode === 'shuffle') {
          rebuildShuffleSession(safeQueue, safeCurrentId);
        } else {
          resetShuffleSession();
        }

        return {
          ...currentState,
          ...incoming,
          playlists: [
            ...(incoming.playlists ?? currentState.playlists).filter(
              (p) => p.status === 'all',
            ),
            ...PLAYLIST_SHORTCUTS.filter((p) => p.status !== 'all'),
          ],
          songs: safeSongs,
          queue: safeQueue,
          currentSongId: safeCurrentId,
          currentSong: resolveCurrentSong(safeSongs, safeCurrentId),
        };
      },
    },
  ),
);

export async function restoreArchivedAudio() {
  const state = useMusicStore.getState();
  if (!state.songs.some((song) => song.hasArchivedAudio && !song.audioUrl)) return;
  let unavailable = false;
  async function restore(song: Song): Promise<Song> {
    if (!song.hasArchivedAudio || song.audioUrl) return song;
    try {
      const file = await accessArchivedAudio<Blob | undefined>('readonly', (store) =>
        store.get(song.id),
      );
      if (file) {
        const cached = await accessArchivedAudio<
          Awaited<ReturnType<typeof readAudioTags>> | undefined
        >('readonly', (store) => store.get('tags:1:' + song.id)).catch(() => undefined);
        const tags = cached ?? (await readAudioTags(file));
        if (!cached && Object.keys(tags).length)
          await accessArchivedAudio('readwrite', (store) =>
            store.put(tags, 'tags:1:' + song.id),
          ).catch(() => undefined);
        const legacy =
          song.artist === '未知歌手' &&
          song.album === '本地导入' &&
          (song.language === '纯音乐' || song.vocal === '纯音乐');
        const original = {
          ...song,
          ...(legacy && {
            ...splitTitle(song.title),
            album: '待补充',
            language: '待补充' as const,
            vocal: '纯音乐' as const,
          }),
        };
        const lyricsText = original.lrcRaw || tags.lyrics;
        const editions = detectEditions(original.title, original.album);
        return {
          ...original,
          ...(original.language === '待补充'
            ? detectLanguage(tags.language, lyricsText, editions)
            : {}),
          ...(!original.vocal || original.vocal === '未知'
            ? { vocal: detectVocal(tags.language, lyricsText, editions) }
            : {}),
          artist:
            original.artist === '未知歌手' && tags.artist ? tags.artist : original.artist,
          album:
            (!original.album || ['本地导入', '待补充'].includes(original.album)) &&
            tags.album
              ? tags.album
              : original.album,
          year: original.year || tags.year || 0,
          coverUrl: tags.cover ? URL.createObjectURL(tags.cover) : undefined,
          rawGenres: tags.rawGenres,
          genres: original.genres ?? genresOf(tags.rawGenres),
          genresOrigin:
            original.genresOrigin ?? (tags.rawGenres?.length ? 'file' : undefined),
          bpm: original.bpm || tags.bpm,
          audioUrl: URL.createObjectURL(file),
        };
      }
    } catch {
      // Retain the archive entry so a transient storage failure does not erase its lyrics.
    }
    unavailable = true;
    return song;
  }
  const songs = state.songs.slice();
  let index = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (index < songs.length) {
        const i = index++;
        songs[i] = await restore(songs[i]);
      }
    }),
  );
  useMusicStore.setState({
    songs,
    currentSong: resolveCurrentSong(songs, state.currentSongId),
  });
  if (unavailable) state.showToast('warning', '部分归档音频暂时无法读取。');
}
