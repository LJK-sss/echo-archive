import { Music } from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';

export function LibraryView() {
  const songs = useMusicStore((s) => s.songs);
  const activeShortcutId = useMusicStore((s) => s.activeShortcutId);
  const selectedMoods = useMusicStore((s) => s.selectedMoods);
  const statusFilter = useMusicStore((s) => s.statusFilter);

  const playSong = useMusicStore((s) => s.playSong);
  const openLyricsModal = useMusicStore((s) => s.openLyricsModal);
  const showToast = useMusicStore((s) => s.showToast);

  return (
    <section className="space-y-4">
      <div className="glass-panel rounded-3xl p-6 sm:p-8">
        <div className="accent-soft-bg accent-text mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
          <Music className="h-3.5 w-3.5" />
          <span>成员 B 模块占位 · 本地曲库总览与多维检索</span>
        </div>
        <h2 className="text-2xl font-extrabold tracking-tight">我的本地曲库</h2>
        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
          当前曲库共 {songs.length} 首 · 侧栏联动歌单：{activeShortcutId} · 心情筛选：
          {selectedMoods.length > 0 ? selectedMoods.join('/') : '无'} · 复核筛选：{statusFilter}
        </p>

        <div className="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (songs[0]) playSong(songs[0].id);
            }}
            className="accent-btn rounded-full px-5 py-2 text-xs font-semibold text-white"
          >
            测试播放第 1 首
          </button>
          <button
            type="button"
            onClick={() => {
              if (songs[0]) openLyricsModal(songs[0].id);
            }}
            className="rounded-full border border-black/10 bg-white/60 px-4 py-2 text-xs font-medium hover:bg-white/90 dark:border-white/15 dark:bg-white/10 dark:hover:bg-white/20"
          >
            测试打开歌词复核弹窗
          </button>
          <button
            type="button"
            onClick={() => showToast('success', '曲库占位交互与全局 showToast 契约正常')}
            className="rounded-full border border-black/10 bg-white/60 px-4 py-2 text-xs font-medium hover:bg-white/90 dark:border-white/15 dark:bg-white/10 dark:hover:bg-white/20"
          >
            测试 Toast 提示
          </button>
        </div>
      </div>
    </section>
  );
}
