import {
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import type { PlayMode } from '../../types/music';
import { formatDisplayTime } from '../../utils/lrc';

const PLAY_MODE_LABEL: Record<PlayMode, string> = {
  sequence: '列表循环',
  single: '单曲循环',
  shuffle: '随机播放',
};

export function GlobalPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const countedSongRef = useRef<string | null>(null);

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
  const incrementPlayCount = useMusicStore((s) => s.incrementPlayCount);
  const handleAudioError = useMusicStore((s) => s.handleAudioError);
  const openLyricsModal = useMusicStore((s) => s.openLyricsModal);
  const openNowPlaying = useMusicStore((s) => s.openNowPlaying);
  const showToast = useMusicStore((s) => s.showToast);

  useEffect(() => {
    countedSongRef.current = null;
  }, [currentSongId]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
  }, [volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      if (Math.abs(audio.currentTime - currentTime) > 0.08) {
        audio.currentTime = currentTime;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekVersion]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) {
      if (audio) audio.pause();
      return;
    }

    if (isPlaying) {
      const playPromise = audio.play();
      if (playPromise) {
        playPromise.catch(() => {
          // 浏览器自动播放限制时不抛出未捕获异常
        });
      }
      if (countedSongRef.current !== currentSong.id && !currentSong.isDemoBrokenAudio) {
        countedSongRef.current = currentSong.id;
        incrementPlayCount(currentSong.id);
      }
    } else {
      audio.pause();
    }
  }, [isPlaying, currentSong, incrementPlayCount]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        setCurrentTime(audio.currentTime);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [isPlaying, setCurrentTime]);

  const ModeIcon =
    playMode === 'single' ? Repeat1 : playMode === 'shuffle' ? Shuffle : Repeat;

  return (
    <>
      {/* 全站唯一全局 <audio> 实例（严禁其他模块新建 <audio>） */}
      <audio
        ref={audioRef}
        src={currentSong?.audioUrl}
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          if (currentTime > 0 && Math.abs(audio.currentTime - currentTime) > 0.08) {
            audio.currentTime = currentTime;
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => nextSong(true)}
        onError={() => {
          if (currentSong) {
            handleAudioError(currentSong.id);
          }
        }}
      />

      <footer className="glass-player fixed bottom-3 left-3 right-3 z-40 h-[80px] rounded-2xl px-4 sm:px-6">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3 sm:w-64">
            <button
              type="button"
              onClick={() => {
                if (currentSong) openNowPlaying();
              }}
              title="点击展开全屏沉浸式播放浮层"
              className={`relative flex h-12 w-12 shrink-0 items-end justify-center gap-0.5 rounded-xl bg-gradient-to-br p-2 text-white shadow-lg transition hover:scale-105 ${
                currentSong?.coverGradient ?? 'from-slate-600 to-slate-800'
              }`}
            >
              {isPlaying ? (
                <>
                  <span className="eq-1 h-4 w-1 rounded-full bg-white" />
                  <span className="eq-2 h-5 w-1 rounded-full bg-white" />
                  <span className="eq-3 h-3 w-1 rounded-full bg-white" />
                </>
              ) : (
                <span className="self-center text-sm font-bold">♪</span>
              )}
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">
                {currentSong?.title ?? '未选择曲目'}
              </div>
              <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                {currentSong
                  ? `${currentSong.artist} · ${currentSong.language}`
                  : '等待播放'}
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-col items-center gap-1">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={cyclePlayMode}
                title={`播放模式：${PLAY_MODE_LABEL[playMode]}`}
                aria-label={`播放模式：${PLAY_MODE_LABEL[playMode]}`}
                className="rounded-full p-1.5 text-slate-600 transition hover:bg-black/10 dark:text-slate-300 dark:hover:bg-white/10"
              >
                <ModeIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={prevSong}
                aria-label="上一首"
                className="rounded-full p-1.5 text-slate-700 transition hover:bg-black/10 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-white shadow-lg transition hover:scale-105 dark:bg-white dark:text-slate-900"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => nextSong(false)}
                aria-label="下一首"
                className="rounded-full p-1.5 text-slate-700 transition hover:bg-black/10 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>
            <div className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {formatDisplayTime(currentTime)} /{' '}
              {formatDisplayTime(currentSong?.durationSec ?? 0)}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 sm:w-56">
            <button
              type="button"
              onClick={() => {
                if (currentSong) openLyricsModal(currentSong.id);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/15 text-xs font-semibold hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
            >
              词
            </button>
            <button
              type="button"
              onClick={() => showToast('info', `当前队列共 ${queue.length} 首曲目`)}
              className="flex items-center gap-1.5 rounded-lg border border-black/15 px-2.5 py-1 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10"
            >
              <ListMusic className="h-3.5 w-3.5" />
              <span>{queue.length}</span>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
