import {
  ListMusic,
  Loader2,
  Maximize2,
  Pause,
  Play,
  ArrowRight,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { findActiveLrcIndex, parseLrc } from '../../utils/lrc';
import { PlayQueueDrawer } from './PlayQueueDrawer';
import { ProgressBar, VolumeControl } from './PlayerSliders';
import { PLAY_MODE_META, playerRuntime, useAudioDuration } from './playerShared';

export function GlobalPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const countedSongRef = useRef<string | null>(null);
  const prevSongIdRef = useRef<string | null>(null);
  const queueTriggerRef = useRef<HTMLButtonElement | null>(null);
  const playerBarRef = useRef<HTMLElement | null>(null);

  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [coverLoadError, setCoverLoadError] = useState(false);
  const handleCloseQueue = useCallback(() => setIsQueueOpen(false), []);

  const currentSong = useMusicStore((s) => s.currentSong);
  const currentSongId = useMusicStore((s) => s.currentSongId);
  const queue = useMusicStore((s) => s.queue);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const playMode = useMusicStore((s) => s.playMode);
  const currentTime = useMusicStore((s) => s.currentTime);
  const seekVersion = useMusicStore((s) => s.seekVersion);
  const volume = useMusicStore((s) => s.volume);

  const togglePlay = useMusicStore((s) => s.togglePlay);
  const nextSong = useMusicStore((s) => s.nextSong);
  const prevSong = useMusicStore((s) => s.prevSong);
  const cyclePlayMode = useMusicStore((s) => s.cyclePlayMode);
  const setCurrentTime = useMusicStore((s) => s.setCurrentTime);
  const seek = useMusicStore((s) => s.seek);
  const setVolume = useMusicStore((s) => s.setVolume);
  const incrementPlayCount = useMusicStore((s) => s.incrementPlayCount);
  const handleAudioError = useMusicStore((s) => s.handleAudioError);
  const resetConsecutiveErrors = useMusicStore((s) => s.resetConsecutiveErrors);
  const openLyricsModal = useMusicStore((s) => s.openLyricsModal);
  const setNowPlayingOpen = useMusicStore((s) => s.setNowPlayingOpen);

  const effectiveDuration = useAudioDuration(currentSong?.durationSec ?? 0);

  const parsedLines = useMemo(
    () => (currentSong ? parseLrc(currentSong.lrcRaw) : []),
    [currentSong],
  );
  const activeLyricIndex = findActiveLrcIndex(parsedLines, currentTime);
  const liveLyricText = useMemo(() => {
    if (!currentSong) return '选择曲目开始沉浸聆听';
    if (parsedLines.length === 0) return '暂无同步歌词';
    if (activeLyricIndex >= 0) {
      return parsedLines[activeLyricIndex].text;
    }
    return parsedLines[0].text;
  }, [currentSong, parsedLines, activeLyricIndex]);

  // 切歌或 loadTrackPaused / 清空队列时：先清理旧音轨状态并暂停，杜绝串音
  useEffect(() => {
    const audio = audioRef.current;
    if (prevSongIdRef.current !== currentSongId) {
      prevSongIdRef.current = currentSongId;
      countedSongRef.current = null;
      setIsBuffering(false);
      playerRuntime.setAudioDuration(0);
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    }
    if (!currentSongId && audio) {
      audio.pause();
      audio.currentTime = 0;
      setIsBuffering(false);
      playerRuntime.setAudioDuration(0);
    }
  }, [currentSongId]);

  useEffect(() => {
    setCoverLoadError(false);
  }, [currentSong?.id, currentSong?.coverUrl]);

  useEffect(() => {
    if (!isPlaying || !currentSongId) {
      setIsBuffering(false);
    }
  }, [isPlaying, currentSongId]);

  // 同步音量到全局唯一 <audio>
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
  }, [volume]);

  // 响应 seek() / loadTrackPaused / 单曲循环重播产生的 seekVersion 变更
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSongId) return;

    const targetTime =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? Math.min(currentTime, audio.duration)
        : Math.max(0, currentTime);

    if (
      Math.abs(audio.currentTime - targetTime) > 0.08 ||
      (targetTime === 0 && audio.currentTime > 0)
    ) {
      audio.currentTime = targetTime;
    }

    if (isPlaying && audio.paused) {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // 忽略浏览器自动播放策略限制
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekVersion]);

  // 响应 play() / pause() / 切歌后的播放状态同步与播放计数
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentSongId || !currentSong?.audioUrl) {
      audio.pause();
      return;
    }

    if (isPlaying) {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // 浏览器自动播放限制时不抛出未捕获异常
        });
      }
      if (countedSongRef.current !== currentSongId && !currentSong.isDemoBrokenAudio) {
        countedSongRef.current = currentSongId;
        incrementPlayCount(currentSongId);
      }
    } else {
      audio.pause();
    }
  }, [
    isPlaying,
    currentSongId,
    currentSong?.audioUrl,
    currentSong?.isDemoBrokenAudio,
    incrementPlayCount,
  ]);

  // 播放期间每 50ms 高频同步进度到 Store，供歌词工作台与沉浸浮层毫秒级对齐
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      const audio = audioRef.current;
      if (audio && !audio.paused && !playerRuntime.isSeeking()) {
        setCurrentTime(audio.currentTime);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [isPlaying, setCurrentTime]);

  const ModeIcon =
    playMode === 'single' ? Repeat1 : playMode === 'shuffle' ? Shuffle : ArrowRight;
  const modeMeta = PLAY_MODE_META[playMode];
  const showCoverImage = Boolean(currentSong?.coverUrl) && !coverLoadError;

  return (
    <>
      {/* 全站唯一全局 <audio> 实例（严禁其他模块新建 <audio>） */}
      <audio
        ref={audioRef}
        src={currentSong?.audioUrl}
        preload="metadata"
        onLoadStart={() => {
          if (isPlaying) {
            setIsBuffering(true);
          }
        }}
        onWaiting={() => {
          setIsBuffering(true);
        }}
        onCanPlay={() => {
          setIsBuffering(false);
        }}
        onPlay={(event) => {
          const audio = event.currentTarget;
          const state = useMusicStore.getState();
          if (!audio.paused && state.currentSongId && !state.isPlaying) state.play();
        }}
        onPlaying={() => {
          setIsBuffering(false);
          resetConsecutiveErrors();
        }}
        onPause={(event) => {
          const audio = event.currentTarget;
          const state = useMusicStore.getState();
          if (
            audio.paused &&
            !audio.ended &&
            !audio.error &&
            state.isPlaying &&
            audio.getAttribute('src') === state.currentSong?.audioUrl
          )
            state.pause();

          setIsBuffering(false);
        }}
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            playerRuntime.setAudioDuration(audio.duration);
          }
          if (currentTime > 0 && Math.abs(audio.currentTime - currentTime) > 0.08) {
            audio.currentTime = currentTime;
          }
        }}
        onDurationChange={(e) => {
          const audio = e.currentTarget;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            playerRuntime.setAudioDuration(audio.duration);
          }
        }}
        onTimeUpdate={(e) => {
          if (!playerRuntime.isSeeking()) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onEnded={() => {
          setIsBuffering(false);
          nextSong(true);
        }}
        onError={(e) => {
          setIsBuffering(false);
          if (currentSong && e.currentTarget.getAttribute('src')) {
            handleAudioError(currentSong.id);
          }
        }}
      />

      <PlayQueueDrawer
        isOpen={isQueueOpen}
        onClose={handleCloseQueue}
        triggerRef={queueTriggerRef}
        excludeRef={playerBarRef}
      />

      <footer
        ref={playerBarRef}
        className="glass-player fixed bottom-3 left-3 right-3 z-40 h-[82px] rounded-2xl px-4 backdrop-blur-xl ring-1 ring-white/15 sm:px-6"
      >
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 sm:gap-4">
          {/* 左栏：可点击展开全屏浮层的封面 + 歌名 + 播放态声波 + 歌手 + 单行实时歌词预览 */}
          <div className="flex min-w-0 items-center gap-3 sm:w-72 lg:w-80">
            <button
              type="button"
              disabled={!currentSong}
              onClick={() => {
                if (!currentSong) return;
                setIsQueueOpen(false);
                setNowPlayingOpen(true);
              }}
              title={currentSong ? '点击展开全屏沉浸式播放浮层' : '暂无播放曲目'}
              aria-label="展开全屏沉浸式播放浮层"
              className="group relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-900/90 p-[2px] text-white shadow-lg ring-1 ring-white/25 transition hover:scale-105 disabled:cursor-default disabled:hover:scale-100"
            >
              <div
                className={`relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-gradient-to-br animate-[spin_20s_linear_infinite] ${
                  currentSong?.coverGradient ?? 'from-slate-600 to-slate-800'
                }`}
                style={{
                  animationPlayState: isPlaying && currentSong ? 'running' : 'paused',
                }}
              >
                {showCoverImage ? (
                  <>
                    <img
                      src={currentSong?.coverUrl}
                      alt={`${currentSong?.title ?? '曲目'} 封面`}
                      onError={() => setCoverLoadError(true)}
                      className="h-full w-full object-cover"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute h-2.5 w-2.5 rounded-full bg-neutral-950/90 ring-2 ring-white/50"
                    />
                  </>
                ) : isPlaying ? (
                  <span className="flex h-4 items-end gap-0.5">
                    <span className="eq-1 h-4 w-1 rounded-full bg-white" />
                    <span className="eq-2 h-4 w-1 rounded-full bg-white" />
                    <span className="eq-3 h-4 w-1 rounded-full bg-white" />
                  </span>
                ) : (
                  <span className="text-sm font-bold">♪</span>
                )}
              </div>

              {currentSong && (
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 opacity-0 transition group-hover:opacity-100">
                  <Maximize2 className="h-4 w-4 text-white" />
                </span>
              )}
            </button>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {currentSong?.title ?? '未选择曲目'}
                </span>
                {isPlaying && currentSong && (
                  <span
                    aria-hidden="true"
                    data-testid="player-inline-wave"
                    className="flex h-3 shrink-0 items-end gap-[2px]"
                  >
                    <span
                      className="eq-1 h-3 w-[2px] rounded-full"
                      style={{ background: 'var(--accent)' }}
                    />
                    <span
                      className="eq-2 h-3 w-[2px] rounded-full"
                      style={{ background: 'var(--accent)' }}
                    />
                    <span
                      className="eq-3 h-3 w-[2px] rounded-full"
                      style={{ background: 'var(--accent)' }}
                    />
                  </span>
                )}
              </div>

              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {currentSong
                  ? `${currentSong.artist} · ${currentSong.language}`
                  : '等待播放'}
              </div>

              <div
                data-testid="player-live-lyric"
                className="truncate text-[11px] font-medium text-slate-600 dark:text-slate-300"
                title={liveLyricText}
              >
                <span className="accent-text mr-1">♪</span>
                <span>{liveLyricText}</span>
              </div>
            </div>
          </div>

          {/* 中栏：播放模式 + 上下曲 + 主播放键(含缓冲loading) + 分层 4px 进度条(isSeeking锁) */}
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1">
            <div className="flex items-center gap-2.5 sm:gap-3.5">
              <button
                type="button"
                onClick={cyclePlayMode}
                title={modeMeta.tooltip}
                aria-label={`播放模式：${modeMeta.label}`}
                className={`rounded-full p-1.5 transition hover:bg-black/10 dark:hover:bg-white/10 ${
                  playMode === 'sequence'
                    ? 'text-slate-600 dark:text-slate-300'
                    : 'accent-soft-bg accent-text'
                }`}
              >
                <ModeIcon className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={prevSong}
                disabled={queue.length === 0}
                title="上一首"
                aria-label="上一首"
                className="rounded-full p-1.5 text-slate-700 transition hover:bg-black/10 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <SkipBack className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                disabled={!currentSong && queue.length === 0}
                title={isPlaying ? '暂停' : '播放'}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-white shadow-lg transition hover:scale-105 active:scale-95 disabled:opacity-40 dark:bg-white dark:text-slate-900"
              >
                {isPlaying && isBuffering ? (
                  <Loader2
                    data-testid="player-buffering-spinner"
                    className="h-4 w-4 animate-spin"
                  />
                ) : isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                )}
              </button>

              <button
                type="button"
                onClick={() => nextSong(false)}
                disabled={queue.length === 0}
                title="下一首"
                aria-label="下一首"
                className="rounded-full p-1.5 text-slate-700 transition hover:bg-black/10 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            <ProgressBar
              currentTime={currentTime}
              duration={effectiveDuration}
              disabled={!currentSong}
              onSeek={seek}
              ariaLabel="播放进度"
              className="w-full max-w-lg"
            />
          </div>

          {/* 右栏：词入口 + 静音/音量滑块 + 播放队列按钮(带数量角标) */}
          <div className="flex items-center justify-end gap-2 sm:w-64 lg:w-72">
            <button
              type="button"
              disabled={!currentSong}
              onClick={() => {
                if (currentSong) openLyricsModal(currentSong.id);
              }}
              title="打开歌词工作台"
              aria-label="打开歌词工作台"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/15 text-xs font-semibold text-slate-700 transition hover:bg-black/5 disabled:opacity-40 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
            >
              词
            </button>

            <VolumeControl
              volume={volume}
              onVolumeChange={setVolume}
              className="hidden sm:flex"
            />

            <button
              ref={queueTriggerRef}
              type="button"
              onClick={() => setIsQueueOpen((open) => !open)}
              aria-expanded={isQueueOpen}
              aria-label="播放队列"
              title="播放队列"
              className={`relative flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                isQueueOpen
                  ? 'accent-soft-bg accent-text border-transparent'
                  : 'border-black/15 text-slate-700 hover:bg-black/5 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10'
              }`}
            >
              <ListMusic className="h-4 w-4" />
              <span
                data-testid="footer-queue-count"
                className="accent-btn -mr-1 inline-flex min-w-[18px] items-center justify-center rounded-full px-1 py-0.5 text-[10px] font-bold leading-none text-white"
              >
                {queue.length}
              </span>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
