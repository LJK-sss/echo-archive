import { useState } from 'react';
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
export function StatsDashboard() {
  const songs = useMusicStore((s) => s.songs);
  const artists = count(songs.map((s) => s.artist).filter((a) => a !== '未知歌手'));
  const plays = new Map<string, number>();
  for (const s of songs)
    if (s.artist !== '未知歌手' && s.playCount)
      plays.set(s.artist, (plays.get(s.artist) ?? 0) + s.playCount);
  const [dimension, setDimension] = useState('语种');
  const [byArtist, setByArtist] = useState(false);
  const dimensions: Record<string, () => [string, number][]> = {
    语种: () => count(songs.filter((s) => s.vocal !== '纯音乐').map((s) => s.language)),
    情绪: () => count(songs.flatMap((s) => s.moods.filter((t) => !scenes.includes(t)))),
    场景: () => count(songs.flatMap((s) => s.moods.filter((t) => scenes.includes(t)))),
    曲风: () => count(songs.flatMap((s) => s.genres ?? [])),
    人声: () => count(songs.map((s) => s.vocal ?? '未知')),
    歌手: () => artists,
    专辑: () =>
      count(
        songs.filter((s) => s.album !== '待补充').map((s) => s.album + ' · ' + s.artist),
      ),
    发行年份: () => count(songs.map((s) => (s.year ? String(s.year) : '待补充'))),
  };
  const rows = dimensions[dimension]();
  const total = rows.reduce((sum, [, n]) => sum + n, 0);
  let end = 0;
  const stops = rows.slice(0, 5).map(([, n], i) => {
    const start = end;
    end += (100 * n) / total;
    return palette[i] + ' ' + start + '% ' + end + '%';
  });
  const ranking = byArtist
    ? [...plays]
        .sort((a, b) => b[1] - a[1])
        .map(([title, n]) => ({ title, n, id: '', artist: '', coverUrl: '' }))
    : songs
        .filter((s) => s.playCount > 0)
        .sort((a, b) => b.playCount - a.playCount)
        .slice(0, 5)
        .map((s) => ({ ...s, n: s.playCount }));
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

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="glass-panel min-w-0 rounded-3xl p-5">
          <header className="mb-4 flex items-center justify-between">
            <h3 className="font-bold">常听排行</h3>
            <div className="flex rounded-xl bg-slate-400/10 p-1 text-sm">
              {['歌曲', '歌手'].map((t, i) => (
                <button
                  key={t}
                  aria-pressed={byArtist === !!i}
                  onClick={() => setByArtist(!!i)}
                  className="rounded-lg px-3 py-1.5 hover:bg-slate-400/10 aria-pressed:bg-slate-400/25 aria-pressed:font-bold"
                >
                  {t}
                </button>
              ))}
            </div>
          </header>
          <ol className="max-h-80 overflow-auto">
            {ranking.map(({ title, n, id, artist, coverUrl }, i) => {
              const content = (
                <>
                  <span className="w-5 shrink-0 text-xs tabular-nums opacity-70">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  {!byArtist &&
                    (coverUrl ? (
                      <img
                        alt=""
                        src={coverUrl}
                        className="size-10 rounded-lg object-cover"
                      />
                    ) : (
                      <span className="accent-text grid size-10 shrink-0 place-items-center rounded-lg bg-slate-400/10">
                        <Disc3 size={20} />
                      </span>
                    ))}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{title}</p>
                    {artist ? (
                      <p className="truncate text-xs opacity-70">{artist}</p>
                    ) : (
                      <div className="mt-2 h-1 rounded-full bg-slate-400/10">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: (n / ranking[0].n) * 100 + '%' }}
                        />
                      </div>
                    )}
                  </div>
                  <span className="text-xs tabular-nums">{n} 次</span>
                </>
              );
              return (
                <li key={id || title}>
                  {byArtist ? (
                    <div className="flex h-16 items-center gap-3 px-2 text-sm">
                      {content}
                    </div>
                  ) : (
                    <button
                      className="flex h-16 w-full items-center gap-3 rounded-xl px-2 text-left text-sm hover:bg-slate-400/10"
                      onClick={() => useMusicStore.getState().playSong(id)}
                    >
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {!ranking.length && (
            <p className="py-12 text-center text-sm opacity-70">暂无播放记录</p>
          )}
        </section>
        <section className="glass-panel min-w-0 rounded-3xl p-5">
          <header className="mb-4 flex items-center justify-between">
            <h3 className="font-bold">曲库分布</h3>
            <select
              aria-label="分布维度"
              className="rounded-xl border border-slate-400/25 bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800"
              value={dimension}
              onChange={(e) => setDimension(e.target.value)}
            >
              {Object.keys(dimensions).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </header>
          {total ? (
            <div className="flex flex-col items-center gap-6 sm:min-h-72 sm:flex-row">
              <div className="relative grid size-36 shrink-0 place-content-center text-center">
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full"
                  style={{
                    background:
                      'conic-gradient(' +
                      [...stops, '#8491a5 ' + end + '% 100%'].join(',') +
                      ')',
                    maskImage: 'radial-gradient(circle,transparent 52%,black 53%)',
                  }}
                />
                <strong className="text-3xl">{rows.length}</strong>
                <span className="text-xs opacity-70">{dimension}分类</span>
              </div>
              <ol
                key={dimension}
                className="max-h-64 w-full min-w-0 overflow-auto pr-2 text-sm"
              >
                {rows.map(([name, n], i) => (
                  <li key={name} className="flex items-center gap-2 py-2.5">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: palette[i] ?? '#8491a5' }}
                    />
                    <span title={name} className="flex-1 truncate">
                      {name}
                    </span>
                    <span className="tabular-nums">{n} 首</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <p className="py-12 text-center text-sm opacity-70">暂无{dimension}数据</p>
          )}
          <p className="mt-3 text-xs opacity-70">
            {dimension === '语种'
              ? '不含纯音乐'
              : ['情绪', '场景', '曲风'].includes(dimension)
                ? '一首歌可计入多个分类'
                : ''}
            {rows.length > 5 ? ' · 灰色为其余分类' : ''}
          </p>
        </section>
      </div>
      <details className="space-y-4">
        <summary className="cursor-pointer rounded-xl px-3 py-3 text-sm font-semibold hover:bg-slate-400/10">
          学习记录与评估
        </summary>
        <LearningReport />
        <EvaluationReport />
      </details>
    </section>
  );
}
