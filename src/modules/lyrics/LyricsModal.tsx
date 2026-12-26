import { CheckCircle2, Download, Minus, Pause, Play, Plus, Save, X } from 'lucide-react';
import { IconButton } from '../IconButton';
import { FileUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
import { flushStorage } from '../../services/archiveStorage';
import type { Song } from '../../types/music';
import {
  findActiveLrcIndex,
  formatLrcTime,
  parseLrc,
  serializeLrc,
  shiftLrcOffset,
  shiftSingleLrcLine,
  validateLrcRaw,
} from '../../utils/lrc';

export function LyricsModal() {
  const song = useMusicStore((state) =>
    state.songs.find((item) => item.id === state.lyricsModalSongId),
  );
  return song ? <LyricsEditor key={song.id} song={song} /> : null;
}

function LyricsEditor({ song }: { song: Song }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(song.lrcRaw);
  const [committed, setCommitted] = useState(song.lrcRaw);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState('');
  const playing = useMusicStore(
    (state) => state.currentSongId === song.id && state.isPlaying,
  );
  const [error, setError] = useState('');
  const store = useMusicStore();
  const lines = useMemo(() => parseLrc(draft), [draft]);
  const active =
    store.currentSongId === song.id ? findActiveLrcIndex(lines, store.currentTime) : -1;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const state = useMusicStore.getState();
    if (state.currentSongId !== song.id) {
      state.pause();
      state.loadTrackPaused(song);
    }
  }, [song]);

  function getValidDraft() {
    const check = validateLrcRaw(draft);
    const invalidSeconds = draft.split(/\r?\n/).findIndex((line) => {
      const stamp = /^\s*\[\d{1,3}:(\d{1,2})/.exec(line);
      return stamp !== null && Number(stamp[1]) >= 60;
    });
    const message = !check.valid
      ? (check.error ?? '歌词格式不正确')
      : invalidSeconds >= 0
        ? `第 ${invalidSeconds + 1} 行秒数应在 00–59 之间。`
        : '';
    setError(message);
    return message ? null : draft;
  }

  function close() {
    if (saving) return;
    if (draft !== committed && !window.confirm('关闭并放弃未保存的修改？')) return;
    store.closeLyricsModal();
  }

  function audition(time?: number) {
    const state = useMusicStore.getState();
    if (state.currentSongId !== song.id) state.loadTrackPaused(song);
    if (time !== undefined) state.seek(time);
    state.play();
  }

  function download() {
    const valid = getValidDraft();
    if (valid === null) return;
    const url = URL.createObjectURL(
      new Blob([valid], { type: 'text/plain;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${song.title.replace(/[<>:"/\\|?*]/g, '_')}.lrc`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function nudge(delta: number, index?: number) {
    setSavedAt('');
    const valid = getValidDraft();
    if (valid === null) return;
    setDraft(
      index === undefined
        ? shiftLrcOffset(valid, delta)
        : serializeLrc(shiftSingleLrcLine(lines, index, delta)),
    );
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="lyrics-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      className="glass-modal max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-auto rounded-3xl p-5 text-inherit backdrop:bg-black/70 sm:p-7"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="lyrics-title" className="text-xl font-bold">
            歌词工作台
          </h2>
          <p className="text-sm opacity-75">
            {song.title} · {song.artist}
          </p>
        </div>

        <IconButton icon={X} label="关闭" onClick={close} />
      </header>
      <div className="my-4 flex flex-wrap items-center gap-2 rounded-xl bg-slate-400/10 p-2 text-sm">
        <IconButton
          icon={playing ? Pause : Play}
          label={playing ? '暂停试听' : '播放试听'}
          onClick={() => (playing ? store.pause() : audition())}
        />
        <span className="tabular-nums tabular-nums">
          {formatLrcTime(store.currentSongId === song.id ? store.currentTime : 0)}
        </span>
        <span className="ml-auto text-xs opacity-75">整体调时 · 100 ms</span>
        <IconButton icon={Minus} label="整体提前 100 ms" onClick={() => nudge(-0.1)} />
        <IconButton icon={Plus} label="整体延后 100 ms" onClick={() => nudge(0.1)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          LRC 歌词
          <textarea
            value={draft}
            onChange={(event) => {
              setSavedAt('');
              setDraft(event.target.value);
              setError('');
            }}
            spellCheck={false}
            placeholder="[00:00.00]第一句"
            className="mt-2 block h-64 w-full resize-none leading-6 rounded-xl bg-black/10 p-3 tabular-nums dark:bg-black/30"
          />
        </label>
        <div>
          <h3 className="mb-2 text-sm font-medium">逐句试听</h3>
          <section
            aria-label="逐句试听"
            className="h-64 overflow-auto rounded-xl bg-black/10 p-3 dark:bg-black/30"
          >
            {lines.length ? (
              <ol className="space-y-2">
                {lines.map((line, index) => (
                  <li
                    key={index}
                    aria-current={index === active ? 'true' : undefined}
                    className={
                      index === active
                        ? 'accent-soft-bg flex items-center rounded-lg px-2 py-1'
                        : 'flex items-center px-2 py-1'
                    }
                  >
                    <button
                      type="button"
                      className="flex-1 text-left text-sm"
                      onClick={() => audition(line.timeSec)}
                    >
                      {formatLrcTime(line.timeSec)} {line.text}
                    </button>
                    <IconButton
                      icon={Minus}
                      label={'第 ' + (index + 1) + ' 句提前 100 ms'}
                      onClick={() => nudge(-0.1, index)}
                    />
                    <IconButton
                      icon={Plus}
                      label={'第 ' + (index + 1) + ' 句延后 100 ms'}
                      onClick={() => nudge(0.1, index)}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm">输入带时间戳的歌词后可逐句试听。</p>
            )}
          </section>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <footer className="mt-4 flex flex-wrap items-center justify-end gap-3">
        <div role="status" aria-live="polite" className="mr-auto text-sm">
          {!error &&
            (draft !== committed
              ? '有未保存的修改'
              : savedAt && (
                  <span className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 size={17} />
                    歌词已保存 · {savedAt}
                  </span>
                ))}
        </div>
        <label className="flex cursor-pointer items-center gap-2 rounded-full border border-slate-400/30 px-3 py-2 text-sm focus-within:ring-2">
          <FileUp size={16} />
          补充 LRC
          <input
            type="file"
            accept=".lrc"
            className="sr-only"
            aria-label="补充 LRC"
            onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              try {
                if (!/\.lrc$/i.test(file.name)) throw Error();
                const raw = await file.text();
                if (!dialog.current?.open) return;
                const parsed = parseLrc(raw);
                if (!parsed.length) throw Error();
                const editor = dialog.current.querySelector('textarea');
                if (
                  editor?.value.trim() &&
                  !window.confirm('替换当前歌词草稿？点击保存歌词后才会写入曲库。')
                )
                  return;
                setDraft(serializeLrc(parsed));
                setSavedAt('');
                setError('');
              } catch {
                setError('无法读取歌词，请选择带有效时间戳的 LRC 文件。');
              }
            }}
          />
        </label>
        <IconButton icon={Download} label="导出 LRC" onClick={download} />
        <button
          type="button"
          className="accent-btn inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white"
          disabled={saving}
          onClick={async () => {
            const valid = getValidDraft();
            if (valid === null) return;
            try {
              setSaving(true);
              store.updateSongLyrics(song.id, valid);
              setSavedAt('');
              await flushStorage();
              setCommitted(valid);
              setSavedAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }));
            } catch {
              setSavedAt('');
              setError('保存失败，请检查浏览器存储空间或先导出 LRC。');
            } finally {
              setSaving(false);
            }
          }}
        >
          <Save size={16} /> {saving ? '保存中…' : '保存歌词'}
        </button>
      </footer>
    </dialog>
  );
}
