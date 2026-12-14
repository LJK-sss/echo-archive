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
} from '../types/music';
import { shiftLrcOffset } from '../utils/lrc';

function cloneInitialSongs(): Song[] {
  return MOCK_SONGS.map((song) => ({
    ...song,
    moods: [...song.moods],
    aura: { ...song.aura },
  }));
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
    activeShortcutId: 'all',
    statusFilter: 'all',
    searchQuery: '',
    searchMode: 'fuzzy',
    selectedLanguages: [],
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

        const nextQueue = state.queue.includes(songId)
          ? state.queue
          : [...state.queue, songId];

        set({
          queue: nextQueue,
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

        const nextCurrentId = state.currentSongId ?? songId;
        set({
          queue: [...state.queue, songId],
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

        const nextCurrentId = state.currentSongId ?? newIds[0];
        set({
          queue: [...state.queue, ...newIds],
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

        set({
          queue: nextQueue,
          currentSongId: nextCurrentId,
          currentSong: resolveCurrentSong(state.songs, nextCurrentId),
          isPlaying: nextIsPlaying,
          currentTime: state.currentSongId === songId ? 0 : state.currentTime,
        });
      },

      clearQueue: () => {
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
        if (state.queue.length === 0) return;

        if (isAutoEnded && state.playMode === 'single' && state.currentSongId) {
          set({
            currentTime: 0,
            seekVersion: state.seekVersion + 1,
            isPlaying: true,
          });
          return;
        }

        if (state.playMode === 'shuffle' && state.queue.length > 1) {
          const candidates = state.queue.filter((id) => id !== state.currentSongId);
          const randomId = candidates[Math.floor(Math.random() * candidates.length)];
          set({
            currentSongId: randomId,
            currentSong: resolveCurrentSong(state.songs, randomId),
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
          const candidates = state.queue.filter((id) => id !== state.currentSongId);
          const randomId = candidates[Math.floor(Math.random() * candidates.length)];
          set({
            currentSongId: randomId,
            currentSong: resolveCurrentSong(state.songs, randomId),
            currentTime: 0,
            seekVersion: state.seekVersion + 1,
            isPlaying: true,
          });
          return;
        }

        const currentIndex = state.currentSongId
          ? state.queue.indexOf(state.currentSongId)
          : 0;
        const prevIndex = (currentIndex - 1 + state.queue.length) % state.queue.length;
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
        set({ playMode: nextMode });
        state.showToast('info', `播放模式已切换为：${labelMap[nextMode]}`);
      },

      setPlayMode: (mode) => set({ playMode: mode }),

      updateSongLyrics: (songId, newLrcRaw) => {
        set((state) => {
          const nextSongs = state.songs.map((song) =>
            song.id === songId
              ? { ...song, lrcRaw: newLrcRaw, lyricsStatus: 'reviewed' as const }
              : song,
          );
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
          PLAYLIST_SHORTCUTS.find((s) => s.id === shortcutId) ?? PLAYLIST_SHORTCUTS[0];
        set({
          activeTab: 'library',
          activeShortcutId: shortcut.id,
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

      resetStoreForTest: () => set(getInitialState()),
    }),
    {
      name: 'echo-archive-storage',
      partialize: (state) => {
        const persistentSongs = state.songs.filter(
          (song) => !song.isLocalBlob && !song.audioUrl.startsWith('blob:'),
        );
        const persistentIdSet = new Set(persistentSongs.map((s) => s.id));
        const persistentQueue = state.queue.filter((id) => persistentIdSet.has(id));
        const persistentCurrentId =
          state.currentSongId && persistentIdSet.has(state.currentSongId)
            ? state.currentSongId
            : (persistentQueue[0] ?? persistentSongs[0]?.id ?? null);

        return {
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
        const filteredSongs = Array.isArray(incoming.songs)
          ? incoming.songs.filter(
              (song) => !song.isLocalBlob && !song.audioUrl.startsWith('blob:'),
            )
          : currentState.songs;
        const safeSongs = filteredSongs.length > 0 ? filteredSongs : currentState.songs;
        const safeIdSet = new Set(safeSongs.map((s) => s.id));
        const safeQueue = Array.isArray(incoming.queue)
          ? incoming.queue.filter((id) => safeIdSet.has(id))
          : currentState.queue;
        const safeCurrentId =
          incoming.currentSongId && safeIdSet.has(incoming.currentSongId)
            ? incoming.currentSongId
            : (safeQueue[0] ?? safeSongs[0]?.id ?? null);

        return {
          ...currentState,
          ...incoming,
          songs: safeSongs,
          queue: safeQueue,
          currentSongId: safeCurrentId,
          currentSong: resolveCurrentSong(safeSongs, safeCurrentId),
        };
      },
    },
  ),
);
