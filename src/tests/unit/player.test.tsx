import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_SONGS } from '../../data/mockSongs';
import { GlobalPlayer } from '../../modules/player/GlobalPlayer';
import { NowPlayingOverlay } from '../../modules/player/NowPlayingOverlay';
import { playerRuntime } from '../../modules/player/playerShared';
import { useMusicStore } from '../../store/useMusicStore';
import { parseLrc } from '../../utils/lrc';

describe('GlobalPlayer, PlayQueueDrawer & NowPlayingOverlay', () => {
  beforeEach(() => {
    localStorage.clear();
    playerRuntime.resetForTest();
    useMusicStore.getState().resetStoreForTest();

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      Object.defineProperty(this, 'paused', { value: false, configurable: true });
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      Object.defineProperty(this, 'paused', { value: true, configurable: true });
    });

    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('preloads all demo songs into queue paused and updates live single-line lyric preview', () => {
    const firstSongLines = parseLrc(MOCK_SONGS[0].lrcRaw);
    const targetLine = firstSongLines[2];
    render(<GlobalPlayer />);

    expect(screen.getByTestId('footer-queue-count')).toHaveTextContent(
      String(MOCK_SONGS.length),
    );
    expect(screen.getByTestId('player-live-lyric')).toHaveTextContent(
      firstSongLines[0].text,
    );

    act(() => {
      useMusicStore.getState().seek(targetLine.timeSec + 0.2);
    });
    expect(screen.getByTestId('player-live-lyric')).toHaveTextContent(targetLine.text);
  });

  it('shows buffering spinner while waiting and clears it when playing begins', () => {
    const { container } = render(<GlobalPlayer />);
    const audio = container.querySelector('audio') as HTMLAudioElement;

    act(() => {
      useMusicStore.getState().play();
    });
    fireEvent.waiting(audio);
    expect(screen.getByTestId('player-buffering-spinner')).toBeInTheDocument();

    fireEvent.playing(audio);
    expect(screen.queryByTestId('player-buffering-spinner')).not.toBeInTheDocument();
  });

  it('locks progress preview during isSeeking drag against audio timeupdate/50ms timer rebound and seeks on release', () => {
    vi.useFakeTimers();
    const { container } = render(<GlobalPlayer />);
    const audio = container.querySelector('audio') as HTMLAudioElement;
    expect(audio).toBeTruthy();

    Object.defineProperty(audio, 'duration', { value: 12, configurable: true });
    fireEvent.loadedMetadata(audio);

    act(() => {
      useMusicStore.getState().play();
    });

    const slider = screen.getByLabelText('播放进度') as HTMLInputElement;
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '7.5' } });

    // 拖动过程中仅更新局部预览时间，不提前提交 seek 到 store
    expect(screen.getByTestId('progress-current-time')).toHaveTextContent('00:07');
    expect(useMusicStore.getState().currentTime).toBe(0);

    // 模拟播放期间 <audio> timeupdate 与 50ms 定时器连续触发，均不应覆盖拖拽预览态
    Object.defineProperty(audio, 'currentTime', {
      value: 2.1,
      writable: true,
      configurable: true,
    });
    fireEvent.timeUpdate(audio);
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.getByTestId('progress-current-time')).toHaveTextContent('00:07');
    expect(useMusicStore.getState().currentTime).toBe(0);

    // 松手后触发唯一一次 seek 提交
    fireEvent.pointerUp(slider);
    expect(useMusicStore.getState().currentTime).toBe(7.5);
    expect(useMusicStore.getState().seekVersion).toBeGreaterThan(0);
  });

  it('supports volume slider and mute/unmute toggle restoring previous volume', () => {
    const { container } = render(<GlobalPlayer />);
    const audio = container.querySelector('audio') as HTMLAudioElement;

    const volSlider = screen.getByLabelText('音量调节') as HTMLInputElement;
    fireEvent.change(volSlider, { target: { value: '0.45' } });
    expect(useMusicStore.getState().volume).toBe(0.45);
    expect(audio.volume).toBeCloseTo(0.45);

    const muteBtn = screen.getByRole('button', { name: '静音' });
    fireEvent.click(muteBtn);
    expect(useMusicStore.getState().volume).toBe(0);
    expect(audio.volume).toBe(0);

    const unmuteBtn = screen.getByRole('button', { name: '取消静音' });
    fireEvent.click(unmuteBtn);
    expect(useMusicStore.getState().volume).toBe(0.45);
    expect(audio.volume).toBeCloseTo(0.45);
  });

  it('operates PlayQueueDrawer: open, switch track, remove song, clear, reload all demo tracks, and close on outside click', () => {
    render(
      <div>
        <div data-testid="outside-area">外部区域</div>
        <GlobalPlayer />
      </div>,
    );

    const queueToggleBtn = screen.getByRole('button', { name: '播放队列' });
    fireEvent.click(queueToggleBtn);

    const drawer = screen.getByRole('region', { name: '当前播放队列抽屉' });
    expect(drawer).toBeInTheDocument();
    expect(
      screen.getByText(`当前播放队列 (共 ${MOCK_SONGS.length} 首)`),
    ).toBeInTheDocument();

    // 点击队列中第二首歌切歌并播放
    fireEvent.click(screen.getByText(MOCK_SONGS[1].title));
    expect(useMusicStore.getState().currentSongId).toBe(MOCK_SONGS[1].id);
    expect(useMusicStore.getState().isPlaying).toBe(true);

    // 单曲移出队列
    fireEvent.click(
      screen.getByRole('button', { name: `移出队列 ${MOCK_SONGS[0].title}` }),
    );
    expect(useMusicStore.getState().queue).toHaveLength(MOCK_SONGS.length - 1);

    // 清空队列展示空态并使用“重装全部演示曲目”恢复
    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(useMusicStore.getState().queue).toEqual([]);
    expect(screen.getByText('播放队列为空')).toBeInTheDocument();

    const reloadButtons = screen.getAllByRole('button', { name: '重装全部演示曲目' });
    fireEvent.click(reloadButtons[0]);
    expect(useMusicStore.getState().queue).toHaveLength(MOCK_SONGS.length);

    // 点击抽屉外部自动收起
    fireEvent.mouseDown(screen.getByTestId('outside-area'));
    expect(
      screen.queryByRole('region', { name: '当前播放队列抽屉' }),
    ).not.toBeInTheDocument();
  });

  it('expands NowPlayingOverlay on cover click without unmounting <audio>, supports Esc & Space shortcuts', () => {
    const { container } = render(
      <>
        <input aria-label="外部输入框" />
        <GlobalPlayer />
        <NowPlayingOverlay />
      </>,
    );

    const audioBefore = container.querySelector('audio');
    expect(audioBefore).toBeTruthy();

    // 点击封面展开全屏浮层
    fireEvent.click(screen.getByRole('button', { name: '展开全屏沉浸式播放浮层' }));
    expect(useMusicStore.getState().isNowPlayingOpen).toBe(true);
    expect(
      screen.getByRole('dialog', { name: '全屏沉浸式播放浮层' }),
    ).toBeInTheDocument();

    // 保活同一个 <audio> 实例不被卸载重建
    const audioAfter = container.querySelector('audio');
    expect(audioAfter).toBe(audioBefore);

    // 输入框聚焦时按 Space 不应误触播放切换
    const extInput = screen.getByLabelText('外部输入框');
    extInput.focus();
    fireEvent.keyDown(extInput, { key: ' ', code: 'Space' });
    expect(useMusicStore.getState().isPlaying).toBe(false);

    // 正常状态下按 Space 切换播放/暂停
    extInput.blur();
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(useMusicStore.getState().isPlaying).toBe(true);

    // 按 Esc 收起浮层，音频保持继续播放
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useMusicStore.getState().isNowPlayingOpen).toBe(false);
    expect(useMusicStore.getState().isPlaying).toBe(true);
    expect(container.querySelector('audio')).toBe(audioBefore);
  });

  it('seeks playback when clicking a lyric line in NowPlayingOverlay and shows empty state when lyrics are missing', () => {
    const targetLine = parseLrc(MOCK_SONGS[0].lrcRaw)[2];
    render(
      <>
        <GlobalPlayer />
        <NowPlayingOverlay />
      </>,
    );

    act(() => {
      useMusicStore.getState().setNowPlayingOpen(true);
    });

    const lyricLineBtn = screen.getByRole('button', {
      name: targetLine.text,
    });
    fireEvent.click(lyricLineBtn);
    expect(useMusicStore.getState().currentTime).toBe(targetLine.timeSec);

    // 清空当前曲目歌词以验证优雅空态
    act(() => {
      useMusicStore.getState().updateSongLyrics('song-01', '');
    });
    const dialog = screen.getByRole('dialog', { name: '全屏沉浸式播放浮层' });
    expect(within(dialog).getByText('暂无同步歌词')).toBeInTheDocument();
  });

  it('cycles playMode and trips circuit breaker after >3 consecutive <audio> errors', () => {
    const { container } = render(<GlobalPlayer />);

    const modeBtn = screen.getByRole('button', { name: '播放模式：列表循环' });
    fireEvent.click(modeBtn);
    expect(useMusicStore.getState().playMode).toBe('single');
    fireEvent.click(screen.getByRole('button', { name: '播放模式：单曲循环' }));
    expect(useMusicStore.getState().playMode).toBe('shuffle');

    act(() => {
      useMusicStore
        .getState()
        .playQueue(['song-10', 'song-01', 'song-02', 'song-03', 'song-04']);
    });

    const audio = container.querySelector('audio') as HTMLAudioElement;
    fireEvent.error(audio); // 1 -> song-01
    fireEvent.error(audio); // 2 -> song-02
    fireEvent.error(audio); // 3 -> song-03
    expect(useMusicStore.getState().currentSongId).toBe('song-03');
    expect(useMusicStore.getState().isPlaying).toBe(true);

    fireEvent.error(audio); // 4 (>3) -> 触发熔断停止
    expect(useMusicStore.getState().isPlaying).toBe(false);
    expect(useMusicStore.getState().consecutiveErrorCount).toBe(4);
  });

  it('allows opening and operating PlayQueueDrawer inside expanded NowPlayingOverlay with layered Esc close', () => {
    const { container } = render(
      <>
        <GlobalPlayer />
        <NowPlayingOverlay />
      </>,
    );

    const audioBefore = container.querySelector('audio');
    fireEvent.click(screen.getByRole('button', { name: '展开全屏沉浸式播放浮层' }));
    const dialog = screen.getByRole('dialog', { name: '全屏沉浸式播放浮层' });

    const overlayQueueBtn = within(dialog).getByRole('button', {
      name: '全屏播放队列',
    });
    expect(within(overlayQueueBtn).getByTestId('overlay-queue-count')).toHaveTextContent(
      String(MOCK_SONGS.length),
    );

    // 展开全屏播放队列抽屉并切歌
    fireEvent.click(overlayQueueBtn);
    const drawer = within(dialog).getByRole('region', { name: '当前播放队列抽屉' });
    expect(drawer).toBeInTheDocument();

    fireEvent.click(within(drawer).getByText(MOCK_SONGS[1].title));
    expect(useMusicStore.getState().currentSongId).toBe(MOCK_SONGS[1].id);
    expect(useMusicStore.getState().isPlaying).toBe(true);
    expect(useMusicStore.getState().isNowPlayingOpen).toBe(true);
    expect(container.querySelector('audio')).toBe(audioBefore);

    // 首次 Esc 仅收起队列抽屉，不退出全屏浮层
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      within(dialog).queryByRole('region', { name: '当前播放队列抽屉' }),
    ).not.toBeInTheDocument();
    expect(useMusicStore.getState().isNowPlayingOpen).toBe(true);

    // 再次 Esc 收起全屏浮层
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useMusicStore.getState().isNowPlayingOpen).toBe(false);
  });
});
