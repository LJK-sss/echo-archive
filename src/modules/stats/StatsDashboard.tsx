import { LearningReport } from './LearningReport';
import { EvaluationReport } from './EvaluationReport';
import { scenes } from '../library/metadata';
import { useMusicStore } from '../../store/useMusicStore';
import { Disc3, Headphones, Mic2, ListChecks } from 'lucide-react';
const palette = ['#fb7185', '#a78bfa', '#38bdf8', '#2dd4bf', '#fbbf24'];
function count(values: string[]) {
  const totals = new Map<string, number>();
  for (const value of values) totals.set(value, (totals.get(value) ?? 0) + 1);
  return [...totals].sort((a, b) => b[1] - a[1]);
}
function Ranking({
  title,
  rows,
  unit = '首',
  offset = 0,
}: {
  title: string;
  rows: [string, number][];
  unit?: string;
  offset?: number;
}) {
  const peak = rows[0]?.[1] || 1;
  return (
    <section className="glass-panel min-w-0 rounded-2xl p-5">
      <h3 className="mb-4 flex items-center gap-2 font-bold">
        <span className="h-4 w-1 rounded-full" style={{ background: palette[offset] }} />
        {title}
      </h3>
      <ol className="max-h-64 space-y-3 overflow-auto pr-2 text-sm">
        {rows.map(([name, n], i) => (
          <li key={i}>
            <div className="mb-1 flex justify-between gap-3">
              <span className="truncate" title={name}>
                {name}
              </span>
              <span className="shrink-0 text-xs tabular-nums opacity-80">
                {n} {unit}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-400/15">
              <div
                className="h-full rounded-full"
                style={{
                  width: (n / peak) * 100 + '%',
                  background: palette[(i + offset) % palette.length],
                }}
              />
            </div>
          </li>
        ))}
      </ol>
      {!rows.length && (
        <p className="text-sm opacity-70">
          {unit === '次' ? '还没有播放记录。' : '暂无分类数据'}
        </p>
      )}
    </section>
  );
}
export function StatsDashboard() {
  const songs = useMusicStore((s) => s.songs);
  const artists = count(songs.map((s) => s.artist).filter((a) => a !== '未知歌手'));
  const plays = new Map<string, number>();
  for (const s of songs)
    if (s.artist !== '未知歌手' && s.playCount)
      plays.set(s.artist, (plays.get(s.artist) ?? 0) + s.playCount);
  const cards = [
    ['归档总曲目', songs.length + ' 首', Disc3],
    [
      '已复核歌词',
      songs.filter((s) => s.lyricsStatus === 'reviewed').length + ' / ' + songs.length,
      ListChecks,
    ],
    ['累计播放次数', songs.reduce((sum, s) => sum + s.playCount, 0) + ' 次', Headphones],
    ['收录歌手', artists.length + ' 位', Mic2],
  ] as const;
  return (
    <section className="space-y-4">
      <div className="glass-panel rounded-3xl p-5 sm:p-7">
        <h2 className="text-2xl font-extrabold tracking-tight">曲库归档洞察</h2>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map(([label, value, Icon], i) => (
            <div
              key={label}
              className="rounded-2xl border border-slate-400/15 p-4"
              style={{
                background: 'linear-gradient(125deg,' + palette[i] + '20, transparent)',
              }}
            >
              <div className="flex items-center gap-2 text-xs">
                <Icon color={palette[i]} size={17} />
                {label}
              </div>
              <strong className="mt-2 block text-xl tabular-nums sm:text-2xl">
                {value}
              </strong>
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Ranking
          title="播放次数前五"
          unit="次"
          rows={songs
            .filter((s) => s.playCount > 0)
            .sort((a, b) => b.playCount - a.playCount)
            .slice(0, 5)
            .map((s) => [s.title + ' · ' + s.artist, s.playCount])}
        />
        <Ranking
          title="歌手播放排行"
          unit="次"
          offset={1}
          rows={[...plays].sort((a, b) => b[1] - a[1])}
        />
        <Ranking
          title="语种分布"
          offset={2}
          rows={count(songs.filter((s) => s.vocal !== '纯音乐').map((s) => s.language))}
        />
        <Ranking
          title="人声分布"
          offset={1}
          rows={count(songs.map((s) => s.vocal ?? '未知'))}
        />
        <Ranking
          title="情绪分布 · 可多选"
          offset={3}
          rows={count(
            songs.flatMap((s) => s.moods.filter((tag) => !scenes.includes(tag))),
          )}
        />
        <Ranking
          title="场景分布"
          offset={2}
          rows={count(
            songs.flatMap((s) => s.moods.filter((tag) => scenes.includes(tag))),
          )}
        />
        <Ranking
          title="发行年份"
          offset={4}
          rows={count(songs.map((s) => (s.year ? String(s.year) : '待补充')))}
        />
        <Ranking title="歌手收录曲数" offset={4} rows={artists} />
        <Ranking
          title="专辑收录曲数"
          offset={1}
          rows={count(
            songs
              .filter((s) => s.album !== '待补充')
              .map((s) => s.album + ' · ' + s.artist),
          )}
        />
        <Ranking title="曲风分布" rows={count(songs.flatMap((s) => s.genres ?? []))} />
      </div>
      <LearningReport />
      <EvaluationReport />
    </section>
  );
}
