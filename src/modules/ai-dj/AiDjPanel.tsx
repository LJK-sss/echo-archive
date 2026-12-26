import { requestAI } from '../../services/intelligence';
import { countDj } from '../../services/djUsage';
import { Info } from 'lucide-react';
import { semanticRecall } from '../../services/semantic';
import { authorize, reserve, useAI } from '../../services/intelligence';
import { describe, parseIntent, type Plan } from '../../utils/djIntent';
import { recall, read, remember, clearMemory, findSongs } from '../../services/djMemory';
import { useLearning } from '../../services/learning';
import { moods } from '../library/metadata';
import { Check, ListPlus } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { retrieve } from '../../utils/retrieve';

export function AiDjPanel() {
  const songs = useMusicStore((s) => s.songs);
  const current = useMusicStore((s) => s.currentSongId);
  const queue = useMusicStore((s) => s.queue);
  const actions = useMusicStore.getState();
  const [prompt, setPrompt] = useState('');
  const [query, setQuery] = useState('');
  const cloud = useAI((s) => s.cloud);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const [plan, setPlan] = useState<Plan>();
  const [editing, edit] = useState(false);
  const learning = useLearning((s) => s.enabled);
  const local = loading ? [] : plan ? findSongs(plan, songs) : retrieve(query, songs);
  async function interpret(force = false) {
    const text = prompt.trim();
    if (!text || loading) return;
    search(text);
    const id = version.current;
    const cached = learning && !force ? recall(text) : undefined;
    if (cached && findSongs(cached, songs).length) {
      countDj('exact');
      setPlan(cached);
      setNotice('本地记忆 · 未调用模型');
      return;
    }
    setLoading(true);
    try {
      if (learning && !force) {
        const hit = await semanticRecall(text, songs, read()).catch(() => undefined);
        if (id !== version.current) return;
        if (hit && findSongs(hit, songs).length) {
          countDj('semantic');
          setPlan({ ...hit, scene: '' });
          setNotice('本地语义匹配 · 未调用模型');
          return;
        }
      }
      if (!authorize()) {
        countDj('local');
        setNotice('仅本地匹配 · 可在设置中开启自动云端分析');
        return;
      }
      reserve();
      const response = await requestAI('/api/dj', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'intent', query: text }),
        signal: AbortSignal.timeout(22000),
      });
      if (response.status === 422 && id === version.current) {
        countDj('fallback');
        setNotice('部分条件无法确认，已切换到本地搜索，请核对筛选条件');
        return;
      }
      if (!response.ok) throw Error();
      const next = parseIntent(await response.json());
      if (id !== version.current) return;
      countDj('cloud');
      setPlan(next);
      const saved = useLearning.getState().enabled && remember(text, next);
      setNotice('AI 理解 · 本地选歌' + (saved ? ' · 已记住' : ''));
    } catch (error) {
      if (id === version.current) {
        countDj('fallback');
        setNotice(
          error instanceof Error && error.message.includes('上限')
            ? '已达调用上限，已使用本地匹配'
            : '模型未能解析，已改用本地匹配',
        );
      }
    } finally {
      if (id === version.current) setLoading(false);
    }
  }
  const results = local;
  function search(text: string) {
    edit(false);
    setPlan(undefined);
    version.current++;
    setLoading(false);
    setPrompt(text);
    setQuery(text.trim());

    setNotice('');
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
            }}
          />
          <button
            aria-label="提交 AI 点歌"
            disabled={!prompt.trim() || loading}
            className="accent-btn rounded-full px-6 py-3 text-sm text-white disabled:opacity-50"
          >
            {loading ? '处理中…' : 'AI 点歌'}
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="mr-auto opacity-80">
            {cloud === false
              ? '仅本地运行，可在设置中管理智能设置。'
              : learning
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

                          countDj('corrected');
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
          {results.map(({ song, reason, detail }) => (
            <div key={song.id} className="relative border-t border-slate-400/15 ">
              <button
                aria-label={'播放 ' + song.title}
                aria-current={current === song.id}
                className="block w-full break-words rounded-xl py-4 pl-3 pr-24 text-left transition hover:bg-slate-400/10 active:bg-slate-400/20 focus-visible:ring-2 aria-current:shadow-[inset_3px_0_var(--accent)]"
                onClick={() => actions.playSong(song.id)}
              >
                <strong className={current === song.id ? 'accent-text' : ''}>
                  {song.title}
                </strong>
                <span className="mt-1 block text-xs opacity-75">{reason}</span>
              </button>
              <details className="group">
                <summary
                  title="推荐依据"
                  aria-label={'推荐依据 ' + song.title}
                  className="absolute right-12 top-4 grid size-11 cursor-pointer list-none place-items-center rounded-full opacity-70 hover:bg-slate-400/15 group-open:opacity-100 focus-visible:ring-2"
                >
                  <Info size={17} />
                </summary>
                <div className="mr-24 mb-3 space-y-1 rounded-xl bg-slate-400/10 p-3 text-xs leading-5">
                  <p>{detail || reason}</p>
                  {song.moods.length > 0 && (
                    <p>
                      情绪标签 · {song.moods.join('、')}（
                      {song.moodOrigin
                        ? (
                            {
                              listen: '听后标注',
                              edit: '手动编辑',
                              accept: '逐首采纳',
                              batch: '批量采纳',
                            } as const
                          )[song.moodOrigin]
                        : song.autoMoods
                          ? '自动推断'
                          : '曲库记录'}
                      ）
                    </p>
                  )}
                  {song.genres?.length ? (
                    <p>
                      曲风 · {song.genres.join('、')}（
                      {song.genresOrigin === 'file'
                        ? '文件标签'
                        : song.genresOrigin === 'model'
                          ? '模型推断'
                          : song.genresOrigin === 'manual'
                            ? '手动编辑'
                            : '曲库记录'}
                      ）
                    </p>
                  ) : null}
                  {!!song.languageInferred && <p>语种为自动推断</p>}
                </div>
              </details>
              <button
                aria-label={
                  (queue.includes(song.id) ? '已入队 ' : '加入队列 ') + song.title
                }
                disabled={queue.includes(song.id)}
                className="absolute right-1 top-4 grid h-11 w-11 place-items-center rounded-full transition hover:bg-slate-400/20 active:scale-95 focus-visible:ring-2 disabled:opacity-50"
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
