import { AlertCircle, ListMusic, Music2, RotateCcw, Trash2, X } from 'lucide-react';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import type { Song } from '../../types/music';
import { formatDisplayTime } from '../../utils/lrc';

interface PlayQueueDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  excludeRef?: RefObject<HTMLElement | null>;
  positionClassName?: string;
  closedTranslateClass?: string;
  disableEscapeClose?: boolean;
}

/**
 * 悬浮毛玻璃「当前播放队列抽屉」：
 * - 默认固定于底栏正上方（约 360px 宽、最大高度 420px、z-[45]），支持在全屏浮层内复用定位
 * - 支持重装全部演示曲目、点击切歌、当前曲目主题微光与动态音符高亮、单曲移出队列及清空
 */
export function PlayQueueDrawer({
  isOpen,
  onClose,
  triggerRef,
  excludeRef,
  positionClassName = 'fixed bottom-[96px] right-3 z-[45] max-h-[420px] sm:right-4',
  closedTranslateClass = 'translate-y-3',
  disableEscapeClose = false,
}: PlayQueueDrawerProps) {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const [entered, setEntered] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, string>>({});

  const songs = useMusicStore((s) => s.songs);
  const queue = useMusicStore((s) => s.queue);
  const currentSongId = useMusicStore((s) => s.currentSongId);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const isNowPlayingOpen = useMusicStore((s) => s.isNowPlayingOpen);
  const lyricsModalSongId = useMusicStore((s) => s.lyricsModalSongId);

  const playSong = useMusicStore((s) => s.playSong);
  const removeFromQueue = useMusicStore((s) => s.removeFromQueue);
  const clearQueue = useMusicStore((s) => s.clearQueue);
  const reloadDemoQueue = useMusicStore((s) => s.reloadDemoQueue);

  const queueSongs = useMemo(() => {
    const songMap = new Map(songs.map((song) => [song.id, song]));
    return queue
      .map((id) => songMap.get(id))
      .filter((song): song is Song => Boolean(song));
  }, [songs, queue]);

  useEffect(() => {
    if (!isOpen) {
      setEntered(false);
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      setEntered(true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (drawerRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      if (excludeRef?.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        !disableEscapeClose &&
        e.key === 'Escape' &&
        !isNowPlayingOpen &&
        !lyricsModalSongId
      ) {
        onClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    if (!disableEscapeClose) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      if (!disableEscapeClose) {
        window.removeEventListener('keydown', handleKeyDown);
      }
    };
  }, [
    isOpen,
    onClose,
    triggerRef,
    excludeRef,
    isNowPlayingOpen,
    lyricsModalSongId,
    disableEscapeClose,
  ]);

  if (!isOpen) return null;

  return (
    <div
      ref={drawerRef}
      role="region"
      aria-label="当前播放队列抽屉"
      className={`glass-modal flex w-[360px] max-w-[calc(100vw-1.5rem)] flex-col rounded-2xl p-4 backdrop-blur-xl ring-1 ring-white/15 transition-all duration-200 ease-out ${positionClassName} ${
        entered ? 'translate-y-0 opacity-100' : `${closedTranslateClass} opacity-0`
      }`}
    >
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2 border-b border-black/10 pb-2.5 dark:border-white/10">
        <div className="flex min-w-0 items-center gap-2">
          <ListMusic className="accent-text h-4 w-4 shrink-0" />
          <h3 className="truncate text-xs font-bold tracking-wide text-slate-700 dark:text-slate-200">
            当前播放队列 (共 {queueSongs.length} 首)
          </h3>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={reloadDemoQueue}
            title="重装全部演示曲目"
            className="inline-flex items-center gap-1 rounded-lg bg-black/5 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-black/10 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20"
          >
            <RotateCcw className="h-3 w-3" />
            <span>重装全部演示曲目</span>
          </button>

          <button
            type="button"
            disabled={queueSongs.length === 0}
            onClick={clearQueue}
            title="清空队列"
            aria-label="清空"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-black/5 hover:text-rose-500 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-white/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭播放队列"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-black/10 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {queueSongs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-black/5 text-slate-400 dark:bg-white/10">
            <ListMusic className="h-5 w-5" />
          </div>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
            播放队列为空
          </p>
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
            可一键恢复预置演示曲目，或前往曲库/AI点歌添加
          </p>
          <button
            type="button"
            onClick={reloadDemoQueue}
            className="accent-btn mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重装全部演示曲目</span>
          </button>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {queueSongs.map((song, idx) => {
            const isCurrent = song.id === currentSongId;
            const hasCoverImage =
              Boolean(song.coverUrl) && failedCovers[song.id] !== song.coverUrl;
            return (
              <li
                key={song.id}
                style={
                  isCurrent
                    ? { boxShadow: '0 0 18px -6px var(--accent-glow)' }
                    : undefined
                }
                className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition ${
                  isCurrent
                    ? 'accent-soft-bg accent-text font-semibold ring-1 ring-white/15'
                    : 'text-slate-700 hover:bg-black/5 dark:text-slate-200 dark:hover:bg-white/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => playSong(song.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div
                    className={`relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br text-[11px] font-bold text-white shadow-sm ring-1 ring-black/10 dark:ring-white/10 ${song.coverGradient}`}
                  >
                    {hasCoverImage ? (
                      <>
                        <img
                          src={song.coverUrl}
                          alt={`${song.title} 封面`}
                          loading="lazy"
                          onError={() =>
                            setFailedCovers((prev) => ({
                              ...prev,
                              [song.id]: song.coverUrl ?? '',
                            }))
                          }
                          className="h-full w-full object-cover"
                        />
                        {isCurrent && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                            {isPlaying ? (
                              <span
                                className="flex h-3.5 items-end gap-[2px]"
                                data-testid="queue-playing-indicator"
                              >
                                <span className="eq-1 h-3.5 w-[2px] rounded-full bg-white" />
                                <span className="eq-2 h-3.5 w-[2px] rounded-full bg-white" />
                                <span className="eq-3 h-3.5 w-[2px] rounded-full bg-white" />
                              </span>
                            ) : (
                              <Music2 className="h-3.5 w-3.5 animate-pulse text-white" />
                            )}
                          </span>
                        )}
                      </>
                    ) : isCurrent && isPlaying ? (
                      <span
                        className="flex h-3.5 items-end gap-[2px]"
                        data-testid="queue-playing-indicator"
                      >
                        <span className="eq-1 h-3.5 w-[2px] rounded-full bg-white" />
                        <span className="eq-2 h-3.5 w-[2px] rounded-full bg-white" />
                        <span className="eq-3 h-3.5 w-[2px] rounded-full bg-white" />
                      </span>
                    ) : isCurrent ? (
                      <Music2 className="h-3.5 w-3.5 animate-pulse" />
                    ) : (
                      <span>{String(idx + 1).padStart(2, '0')}</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {isCurrent && (
                        <Music2
                          aria-hidden="true"
                          className={`h-3 w-3 shrink-0 ${isPlaying ? 'animate-bounce' : ''}`}
                        />
                      )}
                      <span className="truncate">{song.title}</span>
                      {song.isDemoBrokenAudio && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-500">
                          <AlertCircle className="h-2.5 w-2.5" />
                          坏轨
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] opacity-70">
                      {song.artist} · {formatDisplayTime(song.durationSec)}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => removeFromQueue(song.id)}
                  aria-label={`移出队列 ${song.title}`}
                  title="移出队列"
                  className="shrink-0 rounded-lg p-1 text-slate-400 opacity-75 transition hover:bg-black/10 hover:text-rose-500 hover:opacity-100 dark:hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
