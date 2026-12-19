import { Check, ListPlus, Sparkles } from 'lucide-react';
import { useState, useRef } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { retrieve } from '../../utils/retrieve';

export function AiDjPanel() {
  const songs = useMusicStore((s) => s.songs);
  const current = useMusicStore((s) => s.currentSongId);
  const queue = useMusicStore((s) => s.queue);
  const actions = useMusicStore.getState();
  const [prompt, setPrompt] = useState('');
  const [query, setQuery] = useState('');
  const [rank, setRank] = useState<{ id: string; reason: string }[]>([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const version = useRef(0);
  const local = retrieve(query, songs);
  const ranked = rank.flatMap((r) => {
    const match = local.find((m) => m.song.id === r.id);
    return match ? [{ ...match, reason: r.reason }] : [];
  });
  const results = [
    ...ranked,
    ...local.filter((m) => !ranked.some((r) => r.song.id === m.song.id)),
  ];
  function search(text: string) {
    version.current++;
    setLoading(false);
    setPrompt(text);
    setQuery(text.trim());
    setRank([]);
    setNotice('');
  }
  async function enhance() {
    if (
      !confirm(
        '将点歌描述及最多 10 首候选歌曲的歌名、歌手、语种、年份和标签发送给已配置的模型，用于排序和生成推荐理由。可能产生费用，继续吗？',
      )
    )
      return;
    const request = ++version.current;
    setRank([]);
    setLoading(true);
    setNotice('');
    try {
      const candidates = local.map(({ song, reason }, index) => ({
        index,
        title: song.title.slice(0, 80),
        info: [reason, ...song.moods, ...(song.genres ?? [])].join(' · ').slice(0, 140),
      }));
      const response = await fetch('/api/dj', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, candidates }),
        signal: AbortSignal.timeout(22000),
      });
      if (!response.ok) throw Error();
      const data: { index: number; reason: string }[] = await response.json();
      if (!Array.isArray(data) || !data.length) throw Error();
      if (new Set(data.map((x) => x.index)).size !== data.length) throw Error();
      if (request === version.current) {
        setRank(
          data.map((item) => {
            if (
              !Number.isInteger(item?.index) ||
              !local[item.index] ||
              typeof item.reason !== 'string' ||
              !item.reason.trim()
            )
              throw Error();
            return { id: local[item.index].song.id, reason: item.reason };
          }),
        );
        setNotice('已按模型建议排序');
      }
    } catch {
      if (request === version.current) setNotice('模型暂时不可用，显示本地匹配。');
    } finally {
      if (request === version.current) setLoading(false);
    }
  }
  return (
    <section className="space-y-5">
      <div className="glass-panel space-y-5 rounded-3xl p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold">发现 / AI 场景点歌</h2>
        <form
          className="flex flex-wrap gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            search(prompt);
          }}
        >
          <input
            className="min-w-0 flex-1 basis-60 rounded-xl border border-slate-400/30 bg-black/5 p-3"
            maxLength={300}
            value={prompt}
            aria-label="点歌描述"
            placeholder="想听 2000 到 2015 年的国语歌，怀旧一点"
            onChange={(e) => {
              version.current++;
              setLoading(false);
              setPrompt(e.target.value);
              setQuery('');
              setRank([]);
            }}
          />
          <button
            disabled={!prompt.trim()}
            className="accent-btn rounded-full px-6 py-3 text-sm text-white disabled:opacity-50"
          >
            本地点歌
          </button>
        </form>
      </div>
      {query && (
        <div className="glass-panel rounded-2xl p-5">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <h3 className="mr-auto font-semibold">
              {query} · {results.length} 首
            </h3>
            {!!results.length && (
              <>
                <button
                  disabled={loading}
                  className="accent-text flex items-center gap-1 rounded-full p-2"
                  onClick={enhance}
                >
                  <Sparkles size={16} />
                  {loading ? '正在排序…' : '模型增强'}
                </button>
                <button
                  className="accent-btn rounded-full px-4 py-2 text-white"
                  onClick={() => actions.playQueue(results.map((r) => r.song.id))}
                >
                  播放全部
                </button>
              </>
            )}
          </div>
          <p role="status" className="my-2 text-xs opacity-75">
            {results.length
              ? notice || '本地匹配'
              : '没有匹配曲目，可放宽语种、年份或曲风限制。'}
          </p>
          {results.map(({ song, reason }) => (
            <div key={song.id} className="relative border-t border-slate-400/15">
              <button
                aria-label={'播放 ' + song.title}
                aria-current={current === song.id}
                className="block w-full break-words rounded-xl py-4 pl-3 pr-14 text-left transition hover:bg-slate-400/10 active:bg-slate-400/20 focus-visible:ring-2 aria-current:shadow-[inset_3px_0_var(--accent)]"
                onClick={() => actions.playSong(song.id)}
              >
                <strong className={current === song.id ? 'accent-text' : ''}>
                  {song.title}
                </strong>
                <span className="mt-1 block text-xs opacity-75">{reason}</span>
              </button>
              <button
                aria-label={
                  (queue.includes(song.id) ? '已入队 ' : '加入队列 ') + song.title
                }
                disabled={queue.includes(song.id)}
                className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full transition hover:bg-slate-400/20 active:scale-95 focus-visible:ring-2 disabled:opacity-50"
                onClick={() => actions.addToQueue(song.id)}
              >
                {queue.includes(song.id) ? <Check size={20} /> : <ListPlus size={22} />}
              </button>{' '}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
