import { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Sparkles, X } from 'lucide-react';
import { IconButton } from '../IconButton';
import { recommend, updateMood, useMoodJobs } from '../../services/mood';
import { useMusicStore } from '../../store/useMusicStore';
import type { Song } from '../../types/music';
import { flushStorage } from '../../services/archiveStorage';
import { moods } from './metadata';

function defaults(song: Song) {
  return (
    song.moodSuggestion?.tags.filter((t) => song.autoMoods || !song.moods.includes(t)) ??
    []
  );
}
function MoodRow({
  song,
  busy,
  chosen,
  setChosen,
}: {
  song: Song;
  busy: boolean;
  chosen: string[];
  setChosen: (tags: string[]) => void;
}) {
  const result = song.moodSuggestion;
  const fixed = song.autoMoods ? [] : song.moods;
  const [editing, setEditing] = useState(false);
  const options = editing ? moods : (result?.tags ?? []);
  return (
    <article className="space-y-2 rounded-2xl border border-slate-400/20 p-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-bold">{song.title}</h3>
          <p className="truncate text-xs opacity-70">
            {song.artist} · {song.album}
          </p>
        </div>
        <IconButton
          icon={RotateCcw}
          label={'重新分析 ' + song.title}
          disabled={busy}
          onClick={() => recommend([song.id])}
        />
      </div>
      {fixed.length > 0 && <p className="text-xs">已有标签 · {fixed.join(' · ')}</p>}
      {busy ? (
        <p role="status" className="accent-text">
          正在分析或排队…
        </p>
      ) : result ? (
        <>
          <p className="text-xs leading-5 opacity-80">
            {result.source === 'hybrid'
              ? '模型与本地综合'
              : result.source === 'fallback'
                ? '模型未返回有效建议，已使用本地结果'
                : '本地分析'}
            {result.evidence.length > 0
              ? ' · ' + result.evidence.slice(0, 4).join(' · ')
              : ''}
          </p>
          {result.tags.length > 0 && (
            <p className="text-xs opacity-75">
              建议依据 ·{' '}
              {result.hybrid &&
              result.tags.some(
                (t) => result.baseline?.includes(t) && result.hybrid?.includes(t),
              )
                ? '本地与混合建议有重合'
                : result.evidence.length
                  ? '本地有特征线索'
                  : '线索有限，请核对'}{' '}
              ·{' '}
              {song.moodOrigin === 'listen'
                ? '本人听后标注'
                : song.moodOrigin === 'batch'
                  ? '批量采纳'
                  : song.moodOrigin
                    ? '已人工确认'
                    : '尚未人工确认'}
            </p>
          )}
          {!result.tags.length && <p>线索不足，暂时没有推荐</p>}
          <div className="flex flex-wrap gap-2">
            {options.map((tag) => (
              <button
                key={tag}
                disabled={fixed.includes(tag)}
                aria-pressed={chosen.includes(tag) || fixed.includes(tag)}
                onClick={() =>
                  setChosen(
                    chosen.includes(tag)
                      ? chosen.filter((t) => t !== tag)
                      : [...chosen, tag],
                  )
                }
                className="inline-flex items-center gap-1 rounded-full bg-slate-400/15 px-3 py-1.5 text-xs aria-pressed:bg-[var(--accent)] aria-pressed:text-white disabled:opacity-50"
              >
                {result.tags.includes(tag) && <Sparkles size={12} />}
                {tag}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-end gap-4 text-xs">
            <button
              className="mr-auto"
              onClick={() => setEditing(true)}
              disabled={editing}
            >
              调整标签
            </button>
            <button onClick={() => updateMood(song.id)}>忽略</button>
            <button
              className="accent-btn inline-flex items-center gap-1 rounded-full px-4 py-2 text-white disabled:opacity-40"
              disabled={!chosen.length}
              onClick={() => updateMood(song.id, undefined, chosen)}
            >
              <Check size={14} />
              采纳所选
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs opacity-75">
          {result === null ? '已处理，可重新分析' : '点击重新分析获取建议'}
        </p>
      )}
    </article>
  );
}

export function MoodReview({ ids, close }: { ids: string[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const songs = useMusicStore((s) => s.songs).filter((s) => ids.includes(s.id));
  const busy = useMoodJobs((s) => s.busy);
  const [api, setApi] = useState<{ host: string; model: string }>();
  useEffect(() => {
    dialog.current?.showModal();
    fetch('/api/mood')
      .then((r) => r.json())
      .then((data) => {
        if (data?.model && data.host) setApi(data);
      })
      .catch(() => undefined);
  }, []);
  const pending = songs.filter((s) => busy.includes(s.id)).length;
  const [choices, choose] = useState(
    new Map<string, { result: Song['moodSuggestion']; tags: string[] }>(),
  );
  const selection = (song: Song) => {
    const item = choices.get(song.id);
    return item && item.result === song.moodSuggestion ? item.tags : defaults(song);
  };
  const ready = songs.filter(
    (song) =>
      song.moodSuggestion &&
      selection(song).length &&
      (song.moodOrigin === 'batch' ||
        (!song.moodOrigin &&
          (song.autoMoods || (!song.moods.length && song.autoMoods !== false)))),
  );
  const [saving, save] = useState(false);
  const [notice, notify] = useState('');
  async function acceptAll() {
    if (pending || saving || !ready.length) return;
    save(true);
    const updates = new Map(
      ready.map((song) => [
        song,
        {
          ...song,
          moods: [
            ...new Set([...(song.autoMoods ? [] : song.moods), ...selection(song)]),
          ],
          autoMoods: false,
          moodOrigin: 'batch' as const,
          moodSuggestion: null,
        },
      ]),
    );
    function replace(map: Map<Song, Song>) {
      useMusicStore.setState((state) => ({
        songs: state.songs.map((s) => map.get(s) ?? s),
        currentSong: state.currentSong
          ? (map.get(state.currentSong) ?? state.currentSong)
          : null,
      }));
    }
    replace(updates);
    try {
      await flushStorage();
      notify('已采纳 ' + ready.length + ' 首，保留人工标注');
      choose(new Map());
    } catch {
      replace(new Map([...updates].map(([old, next]) => [next, old])));
      notify('保存失败，请重试');
    } finally {
      save(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-label="情绪推荐"
      onCancel={(e) => (saving ? e.preventDefault() : close())}
      className="glass-modal m-auto max-h-[88dvh] w-[min(92vw,36rem)] rounded-3xl text-sm text-inherit backdrop:bg-black/60"
    >
      <div className="flex max-h-[88dvh] flex-col">
        <header className="space-y-3 border-b border-slate-400/20 p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="accent-text" size={20} />
            <h2 className="mr-auto text-lg font-bold">情绪推荐</h2>
            <IconButton disabled={saving} label="关闭情绪推荐" icon={X} onClick={close} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="mr-auto">
              {songs.length} 首 · {pending ? pending + ' 首分析中' : '本地优先'}
            </span>
            <button
              disabled={saving || !!pending}
              className="rounded-full bg-slate-400/15 px-3 py-2 disabled:opacity-50"
              onClick={() => recommend(ids)}
            >
              本地分析
            </button>
            <button
              disabled={saving || !api || !!pending}
              className="accent-btn rounded-full px-3 py-2 text-white disabled:opacity-50"
              onClick={() => {
                if (
                  api &&
                  confirm(
                    '将向 ' +
                      api.host +
                      ' 的 ' +
                      api.model +
                      ' 发送 ' +
                      songs.length +
                      ' 首歌的歌名、每首最多 600 字符歌词和音频特征摘要。服务商可能按用量收费。继续吗？',
                  )
                )
                  recommend(ids, true);
              }}
            >
              {api ? '模型增强' : '模型未配置'}
            </button>
            {songs.length > 1 && (
              <button
                disabled={saving || !!pending || !ready.length}
                className="accent-btn rounded-full px-3 py-2 text-white disabled:opacity-50"
                onClick={acceptAll}
              >
                {saving ? '保存中…' : '一键采纳（' + ready.length + '）'}
              </button>
            )}
          </div>
          {songs.length > 1 && (
            <p role="status" className="text-xs opacity-80">
              {notice || '仅采纳已勾选的建议，跳过人工标注和无建议的歌曲'}
            </p>
          )}
        </header>
        <div className="space-y-3 overflow-y-auto p-4">
          {songs.map((song) => (
            <MoodRow
              key={song.id + JSON.stringify(song.moodSuggestion) + busy.includes(song.id)}
              song={song}
              chosen={selection(song)}
              setChosen={(tags) =>
                choose((prev) =>
                  new Map(prev).set(song.id, { result: song.moodSuggestion, tags }),
                )
              }
              busy={busy.includes(song.id)}
            />
          ))}
        </div>
      </div>
    </dialog>
  );
}
