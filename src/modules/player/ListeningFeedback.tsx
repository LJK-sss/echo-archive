import { useEffect, useState, type RefObject } from 'react';
import { X } from 'lucide-react';
import { useLearning, recordFeedback } from '../../services/learning';
import { useMusicStore } from '../../store/useMusicStore';
import { useJob } from '../../services/organize';
import { moods } from '../library/metadata';
import { normalizeMoods } from '../../utils/tags';
import type { Song } from '../../types/music';

function eligible(song: Song, now: number) {
  const state = useLearning.getState();
  return (
    state.reminders !== false &&
    (song.moodOrigin === 'batch' ||
      (!song.moodOrigin &&
        (song.autoMoods || (!song.moods.length && song.autoMoods !== false)))) &&
    (state.snoozed?.[song.id] ?? 0) <= now
  );
}
export function ListeningFeedback({
  audio,
}: {
  audio: RefObject<HTMLAudioElement | null>;
}) {
  const [id, show] = useState('');
  const [chosen, pick] = useState<string[]>([]);
  const [draft, input] = useState('');
  const song = useMusicStore((s) => (id ? s.songs.find((t) => t.id === id) : undefined));
  const reminders = useLearning((s) => s.reminders);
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
      if (seconds < el.duration * 0.8) return;
      counted = true;
      if (useJob.getState().rows.some((row) => row.id === current.id && row.group !== 0))
        return;
      const state = useLearning.getState();
      if (state.enabled)
        useLearning.setState({
          plays: { ...state.plays, [current.id]: (state.plays?.[current.id] ?? 0) + 1 },
        });
      const now = Date.now();
      if (
        !eligible(current, now) ||
        document.querySelector('dialog[open],[data-listening]') ||
        document.hidden
      )
        return;
      const count = Number(sessionStorage.getItem('echo-asks') || 0);
      if (
        count >= 3 ||
        now - Number(sessionStorage.getItem('echo-asked-at') || 0) < 300000
      )
        return;
      sessionStorage.setItem('echo-asks', String(count + 1));
      sessionStorage.setItem('echo-asked-at', String(now));
      useLearning.setState({
        snoozed: { ...state.snoozed, [current.id]: now + 7 * 86400000 },
      });
      pick([]);
      input('');
      show(current.id);
    }
    el.addEventListener('loadstart', reset);
    el.addEventListener('timeupdate', tick);
    return () => {
      el.removeEventListener('loadstart', reset);
      el.removeEventListener('timeupdate', tick);
    };
  }, [audio]);
  useEffect(() => {
    if (!id) return;
    const t = setTimeout(() => show(''), 45000);
    return () => clearTimeout(t);
  }, [id]);
  if (!song || reminders === false || !eligible(song, Infinity)) return null;
  const normalized = normalizeMoods([...chosen, draft]);
  const tags = normalized.tags;
  function submit() {
    const state = useMusicStore.getState();
    const latest = state.songs.find((s) => s.id === id);
    if (!latest || !eligible(latest, Infinity) || !tags.length) return;
    recordFeedback(latest, tags, true, true);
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
    show('');
    state.showToast('success', '已保存你的心情标签');
  }
  return (
    <aside
      data-listening
      aria-label="听后标注"
      className="glass-modal fixed bottom-36 right-3 z-50 max-h-[60dvh] w-[min(24rem,94vw)] space-y-3 overflow-auto rounded-2xl border border-slate-400/30 p-4 text-sm shadow-2xl md:bottom-28 md:right-6"
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="truncate">听《{song.title}》是什么感觉？</strong>
        <button
          aria-label="稍后再说"
          className="rounded-full p-2 hover:bg-slate-400/20"
          onClick={() => show('')}
        >
          <X size={18} />
        </button>
      </div>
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
            useLearning.setState({ reminders: false });
            show('');
            useMusicStore.getState().showToast('success', '已关闭，可在统计页重新开启');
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
