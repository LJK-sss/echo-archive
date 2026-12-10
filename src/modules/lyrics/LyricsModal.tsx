import { Pause, Play, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { formatLrcTime, parseLrc } from '../../utils/lrc';

export function LyricsModal() {
  const songs = useMusicStore((s) => s.songs);
  const lyricsModalSongId = useMusicStore((s) => s.lyricsModalSongId);
  const currentSong = useMusicStore((s) => s.currentSong);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const currentTime = useMusicStore((s) => s.currentTime);

  const closeLyricsModal = useMusicStore((s) => s.closeLyricsModal);
  const loadTrackPaused = useMusicStore((s) => s.loadTrackPaused);
  const play = useMusicStore((s) => s.play);
  const pause = useMusicStore((s) => s.pause);
  const seek = useMusicStore((s) => s.seek);
  const showToast = useMusicStore((s) => s.showToast);

  const targetSong = songs.find((s) => s.id === lyricsModalSongId) ?? null;
  const lines = useMemo(
    () => (targetSong ? parseLrc(targetSong.lrcRaw) : []),
    [targetSong],
  );

  // 单轨防冲突协议：打开弹窗时若正在播其他曲目，自动暂停并切换为目标曲目就绪态
  useEffect(() => {
    if (!targetSong) return;
    if (currentSong?.id !== targetSong.id) {
      pause();
      loadTrackPaused(targetSong);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetSong?.id]);

  if (!targetSong) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md">
      <div className="glass-modal flex max-h-[80vh] w-full max-w-xl flex-col rounded-3xl p-6">
        <div className="flex items-center justify-between border-b border-black/10 pb-3 dark:border-white/10">
          <div>
            <h3 className="text-base font-bold">{targetSong.title}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              成员 B 歌词工作台占位 · 单轨联动时间 {formatLrcTime(currentTime)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => (isPlaying ? pause() : play())}
              aria-label={isPlaying ? '暂停试听' : '播放试听'}
              className="accent-btn flex h-8 w-8 items-center justify-center rounded-full text-white"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={closeLyricsModal}
              aria-label="关闭歌词弹窗"
              className="rounded-full p-1.5 hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <ul className="my-4 flex-1 space-y-2 overflow-y-auto text-xs">
          {lines.map((line, idx) => (
            <li key={`${line.timeSec}-${idx}`}>
              <button
                type="button"
                onClick={() => seek(line.timeSec)}
                className="flex w-full items-center gap-3 rounded-xl bg-black/5 px-3 py-2 text-left hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
              >
                <span className="font-mono opacity-60">
                  {formatLrcTime(line.timeSec)}
                </span>
                <span>{line.text}</span>
              </button>
            </li>
          ))}
        </ul>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              showToast('info', '歌词工作台占位与全局单轨播控协议正常');
              closeLyricsModal();
            }}
            className="accent-btn rounded-full px-4 py-1.5 text-xs font-semibold text-white"
          >
            关闭占位弹窗
          </button>
        </div>
      </div>
    </div>
  );
}
