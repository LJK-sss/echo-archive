import { describe, parseIntent, type Plan } from '../../utils/djIntent';
import { recall, remember, clearMemory, findSongs } from '../../services/djMemory';
import { useLearning } from '../../services/learning';
import { moods } from '../library/metadata';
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
  const [plan, setPlan] = useState<Plan>();
  const [editing, edit] = useState(false);
  const learning = useLearning((s) => s.enabled);
  const local = plan ? findSongs(plan, songs) : retrieve(query, songs);
  async function interpret(force = false) {
    const text = prompt.trim();
    if (!text || loading) return;
    search(text);
    const id = version.current;
    const cached = learning && !force ? recall(text) : undefined;
    if (cached) {
      setPlan(cached);
      setNotice('本地记忆 · 未调用模型');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/dj', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'intent', query: text }),
        signal: AbortSignal.timeout(22000),
      });
      if (!response.ok) throw Error();
      const next = parseIntent(await response.json());
      if (id !== version.current) return;
      setPlan(next);
      const saved = useLearning.getState().enabled && remember(text, next);
      setNotice('AI 理解 · 本地选歌' + (saved ? ' · 已记住' : ''));
    } catch {
      if (id === version.current) setNotice('模型未能解析，已改用本地匹配');
    } finally {
      if (id === version.current) setLoading(false);
    }
  }
  const ranked = rank.flatMap((r) => {
    const match = local.find((m) => m.song.id === r.id);
    return match ? [{ ...match, reason: r.reason }] : [];
  });
  const results = [
    ...ranked,
    ...local.filter((m) => !ranked.some((r) => r.song.id === m.song.id)),
  ];
  function search(text: string) {
    edit(false);
    setPlan(undefined);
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
            void interpret();
          }}
        >
          <input
            className="min-w-0 flex-1 basis-60 rounded-xl border border-slate-400/30 bg-black/5 p-3"
            maxLength={300}
            value={prompt}
            aria-label="点歌描述"
            placeholder="想听 2000 到 2015 年的国语歌，怀旧一点"
            onChange={(e) => {
              edit(false);
              setPlan(undefined);
              version.current++;
              setLoading(false);
              setPrompt(e.target.value);
              setQuery('');
              setRank([]);
            }}
          />
          <button
            type="button"
            onClick={() => search(prompt)}
            disabled={!prompt.trim() || loading}
            className="px-2 text-sm disabled:opacity-50"
          >
            本地点歌
          </button>
          <button
            aria-label="提交 AI 点歌"
            disabled={!prompt.trim() || loading}
            className="accent-btn rounded-full px-6 py-3 text-sm text-white disabled:opacity-50"
          >
            {loading && !rank.length ? '处理中…' : 'AI 点歌'}
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="mr-auto opacity-80">
            {learning
              ? '优先使用本机记忆，未命中时仅发送点歌描述给模型，可能产生费用。'
              : '本地学习已关闭，AI 点歌每次仅发送描述，可能产生费用。'}
          </span>
          <button
            onClick={() => {
              if (confirm('清空本机点歌记忆？不会影响曲库和听后标注。')) {
                const ok = clearMemory();
                if (ok) search('');
                else alert('清空失败');
              }
            }}
          >
            清空点歌记忆
          </button>
        </div>
      </div>
      {loading && !plan && !notice && <p role="status">处理中…</p>}
      {query && !loading && (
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
            {notice || '本地匹配'}
            {!results.length && ' · 没有匹配曲目，可放宽条件。'}
          </p>
          {plan && (
            <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
              <span className="mr-auto">{describe(plan)}</span>
              <button className="accent-text" onClick={() => edit(!editing)}>
                {editing ? '完成' : '调整偏好'}
              </button>
              <button onClick={() => void interpret(true)}>重新理解</button>
              {editing && (
                <div className="flex w-full flex-wrap gap-2">
                  {moods.map((t) => {
                    const active = plan.moods.includes(t);
                    return (
                      <button
                        key={t}
                        aria-pressed={active}
                        disabled={
                          plan.exclude.includes(t) || (!active && plan.moods.length >= 10)
                        }
                        className="rounded-full bg-slate-400/15 px-3 py-2 aria-pressed:bg-indigo-700 aria-pressed:text-white disabled:opacity-40"
                        onClick={() => {
                          const next = {
                            ...plan,
                            moods: active
                              ? plan.moods.filter((x) => x !== t)
                              : [...plan.moods, t],
                          };
                          if (!describe(next)) {
                            setNotice('请先添加另一个偏好，再取消最后一项');
                            return;
                          }
                          setPlan(next);
                          setRank([]);
                          setNotice(
                            learning && remember(query, next)
                              ? '已记住你的调整'
                              : '已调整本次偏好',
                          );
                        }}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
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
