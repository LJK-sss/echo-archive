import { X } from 'lucide-react';
import { useMemo } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { formatDisplayTime, parseLrc } from '../../utils/lrc';

export function LyricsModal() {
  const songs = useMusicStore((s) => s.songs);
  const lyricsModalSongId = useMusicStore((s) => s.lyricsModalSongId);
  const closeLyricsModal = useMusicStore((s) => s.closeLyricsModal);
  const showToast = useMusicStore((s) => s.showToast);

  const song = songs.find((s) => s.id === lyricsModalSongId) ?? null;
  const lines = useMemo(() => (song ? parseLrc(song.lrcRaw) : []), [song]);

  if (!song) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md">
      <div className="glass-modal flex max-h-[80vh] w-full max-w-xl flex-col rounded-3xl p-6">
        <div className="flex items-center justify-between border-b border-black/10 pb-3 dark:border-white/10">
          <div>
            <h3 className="text-base font-bold">{song.title}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              成员 B 模块占位 · 复核弹窗（已复用 lrc.ts 解析 {lines.length} 行歌词）
            </p>
          </div>
          <button
            type="button"
            onClick={closeLyricsModal}
            aria-label="关闭歌词弹窗"
            className="rounded-full p-1.5 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="my-4 flex-1 space-y-2 overflow-y-auto text-xs">
          {lines.map((line, idx) => (
            <li
              key={`${line.timeSec}-${idx}`}
              className="flex items-center gap-3 rounded-xl bg-black/5 px-3 py-2 dark:bg-white/5"
            >
              <span className="font-mono opacity-60">{formatDisplayTime(line.timeSec)}</span>
              <span>{line.text}</span>
            </li>
          ))}
        </ul>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              showToast('info', '歌词复核弹窗占位状态正常');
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
