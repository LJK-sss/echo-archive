import { useEffect, useRef, useState } from 'react';
import type { PlaylistShortcutOption } from '../data/mockSongs';
import { useMusicStore } from '../store/useMusicStore';

export function PlaylistEditor({
  playlist,
  close,
  onSaved,
}: {
  playlist: PlaylistShortcutOption;
  close: () => void;
  onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const songs = useMusicStore((s) => s.songs);
  const playlists = useMusicStore((s) => s.playlists);
  const [name, setName] = useState(playlist.name);
  const [ids, setIds] = useState(playlist.songIds);
  const duplicate = playlists.some(
    (p) => p.id !== playlist.id && p.name.toLowerCase() === name.trim().toLowerCase(),
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      aria-label="歌单设置"
      className="glass-modal m-auto w-[min(26rem,92vw)] rounded-3xl p-6 text-sm font-normal normal-case tracking-normal text-inherit backdrop:bg-black/60"
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || duplicate) return;
          const next = { ...playlist, name: name.trim(), songIds: ids };
          useMusicStore.setState({
            playlists: playlist.name
              ? playlists.map((p) => (p.id === playlist.id ? next : p))
              : [...playlists, next],
          });
          useMusicStore.getState().applyPlaylistShortcut(next.id);
          close();
          onSaved();
          useMusicStore.getState().showToast('success', '歌单已保存');
        }}
      >
        <h2 className="text-lg font-bold">{playlist.name ? '编辑歌单' : '新建歌单'}</h2>
        <label className="block font-semibold">
          歌单名称
          <input
            autoFocus
            required
            maxLength={40}
            className="mt-2 block w-full rounded-xl border border-slate-400/30 bg-transparent p-3"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {duplicate && <p role="alert">已有同名歌单，请换个名字。</p>}
        {ids ? (
          <fieldset>
            <legend className="mb-2 font-bold">选择曲目 · 已选 {ids.length} 首</legend>
            <div className="max-h-[40vh] overflow-auto">
              {songs.map((song) => (
                <label
                  className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-slate-400/10"
                  key={song.id}
                >
                  <input
                    type="checkbox"
                    checked={ids.includes(song.id)}
                    onChange={(e) =>
                      setIds(
                        e.target.checked
                          ? [...ids, song.id]
                          : ids.filter((id) => id !== song.id),
                      )
                    }
                  />
                  <span className="truncate">
                    {song.title} · {song.artist}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <p>智能歌单按原有筛选条件自动更新曲目。</p>
        )}
        <div className="flex justify-end gap-4">
          <button type="button" onClick={close}>
            取消
          </button>
          <button
            disabled={!name.trim() || duplicate}
            className="accent-btn rounded-full px-5 py-2 text-white disabled:opacity-50"
          >
            保存歌单
          </button>
        </div>
      </form>
    </dialog>
  );
}
