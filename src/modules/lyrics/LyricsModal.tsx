import { useEffect, useMemo, useRef, useState } from 'react';
import { useMusicStore } from '../../store/useMusicStore';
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
    if (draft !== song.lrcRaw && !window.confirm('关闭并放弃未保存的修改？')) return;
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
        <button type="button" onClick={close} className="accent-text">
          关闭
        </button>
      </header>
      <div className="my-4 flex flex-wrap items-center gap-3 text-sm">
        <button
          type="button"
          className="accent-btn rounded-full px-4 py-2 text-white"
          onClick={() => {
            if (store.currentSongId === song.id && store.isPlaying) store.pause();
            else audition();
          }}
        >
          {store.currentSongId === song.id && store.isPlaying ? '暂停试听' : '播放试听'}
        </button>
        <span>
          {formatLrcTime(store.currentSongId === song.id ? store.currentTime : 0)}
        </span>
        <button type="button" onClick={() => nudge(-0.1)}>
          整体提前 100 ms
        </button>
        <button type="button" onClick={() => nudge(0.1)}>
          整体延后 100 ms
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          LRC 歌词
          <textarea
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError('');
            }}
            spellCheck={false}
            placeholder="[00:00.00]第一句"
            className="mt-2 block min-h-56 w-full resize-y rounded-xl bg-black/10 p-3 font-mono dark:bg-black/30"
          />
        </label>
        <section
          aria-label="逐句试听"
          className="max-h-64 overflow-auto rounded-xl bg-black/10 p-3 dark:bg-black/30"
        >
          {lines.length ? (
            <ol className="space-y-2">
              {lines.map((line, index) => (
                <li
                  key={index}
                  aria-current={index === active ? 'true' : undefined}
                  className={
                    index === active ? 'accent-soft-bg rounded-lg p-2' : 'rounded-lg p-2'
                  }
                >
                  <button
                    type="button"
                    className="block text-left text-sm"
                    onClick={() => audition(line.timeSec)}
                  >
                    {formatLrcTime(line.timeSec)} {line.text}
                  </button>
                  <div className="mt-1 flex flex-wrap gap-3 text-xs">
                    <button
                      type="button"
                      aria-label={`第 ${index + 1} 句提前 100 ms`}
                      onClick={() => nudge(-0.1, index)}
                    >
                      −100 ms
                    </button>
                    <button
                      type="button"
                      aria-label={`第 ${index + 1} 句延后 100 ms`}
                      onClick={() => nudge(0.1, index)}
                    >
                      +100 ms
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm">输入带时间戳的歌词后可逐句试听。</p>
          )}
        </section>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <footer className="mt-4 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={download} className="accent-text px-3 py-2">
          导出 LRC
        </button>
        <button
          type="button"
          className="accent-btn rounded-full px-4 py-2 text-white"
          onClick={() => {
            const valid = getValidDraft();
            if (valid === null) return;
            store.updateSongLyrics(song.id, valid);
            store.showToast('success', '歌词已保存');
          }}
        >
          保存歌词
        </button>
      </footer>
    </dialog>
  );
}
