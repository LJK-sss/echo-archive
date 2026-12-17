import { Search, RotateCcw } from 'lucide-react';
import { IconButton } from '../modules/IconButton';
import type { Song } from '../types/music';
import { useEffect, useRef, useState } from 'react';
import type { PlaylistShortcutOption } from '../data/mockSongs';
import { useMusicStore } from '../store/useMusicStore';
import { displayLanguage } from '../utils/language';

function source(song: Song) {
  return song.hasArchivedAudio || song.isLocalBlob ? '本地导入' : '内置示例';
}
const categories: Record<string, (song: Song) => string[]> = {
  歌手: (s) => [s.artist],
  专辑: (s) => [s.album],
  年份: (s) => [s.year ? String(s.year) : '待补充'],
  曲风: (s) => (s.genres?.length ? s.genres : ['未标注']),
  语种: (s) => [displayLanguage(s)],
  情绪: (s) => (s.moods.length ? s.moods : ['未标注']),
  来源: (s) => [source(s)],
  复核: (s) => [s.lyricsStatus === 'reviewed' ? '已复核' : '待复核'],
};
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
  const [ids, setIds] = useState(() =>
    playlist.songIds?.filter((id) => songs.some((s) => s.id === id)),
  );
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [selectedOnly, setSelectedOnly] = useState(false);
  const words = query.toLowerCase().trim().split(/\s+/);
  const selected = new Set(ids);
  const results = songs.filter((song) => {
    if (selectedOnly && !selected.has(song.id)) return false;
    const fields = [song.title];
    for (const [key, values] of Object.entries(categories)) {
      const options = values(song);
      if (filters[key] && !options.includes(filters[key])) return false;
      fields.push(...options);
    }
    const text = fields.join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const visibleIds = new Set(results.map((s) => s.id));
  const allChecked = results.length > 0 && results.every((s) => selected.has(s.id));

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
      className="glass-modal m-auto max-h-[92dvh] w-[min(40rem,94vw)] overflow-auto rounded-3xl p-4 sm:p-6 text-sm font-normal normal-case tracking-normal text-inherit backdrop:bg-black/60"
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
          <fieldset className="min-w-0 space-y-3">
            <legend className="font-bold">选择曲目 · 已选 {ids.length} 首</legend>
            <div className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-400/30 px-3 py-2 focus-within:border-[var(--accent)]">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="搜索歌单曲目"
                  placeholder="歌名、歌手、专辑、语种、情绪…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing)
                      e.preventDefault();
                  }}
                  className="min-w-0 flex-1 bg-transparent outline-none"
                />
              </label>
              <IconButton
                label="重置选歌筛选"
                icon={RotateCcw}
                onClick={() => {
                  setQuery('');
                  setFilters({});
                  setSelectedOnly(false);
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Object.entries(categories).map(([key, values]) => (
                <label key={key} className="flex min-w-0 items-center gap-2 text-xs">
                  <strong className="shrink-0 border-r border-slate-400/40 pr-2">
                    {key}
                  </strong>
                  <select
                    aria-label={key}
                    className="min-w-0 flex-1 truncate rounded-lg bg-slate-100 p-2 dark:bg-slate-800"
                    value={filters[key] ?? ''}
                    onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
                  >
                    <option value="">全部</option>
                    {[...new Set(songs.flatMap(values))]
                      .sort((a, b) => a.localeCompare(b, 'zh'))
                      .map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-400/20 pt-3 text-xs">
              <span role="status">匹配 {results.length} 首</span>
              <button
                type="button"
                aria-pressed={selectedOnly}
                className="ml-auto rounded-full bg-slate-400/15 px-3 py-1.5 aria-pressed:bg-[var(--accent)] aria-pressed:text-white"
                onClick={() => setSelectedOnly(!selectedOnly)}
              >
                仅看已选
              </button>
              <button
                type="button"
                className="accent-text font-bold disabled:opacity-50"
                disabled={!results.length}
                onClick={() =>
                  setIds(
                    allChecked
                      ? ids.filter((id) => !visibleIds.has(id))
                      : [...new Set([...ids, ...visibleIds])],
                  )
                }
              >
                {allChecked ? '取消全选当前' : '全选当前'}
              </button>
            </div>
            <div className="h-[min(30dvh,17rem)] overflow-auto">
              {!results.length && <p className="py-6 text-center">没有匹配的曲目</p>}
              {results.map((song) => (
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
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {song.title} · {song.artist}
                    </span>
                    <span className="block truncate text-xs opacity-75">
                      {song.album} · {displayLanguage(song)} ·{' '}
                      {song.moods.join(' / ') || '未标注'}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-md bg-slate-400/10 px-2 py-1 text-xs">
                    {source(song)}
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
