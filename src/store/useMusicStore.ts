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
import { accessArchivedAudio } from '../utils/archivedAudio';
import { splitTitle } from '../modules/library/metadata';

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
  const currentSongId = 'song-01';
  return {
    songs,
    queue: ['song-01', 'song-02', 'song-03'],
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
          void accessArchivedAudio('readwrite', (store) =>
            store.delete('cover:track:' + songId),
          ).catch(() => get().showToast('error', '封面清理失败'));
        if (song.hasArchivedAudio) {
          try {
            await accessArchivedAudio('readwrite', (store) => {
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
        const updatedFailed = state.failedSongIds.includes(songId)
          ? state.failedSongIds
          : [...state.failedSongIds, songId];

        const nextValidId = state.queue.find(
          (id) => id !== songId && !updatedFailed.includes(id),
        );

        if (!nextValidId) {
          set({
            failedSongIds: updatedFailed,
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
        const persistentSongs = state.songs
          .filter(
            (song) =>
              song.hasArchivedAudio ||
              (!song.isLocalBlob && !song.audioUrl.startsWith('blob:')),
          )
          .map((song) => (song.hasArchivedAudio ? { ...song, audioUrl: '' } : song));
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

export async function restoreArchivedAudio() {
  const state = useMusicStore.getState();
  if (!state.songs.some((song) => song.hasArchivedAudio && !song.audioUrl)) return;
  let unavailable = false;
  const songs = await Promise.all(
    state.songs.map(async (song) => {
      if (!song.hasArchivedAudio || song.audioUrl) return song;
      try {
        const file = await accessArchivedAudio<Blob | undefined>('readonly', (store) =>
          store.get(song.id),
        );
        if (file) {
          const legacy =
            song.artist === '未知歌手' &&
            song.album === '本地导入' &&
            song.language === '纯音乐';
          return {
            ...song,
            ...(legacy && {
              ...splitTitle(song.title),
              album: '待补充',
              language: '待补充' as const,
            }),
            audioUrl: URL.createObjectURL(file),
          };
        }
      } catch {
        // Retain the archive entry so a transient storage failure does not erase its lyrics.
      }
      unavailable = true;
      return song;
    }),
  );
  useMusicStore.setState({
    songs,
    currentSong: resolveCurrentSong(songs, state.currentSongId),
  });
  if (unavailable) state.showToast('warning', '部分归档音频暂时无法读取。');
}
