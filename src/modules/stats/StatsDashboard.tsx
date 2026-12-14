import { useMusicStore } from '../../store/useMusicStore';

export function StatsDashboard() {
  const songs = useMusicStore((s) => s.songs);
  const reviewedCount = songs.filter((s) => s.lyricsStatus === 'reviewed').length;
  const totalPlays = songs.reduce((sum, s) => sum + s.playCount, 0);
  const topSongs = songs
    .filter((song) => song.playCount > 0)
    .sort((first, second) => second.playCount - first.playCount)
    .slice(0, 5);
  const languages = Array.from(new Set(songs.map((song) => song.language)));

  return (
    <section className="space-y-4">
      <div className="glass-panel rounded-3xl p-6 sm:p-8">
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
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="glass-panel rounded-2xl p-5">
          <h3 className="mb-3 font-bold">播放次数前五</h3>
          {topSongs.length ? (
            <ol className="space-y-2 text-sm">
              {topSongs.map((song) => (
                <li className="flex justify-between gap-3" key={song.id}>
                  <span>{song.title}</span>
                  <span className="shrink-0">{song.playCount} 次</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm">还没有播放记录。</p>
          )}
        </section>
        <section className="glass-panel rounded-2xl p-5">
          <h3 className="mb-3 font-bold">语种分布</h3>
          {languages.length ? (
            <ul className="space-y-2 text-sm">
              {languages.map((language) => (
                <li className="flex justify-between gap-3" key={language}>
                  <span>{language}</span>
                  <span>
                    {songs.filter((song) => song.language === language).length} 首
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">曲库暂无歌曲。</p>
          )}
        </section>
      </div>
    </section>
  );
}
