import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_SONGS } from '../../data/mockSongs';
import { useMusicStore } from '../../store/useMusicStore';

describe('useMusicStore frozen contracts & boundaries', () => {
  beforeEach(() => {
    localStorage.clear();
    useMusicStore.getState().resetStoreForTest();
  });

  it('initializes with dark glass theme, sequence playMode, currentSong, and 10 mock songs', () => {
    const state = useMusicStore.getState();
    expect(state.theme).toBe('dark');
    expect(state.stylePreset).toBe('auto');
    expect(state.playMode).toBe('sequence');
    expect(state.currentSong?.id).toBe('song-01');
    expect(state.songs).toHaveLength(10);
  });

  it('supports single-<audio> actions: play, pause, seek, and loadTrackPaused', () => {
    const store = useMusicStore.getState();
    store.play();
    expect(useMusicStore.getState().isPlaying).toBe(true);

    store.seek(3.45);
    expect(useMusicStore.getState().currentTime).toBe(3.45);
    expect(useMusicStore.getState().seekVersion).toBeGreaterThan(0);

    store.pause();
    expect(useMusicStore.getState().isPlaying).toBe(false);

    store.play();
    store.loadTrackPaused(MOCK_SONGS[2]);
    const next = useMusicStore.getState();
    expect(next.currentSongId).toBe('song-03');
    expect(next.currentSong?.id).toBe('song-03');
    expect(next.isPlaying).toBe(false);
    expect(next.currentTime).toBe(0);
  });

  it('deduplicates songs when adding to queue and fires showToast', () => {
    const store = useMusicStore.getState();
    store.clearQueue();
    store.addToQueue('song-01');
    store.addToQueue('song-01');
    store.addManyToQueue(['song-01', 'song-02', 'song-03']);

    const nextState = useMusicStore.getState();
    expect(nextState.queue).toEqual(['song-01', 'song-02', 'song-03']);
    expect(nextState.toasts.length).toBeGreaterThan(0);
  });

  it('supports playMode cycling and sequence/single/shuffle nextSong behavior', () => {
    const store = useMusicStore.getState();
    store.playQueue(['song-01', 'song-02', 'song-03']);

    store.nextSong(true);
    expect(useMusicStore.getState().currentSongId).toBe('song-02');

    store.cyclePlayMode();
    expect(useMusicStore.getState().playMode).toBe('single');
    useMusicStore.getState().nextSong(true);
    expect(useMusicStore.getState().currentSongId).toBe('song-02');

    store.cyclePlayMode();
    expect(useMusicStore.getState().playMode).toBe('shuffle');
    useMusicStore.getState().nextSong(true);
    expect(useMusicStore.getState().currentSongId).not.toBe('song-02');
  });

  it('filters out isLocalBlob temporary songs from persisted storage', () => {
    const store = useMusicStore.getState();
    store.addImportedSongs([
      {
        ...MOCK_SONGS[0],
        id: 'local-import-1',
        title: '本地临时导入.mp3',
        audioUrl: 'blob:http://localhost:5173/temp-audio',
        durationSec: 0,
        isLocalBlob: true,
      },
    ]);

    expect(useMusicStore.getState().songs.some((s) => s.id === 'local-import-1')).toBe(
      true,
    );

    const rawPersisted = localStorage.getItem('echo-archive-storage');
    expect(rawPersisted).toBeTruthy();
    const parsed = JSON.parse(rawPersisted!);
    expect(
      parsed.state.songs.some((s: { id: string }) => s.id === 'local-import-1'),
    ).toBe(false);
  });

  it('updates activeTab and filters via applyPlaylistShortcut', () => {
    const store = useMusicStore.getState();
    store.setActiveTab('stats');
    store.applyPlaylistShortcut('late-focus');

    const next = useMusicStore.getState();
    expect(next.activeTab).toBe('library');
    expect(next.activeShortcutId).toBe('late-focus');
    expect(next.selectedMoods).toEqual(['深夜', '专注']);
  });

  it('keeps an emptied library empty on rehydration', async () => {
    const store = useMusicStore.getState();
    for (const song of store.songs) store.removeSongFromLibrary(song.id);

    await useMusicStore.persist.rehydrate();
    const state = useMusicStore.getState();
    expect(state.songs).toEqual([]);
    expect(state.queue).toEqual([]);
    expect(state.currentSong).toBeNull();
    expect(state.isPlaying).toBe(false);
  });

  it('keeps currentSong synced when updateSongLyrics runs', () => {
    const store = useMusicStore.getState();
    store.updateSongLyrics('song-01', '[00:00.00]已同步歌词');

    const next = useMusicStore.getState();
    expect(next.currentSong?.lrcRaw).toBe('[00:00.00]已同步歌词');
    expect(next.currentSong?.lyricsStatus).toBe('reviewed');
  });

  it('auto-skips broken audio and stops if all songs in queue fail', () => {
    const store = useMusicStore.getState();
    store.playQueue(['song-10', 'song-01']);

    store.handleAudioError('song-10');
    expect(useMusicStore.getState().currentSongId).toBe('song-01');
    expect(useMusicStore.getState().isPlaying).toBe(true);

    store.handleAudioError('song-01');
    expect(useMusicStore.getState().isPlaying).toBe(false);
    expect(useMusicStore.getState().failedSongIds).toEqual(['song-10', 'song-01']);
  });
});
