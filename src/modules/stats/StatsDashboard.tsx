import { BarChart3 } from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';

export function StatsDashboard() {
  const songs = useMusicStore((s) => s.songs);
  const reviewedCount = songs.filter((s) => s.lyricsStatus === 'reviewed').length;
  const totalPlays = songs.reduce((sum, s) => sum + s.playCount, 0);

  return (
    <section className="space-y-4">
      <div className="glass-panel rounded-3xl p-6 sm:p-8">
        <div className="accent-soft-bg accent-text mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
          <BarChart3 className="h-3.5 w-3.5" />
          <span>成员 B 模块占位 · 数据统计看板</span>
        </div>
        <h2 className="text-2xl font-extrabold tracking-tight">曲库归档洞察</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">归档总曲目</div>
            <div className="mt-1 text-2xl font-extrabold">{songs.length} 首</div>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">已复核歌词</div>
            <div className="mt-1 text-2xl font-extrabold">
              {reviewedCount} / {songs.length}
            </div>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">累计播放次数</div>
            <div className="mt-1 text-2xl font-extrabold">{totalPlays} 次</div>
          </div>
        </div>
      </div>
    </section>
  );
}
