import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_SONGS } from '../../data/mockSongs';
import { useMusicStore } from '../../store/useMusicStore';
import { validateLrcRaw } from '../../utils/lrc';

describe('useMusicStore frozen contracts & boundaries', () => {
  beforeEach(() => {
    localStorage.clear();
    useMusicStore.getState().resetStoreForTest();
  });

  it('initializes with dark glass theme, sequence playMode, full demo queue paused on song-01', () => {
    const state = useMusicStore.getState();
    expect(state.theme).toBe('dark');
    expect(state.stylePreset).toBe('auto');
    expect(state.playMode).toBe('sequence');
    expect(state.songs).toHaveLength(MOCK_SONGS.length);
    expect(state.songs.length).toBe(6);
    expect(state.songs.every((s) => validateLrcRaw(s.lrcRaw).valid)).toBe(true);
    expect(state.queue).toEqual(MOCK_SONGS.map((s) => s.id));
    expect(state.currentSongId).toBe(state.queue[0]);
    expect(state.currentSong?.id).toBe('song-01');
    expect(state.isPlaying).toBe(false);
    expect(state.consecutiveErrorCount).toBe(0);
  });

  it('supports setNowPlayingOpen and reloadDemoQueue recovery', () => {
    const store = useMusicStore.getState();
    store.setNowPlayingOpen(true);
    expect(useMusicStore.getState().isNowPlayingOpen).toBe(true);
    store.setNowPlayingOpen(false);
    expect(useMusicStore.getState().isNowPlayingOpen).toBe(false);

    store.clearQueue();
    expect(useMusicStore.getState().queue).toEqual([]);
    store.reloadDemoQueue();
    const restored = useMusicStore.getState();
    expect(restored.queue).toEqual(MOCK_SONGS.map((s) => s.id));
    expect(restored.currentSongId).toBe('song-01');
    expect(restored.isPlaying).toBe(false);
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

  it('auto-skips broken audio and trips circuit breaker after more than 3 consecutive errors', () => {
    const store = useMusicStore.getState();
    store.playQueue(['song-10', 'song-01']);

    store.handleAudioError('song-10');
    expect(useMusicStore.getState().currentSongId).toBe('song-01');
    expect(useMusicStore.getState().isPlaying).toBe(true);

    store.handleAudioError('song-01');
    expect(useMusicStore.getState().isPlaying).toBe(false);
    expect(useMusicStore.getState().failedSongIds).toEqual(['song-10', 'song-01']);

    // 验证连续失败超过 3 首时的熔断保护（第 5 首仍正常但应停止自动跳过）
    store.playQueue(['song-01', 'song-02', 'song-03', 'song-04', 'song-05']);
    useMusicStore.getState().handleAudioError('song-01'); // 1 -> song-02
    useMusicStore.getState().handleAudioError('song-02'); // 2 -> song-03
    useMusicStore.getState().handleAudioError('song-03'); // 3 -> song-04
    expect(useMusicStore.getState().isPlaying).toBe(true);
    expect(useMusicStore.getState().currentSongId).toBe('song-04');

    useMusicStore.getState().handleAudioError('song-04'); // 4 (>3) -> 熔断停止
    const tripped = useMusicStore.getState();
    expect(tripped.isPlaying).toBe(false);
    expect(tripped.consecutiveErrorCount).toBe(4);
    const lastToast = tripped.toasts[tripped.toasts.length - 1];
    expect(lastToast?.type).toBe('error');
    expect(lastToast?.message).toContain('连续超过 3 首');

    // 播放成功后重置连续失败计数
    tripped.resetConsecutiveErrors();
    expect(useMusicStore.getState().consecutiveErrorCount).toBe(0);
  });
});
