import { flushStorage } from '../../services/archiveStorage';
import type { Example } from '../../services/learning';
import { useEffect, useState, type RefObject } from 'react';
import { X } from 'lucide-react';
import { useLearning, recordFeedback, freezeForSong } from '../../services/learning';
import {
  askEligible,
  askReason,
  recordAsk,
  ASK_LISTEN_SHARE,
  type AskReason,
} from '../../services/feedbackBudget';
import { useMusicStore } from '../../store/useMusicStore';
import { useJob } from '../../services/organize';
import { moods } from '../library/metadata';
import { normalizeMoods } from '../../utils/tags';
import type { Song } from '../../types/music';

type Saved = {
  prevSong: Song;
  added?: Example;
  evicted?: Example;
  outcome: 'confirmed' | 'modified';
  tags: string[];
};

function sameTags(a: string[], b: string[]) {
  const left = [...new Set(a)].sort().join('|');
  const right = [...new Set(b)].sort().join('|');
  return left === right;
}

export function ListeningFeedback({
  audio,
}: {
  audio: RefObject<HTMLAudioElement | null>;
}) {
  const [id, show] = useState('');
  const [reason, setReason] = useState<AskReason | 'each'>('sample');
  const [chosen, pick] = useState<string[]>([]);
  const [draft, input] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const song = useMusicStore((s) => (id ? s.songs.find((t) => t.id === id) : undefined));
  const reminders = useLearning((s) => s.reminders);
  function clearFreeze(songId: string) {
    const cur = useLearning.getState();
    if (!cur.pending?.[songId]) return;
    const next = { ...cur.pending };
    delete next[songId];
    useLearning.setState({ pending: Object.keys(next).length ? next : undefined });
  }
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    let counted = false;
    function reset() {
      counted = false;
    }
    function tick() {
      if (!el || counted || !Number.isFinite(el.duration) || !el.duration) return;
      const current = useMusicStore.getState().currentSong;
      if (!current || el.getAttribute('src') !== current.audioUrl) return;
      let seconds = 0;
      for (let i = 0; i < el.played.length; i++)
        seconds += el.played.end(i) - el.played.start(i);
      if (seconds < el.duration * ASK_LISTEN_SHARE) return;
      counted = true;
      if (useJob.getState().rows.some((row) => row.id === current.id && row.group !== 0))
        return;
      const state = useLearning.getState();
      if (state.enabled)
        useLearning.setState({
          plays: { ...state.plays, [current.id]: (state.plays?.[current.id] ?? 0) + 1 },
        });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['open'],
      });
      waiting = current.id;
      retry();
    }
    let waiting = '';
    function retry() {
      if (
        !waiting ||
        document.hidden ||
        document.querySelector('dialog[open],[data-listening]')
      )
        return;
      const current = useMusicStore.getState().songs.find((s) => s.id === waiting);
      observer.disconnect();
      waiting = '';
      const state = useLearning.getState();
      const now = Date.now();
      if (
        !current ||
        state.reminders === false ||
        !askEligible(current, state.snoozed, now)
      )
        return;
      const sampled = state.reminderMode === 'sample';
      const count = Number(sessionStorage.getItem('echo-asks') || 0);
      if (
        sampled &&
        (count >= 3 ||
          now - Number(sessionStorage.getItem('echo-asked-at') || 0) < 300000)
      )
        return;
      let why: AskReason | 'each' = askReason(
        current,
        state.askStats,
        now,
        state.snoozed,
      );
      if (!sampled && why !== 'divergence' && why !== 'first') why = 'each';
      if (why === 'none') return;
      if (sampled) {
        sessionStorage.setItem('echo-asks', String(count + 1));
        sessionStorage.setItem('echo-asked-at', String(now));
      }
      recordAsk('shown', current, now);
      const fresh = useLearning.getState();
      useLearning.setState({
        snoozed: { ...fresh.snoozed, [current.id]: now + 7 * 86400000 },
        pending: { ...fresh.pending, [current.id]: freezeForSong(current, now) },
      });
      pick([]);
      input('');
      setReason(why);
      setSaved(null);
      show(current.id);
    }
    // React may unmount a modal without dispatching its native close event.
    const observer = new MutationObserver(retry);
    document.addEventListener('visibilitychange', retry);
    el.addEventListener('loadstart', reset);
    el.addEventListener('timeupdate', tick);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', retry);
      el.removeEventListener('loadstart', reset);
      el.removeEventListener('timeupdate', tick);
    };
  }, [audio]);
  useEffect(() => {
    if (!id) return;
    const t = setTimeout(() => {
      recordAsk('skipped');
      clearFreeze(id);
      show('');
    }, 45000);
    return () => clearTimeout(t);
  }, [id]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 10000);
    return () => clearTimeout(t);
  }, [saved]);
  async function undo() {
    if (!saved) return;
    const state = useMusicStore.getState();
    const prev = saved.prevSong;
    const current = state.songs.find((s) => s.id === prev.id);
    setSaved(null);
    if (!current || current.moodOrigin !== 'listen' || current.moods !== saved.tags) {
      state.showToast('warning', '标签已经变化，已保留最新内容');
      return;
    }
    const { moods, rawMoods, autoMoods, moodOrigin, moodSuggestion } = prev;
    const songs = state.songs.map((s) =>
      s === current
        ? { ...s, moods, rawMoods, autoMoods, moodOrigin, moodSuggestion }
        : s,
    );
    useMusicStore.setState({
      songs,
      currentSong: songs.find((s) => s.id === state.currentSongId) ?? null,
    });
    const learning = useLearning.getState();
    const examples = learning.examples.filter((e) => e !== saved.added);
    if (saved.evicted && examples.length < learning.examples.length)
      examples.unshift(saved.evicted);
    const stats = learning.askStats;
    useLearning.setState({
      examples,
      askStats: stats
        ? { ...stats, [saved.outcome]: Math.max(0, stats[saved.outcome] - 1) }
        : stats,
    });
    try {
      await flushStorage();
    } catch {
      state.showToast('error', '撤销未能写入，请检查存储空间');
      return;
    }
    state.showToast('info', '已撤销这次听后标注');
  }
  if (saved) {
    return (
      <aside
        data-listening
        aria-label="听后标注"
        className="glass-modal fixed bottom-36 right-3 z-50 max-h-[60dvh] w-[min(24rem,94vw)] space-y-3 overflow-auto rounded-2xl border border-slate-400/30 p-4 text-sm shadow-2xl md:bottom-28 md:right-6"
      >
        <p className="text-xs opacity-75">已保存听后标注</p>
        <strong className="block truncate">
          《{saved.prevSong.title}》 · {saved.tags.join(' · ')}
        </strong>
        <div className="flex items-center justify-between">
          <span className="text-xs opacity-70">10 秒内可撤销</span>
          <button className="accent-btn rounded-full px-4 py-2 text-white" onClick={undo}>
            撤销
          </button>
        </div>
      </aside>
    );
  }
  if (
    !song ||
    reminders === false ||
    !askEligible(song, useLearning.getState().snoozed, Infinity)
  )
    return null;
  const normalized = normalizeMoods([...chosen, draft]);
  const tags = normalized.tags;
  async function submit() {
    const state = useMusicStore.getState();
    const latest = state.songs.find((s) => s.id === id);
    if (
      !latest ||
      !askEligible(latest, useLearning.getState().snoozed, Infinity) ||
      !tags.length
    )
      return;
    const before = useLearning.getState();
    const unchanged = sameTags(latest.moods, tags);
    recordFeedback(latest, tags, true, true);
    clearFreeze(id);
    const after = useLearning.getState().examples;
    const added = after !== before.examples ? after[after.length - 1] : undefined;
    const evicted =
      added && before.examples.length === 500 ? before.examples[0] : undefined;
    const songs = state.songs.map((s) =>
      s.id === id
        ? {
            ...s,
            moods: tags,
            ...(normalized.raw.length ? { rawMoods: normalized.raw } : {}),
            autoMoods: false,
            moodOrigin: 'listen' as const,
            moodSuggestion: null,
          }
        : s,
    );
    useMusicStore.setState({
      songs,
      currentSong: songs.find((s) => s.id === state.currentSongId) ?? null,
    });
    recordAsk(unchanged ? 'confirmed' : 'modified');
    show('');
    try {
      await flushStorage();
    } catch {
      state.showToast('error', '标注未能完整写入，请检查浏览器存储空间');
      return;
    }
    setSaved({
      prevSong: latest,
      added,
      evicted,
      outcome: unchanged ? 'confirmed' : 'modified',
      tags,
    });
    state.showToast('success', unchanged ? '已确认原有心情标签' : '已保存你的心情标签');
  }
  return (
    <aside
      data-listening
      aria-label="听后标注"
      className="glass-modal fixed bottom-36 right-3 z-50 max-h-[60dvh] w-[min(24rem,94vw)] space-y-3 overflow-auto rounded-2xl border border-slate-400/30 p-4 text-sm shadow-2xl md:bottom-28 md:right-6"
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="min-w-0 truncate">听《{song.title}》是什么感觉？</strong>
        <button
          aria-label="跳过"
          className="rounded-full p-2 hover:bg-slate-400/20"
          onClick={() => {
            recordAsk('skipped');
            clearFreeze(id);
            show('');
          }}
        >
          <X size={18} />
        </button>
      </div>
      <p className="text-xs opacity-70">
        {reason === 'divergence'
          ? '基础建议与个性化建议不一致，所以优先问你'
          : reason === 'first'
            ? '已听过半，首次邀请你标注。可在设置中调整提醒频率'
            : reason === 'each'
              ? '已听过半，这首歌还没有人工标注'
              : '随机抽样：只问少量歌曲，不会逐首追问'}
      </p>
      <div className="flex flex-wrap gap-2">
        {moods.map((t) => (
          <button
            key={t}
            aria-pressed={chosen.includes(t)}
            className="rounded-full bg-slate-400/15 px-3 py-2 aria-pressed:bg-[var(--accent)] aria-pressed:text-white"
            onClick={() =>
              pick(chosen.includes(t) ? chosen.filter((x) => x !== t) : [...chosen, t])
            }
          >
            {t}
          </button>
        ))}
      </div>
      <input
        aria-label="自定义心情"
        placeholder="其他感受（选填）"
        maxLength={20}
        className="w-full rounded-lg bg-slate-400/10 p-2"
        value={draft}
        onChange={(e) => input(e.target.value)}
      />
      <div className="flex items-center justify-between">
        <button
          className="p-2 text-xs opacity-80"
          onClick={() => {
            recordAsk('dismissed');
            clearFreeze(id);
            useLearning.setState({ reminders: false });
            show('');
            useMusicStore.getState().showToast('success', '已关闭，可在设置中重新开启');
          }}
        >
          不再提醒
        </button>
        <button
          disabled={!tags.length}
          onClick={submit}
          className="accent-btn rounded-full px-4 py-2 text-white disabled:opacity-40"
        >
          保存标签
        </button>
      </div>
    </aside>
  );
}
