import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { findActiveLrcIndex, parseLrc } from '../../utils/lrc';

export function NowPlayingOverlay() {
  const isNowPlayingOpen = useMusicStore((s) => s.isNowPlayingOpen);
  const closeNowPlaying = useMusicStore((s) => s.closeNowPlaying);
  const songs = useMusicStore((s) => s.songs);
  const currentSongId = useMusicStore((s) => s.currentSongId);
  const currentTime = useMusicStore((s) => s.currentTime);
  const setCurrentTime = useMusicStore((s) => s.setCurrentTime);

  const currentSong = songs.find((s) => s.id === currentSongId) ?? null;
  const lines = useMemo(
    () => (currentSong ? parseLrc(currentSong.lrcRaw) : []),
    [currentSong],
  );
  const activeIdx = findActiveLrcIndex(lines, currentTime);

  useEffect(() => {
    if (!isNowPlayingOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeNowPlaying();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNowPlayingOpen, closeNowPlaying]);

  if (!isNowPlayingOpen || !currentSong) return null;

  return (
    <div className="glass-modal fixed inset-0 z-50 flex flex-col p-6">
      <div className="flex items-center justify-between">
        <span className="accent-soft-bg accent-text rounded-full px-3 py-1 text-xs font-semibold">
          全屏沉浸式播放浮层 · 成员 A 模块占位（按 Esc 或点击收起）
        </span>
        <button
          type="button"
          onClick={closeNowPlaying}
          aria-label="收起全屏播放浮层"
          className="rounded-full border border-black/10 p-2 hover:bg-black/10 dark:border-white/15 dark:hover:bg-white/10"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      </div>

      <div className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-8 py-8 md:grid-cols-2">
        <div className="flex flex-col items-center gap-4 text-center">
          <div
            className={`flex h-64 w-64 items-center justify-center rounded-3xl bg-gradient-to-br ${currentSong.coverGradient} text-5xl font-bold text-white shadow-2xl`}
          >
            ♪
          </div>
          <div>
            <h2 className="text-2xl font-extrabold">{currentSong.title}</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {currentSong.artist} · {currentSong.album}
            </p>
          </div>
        </div>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto text-center">
          {lines.map((line, i) => (
            <button
              key={`${line.timeSec}-${i}`}
              type="button"
              onClick={() => setCurrentTime(line.timeSec, true)}
              className={`block w-full rounded-xl px-4 py-2 text-lg transition ${
                i === activeIdx
                  ? 'accent-text font-bold'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {line.text}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
