import { CoverPicker } from './CoverPicker';
import { Music, Upload, Search, RotateCcw, Pencil, Plus, AudioLines } from 'lucide-react';
import { colors, languages, moods } from './metadata';
import { TrackDetails } from './TrackDetails';
import type { Song } from '../../types/music';
import { Columns3, Check, FilePenLine, ListPlus, Play, Trash2, X } from 'lucide-react';
import { IconButton } from '../IconButton';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PLAYLIST_SHORTCUTS } from '../../data/mockSongs';
import { useMusicStore } from '../../store/useMusicStore';

import { formatDisplayTime } from '../../utils/lrc';
import { importSongs } from './importSongs';

export function LibraryView() {
  const store = useMusicStore(
    useShallow((state) => ({
      songs: state.songs,
      queue: state.queue,
      currentSongId: state.currentSongId,
      playQueue: state.playQueue,
      playlists: state.playlists,
      activeShortcutId: state.activeShortcutId,
      searchQuery: state.searchQuery,
      searchMode: state.searchMode,
      statusFilter: state.statusFilter,
      selectedLanguages: state.selectedLanguages,
      selectedMoods: state.selectedMoods,
      addImportedSongs: state.addImportedSongs,
      showToast: state.showToast,
      setSearchQuery: state.setSearchQuery,
      setSearchMode: state.setSearchMode,
      setStatusFilter: state.setStatusFilter,
      resetFilters: state.resetFilters,
      toggleLanguageFilter: state.toggleLanguageFilter,
      toggleMoodFilter: state.toggleMoodFilter,
      addManyToQueue: state.addManyToQueue,
      playSong: state.playSong,
      addToQueue: state.addToQueue,
      openLyricsModal: state.openLyricsModal,
      removeSongFromLibrary: state.removeSongFromLibrary,
    })),
  );
  const [importing, setImporting] = useState(false);
  const query = store.searchQuery.trim().toLocaleLowerCase();
  const [view, setView] = useState<'list' | 'album' | 'artist' | 'language'>('list');
  const [editing, setEditing] = useState<Song | null>(null);
  const [notice, setNotice] = useState('');
  const shortcut =
    store.playlists.find((p) => p.id === store.activeShortcutId) ?? PLAYLIST_SHORTCUTS[0];
  const members = shortcut.songIds ? new Set(shortcut.songIds) : null;
  const songs = store.songs.filter((song) => {
    if (members && !members.has(song.id)) return false;
    const fields = [
      song.title,
      song.artist,
      song.album,
      song.language,
      ...song.moods,
    ].map((value) => value.toLocaleLowerCase());
    const matchesQuery =
      !query ||
      fields.some((value) =>
        store.searchMode === 'strict' ? value === query : value.includes(query),
      );
    return (
      matchesQuery &&
      (!store.selectedLanguages.length ||
        store.selectedLanguages.includes(song.language)) &&
      (!store.selectedMoods.length ||
        store.selectedMoods.some((mood) => song.moods.includes(mood))) &&
      (store.statusFilter === 'all' || store.statusFilter === song.lyricsStatus)
    );
  });

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [removing, setRemoving] = useState(false);
  const selected = songs.filter((song) => selectedIds.includes(song.id));
  const allSelected = songs.length > 0 && selected.length === songs.length;

  async function removeSelected() {
    if (
      !window.confirm(
        '从曲库和队列移除选中的 ' +
          selected.length +
          ' 首歌曲？本地音频和歌词文件会保留。',
      )
    )
      return;
    setRemoving(true);
    try {
      for (const song of selected) await store.removeSongFromLibrary(song.id);
      const remaining = useMusicStore.getState().songs;
      const failed = selected.filter((song) =>
        remaining.some((item) => item.id === song.id),
      );
      setSelectedIds(failed.map((song) => song.id));
      if (failed.length) store.showToast('error', failed.length + ' 首移除失败，请重试');
      else store.showToast('success', '已移除 ' + selected.length + ' 首歌曲');
    } finally {
      setRemoving(false);
    }
  }

  const groups = new Map<string, Song[]>();
  for (const song of songs) {
    const key = view === 'list' ? '全部' : song[view];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(song);
  }
  const chip =
    'rounded-full bg-slate-400/15 px-2.5 py-1 text-xs transition hover:bg-slate-400/25 aria-pressed:bg-[var(--accent)] aria-pressed:text-white';
  const [showReview, setShowReview] = useState(
    () => localStorage.getItem('echo-show-review') === 'true',
  );
  const grid =
    'grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2 px-2 ' +
    (showReview
      ? 'xl:grid-cols-[32px_minmax(140px,2fr)_1fr_1fr_72px_1.1fr_80px_52px_156px]'
      : 'xl:grid-cols-[32px_minmax(140px,2fr)_1fr_1fr_72px_1.1fr_52px_156px]');

  return (
    <section className="space-y-5" aria-labelledby="library-title">
      <header className="glass-panel flex flex-wrap items-center gap-5 rounded-3xl p-5 sm:p-7">
        <CoverPicker
          key={shortcut.id}
          storageKey={'cover:playlist:' + shortcut.id}
          name="曲库"
          className={
            'flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br shadow-lg sm:h-40 sm:w-40 ' +
            shortcut.gradient
          }
        >
          <div className="rounded-full border border-white/40 bg-black/20 p-4 sm:p-6">
            <Music className="text-white" size={32} />
          </div>
        </CoverPicker>
        <div className="min-w-0 flex-1 basis-56">
          <span className="accent-soft-bg accent-text rounded-full px-3 py-1 text-xs font-semibold tracking-wide">
            LOCAL ARCHIVE · {shortcut.badge}
          </span>
          <h1 id="library-title" className="mt-3 text-2xl font-extrabold sm:text-3xl">
            {shortcut.id === 'all' ? '我的本地曲库' : shortcut.name}
          </h1>
          <p className="mt-2 text-xs opacity-75">
            当前展示 {songs.length} 首曲目 · 已复核{' '}
            {songs.filter((song) => song.lyricsStatus === 'reviewed').length} 首歌词 ·
            累计播放 {songs.reduce((total, song) => total + song.playCount, 0)} 次
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-semibold">
            <button
              className="accent-btn flex items-center gap-2 rounded-full px-4 py-2.5 text-white disabled:opacity-50"
              disabled={!songs.length}
              onClick={() => store.playQueue(songs.map((song) => song.id))}
            >
              <Play size={14} fill="currentColor" />
              播放全部
            </button>
            <button
              className="flex items-center gap-1 rounded-full border border-slate-400/25 bg-slate-400/15 px-4 py-2.5"
              disabled={!songs.length}
              onClick={() => store.addManyToQueue(songs.map((song) => song.id))}
            >
              <Plus size={15} />
              全部加入队列 ({songs.length})
            </button>
            <label className="flex cursor-pointer items-center gap-2 rounded-full border border-slate-400/30 px-4 py-2.5 hover:bg-slate-400/15 focus-within:ring-2">
              <Upload size={15} />
              {importing ? '正在归档…' : '导入音乐'}
              <input
                className="sr-only"
                aria-label="导入本地音频和同名 LRC"
                type="file"
                multiple
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.lrc"
                disabled={importing}
                onChange={async (event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = '';
                  if (!files.length) return;
                  setNotice('');
                  setImporting(true);
                  try {
                    const result = await importSongs(files, store.songs);
                    if (result.songs.length) {
                      store.addImportedSongs(result.songs);
                      store.resetFilters();
                    }
                    setNotice(result.warnings.join('；'));
                  } catch {
                    setNotice('导入失败，请重新选择文件。');
                  } finally {
                    setImporting(false);
                  }
                }}
              />
            </label>
          </div>
        </div>
        {notice && (
          <div
            role="alert"
            className="flex w-full items-center justify-between gap-2 rounded-xl bg-amber-400/10 px-3 py-1 text-sm"
          >
            {notice}
            <IconButton label="关闭提示" icon={X} onClick={() => setNotice('')} />
          </div>
        )}
      </header>
      <div className="glass-panel rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="mr-auto flex flex-wrap rounded-xl bg-black/10 p-1">
            {(['list', 'album', 'artist', 'language'] as const).map((key) => (
              <button
                key={key}
                aria-pressed={view === key}
                className="rounded-lg px-3 py-2 aria-pressed:bg-slate-400/25 aria-pressed:font-bold"
                onClick={() => setView(key)}
              >
                {
                  {
                    list: '歌曲列表',
                    album: '按专辑查看',
                    artist: '按歌手查看',
                    language: '按语种查看',
                  }[key]
                }
              </button>
            ))}
          </div>
          <label className="flex min-w-0 flex-1 basis-44 items-center gap-2 rounded-full border border-slate-400/25 bg-black/5 px-3 py-2 focus-within:border-[var(--accent)] lg:max-w-sm">
            <Search size={15} />
            <input
              aria-label="搜索歌曲"
              placeholder="搜索歌名 / 歌手 / 专辑 / 标签…"
              className="min-w-0 flex-1 bg-transparent outline-none"
              value={store.searchQuery}
              onChange={(event) => store.setSearchQuery(event.target.value)}
            />
          </label>
          <button
            className={chip}
            aria-label="切换匹配方式"
            onClick={() =>
              store.setSearchMode(store.searchMode === 'strict' ? 'fuzzy' : 'strict')
            }
          >
            匹配：{store.searchMode === 'strict' ? '严格匹配' : '模糊包含'}
          </button>
          <select
            aria-label="复核状态"
            className="rounded-full bg-slate-200 px-2 py-1 dark:bg-slate-800"
            value={store.statusFilter}
            onChange={(event) =>
              store.setStatusFilter(event.target.value as typeof store.statusFilter)
            }
          >
            <option value="all">全部状态</option>
            <option value="reviewed">已复核</option>
            <option value="unreviewed">待复核</option>
          </select>
          <IconButton
            icon={Columns3}
            label={showReview ? '隐藏复核状态列' : '显示复核状态列'}
            onClick={() => {
              localStorage.setItem('echo-show-review', String(!showReview));
              setShowReview(!showReview);
            }}
          />
          <IconButton icon={RotateCcw} label="重置筛选" onClick={store.resetFilters} />
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-3 border-t border-slate-400/20 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-2 border-r border-slate-400/50 pr-3 text-sm font-bold">
              语种
            </span>
            {[
              ...new Set([
                ...languages,
                ...store.songs.map((s) => s.language),
                ...store.selectedLanguages,
              ]),
            ].map((lang) => (
              <button
                key={lang}
                className={chip}
                aria-pressed={store.selectedLanguages.includes(lang)}
                onClick={() => store.toggleLanguageFilter(lang)}
              >
                {lang}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-2 border-r border-slate-400/50 pr-3 text-sm font-bold">
              心情
            </span>
            {[
              ...new Set([
                ...moods,
                ...store.songs.flatMap((s) => s.moods),
                ...store.selectedMoods,
              ]),
            ].map((tag) => (
              <button
                key={tag}
                className={chip}
                aria-pressed={store.selectedMoods.includes(tag)}
                onClick={() => store.toggleMoodFilter(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>
      </div>
      <section className="glass-panel rounded-2xl p-2" aria-label="歌曲列表">
        <div
          className={
            grid + ' min-h-11 border-b border-slate-400/20 text-xs font-semibold'
          }
        >
          <input
            type="checkbox"
            aria-label="全选当前结果"
            disabled={removing || !songs.length}
            checked={allSelected}
            ref={(node) => {
              if (node) node.indeterminate = selected.length > 0 && !allSelected;
            }}
            onChange={() =>
              setSelectedIds(allSelected ? [] : songs.map((song) => song.id))
            }
          />
          {selected.length ? (
            <div className="col-span-2 flex items-center gap-2 xl:col-[2/-1]">
              <span className="mr-auto">已选 {selected.length} 首</span>
              <IconButton
                icon={ListPlus}
                label="选中曲目加入队列"
                onClick={() => store.addManyToQueue(selected.map((song) => song.id))}
              />
              <IconButton
                icon={Trash2}
                label="移除选中曲目"
                danger
                disabled={removing}
                onClick={removeSelected}
              />
              <IconButton icon={X} label="取消选择" onClick={() => setSelectedIds([])} />
            </div>
          ) : (
            <>
              <span>歌曲标题</span>
              {[
                '歌手',
                '专辑',
                '语种',
                '情绪标签',
                ...(showReview ? ['复核状态'] : []),
                '时长',
              ].map((label) => (
                <span className="hidden xl:block" key={label}>
                  {label}
                </span>
              ))}
              <span className="text-right">操作</span>
            </>
          )}
        </div>
        {[...groups].map(([name, tracks]) => (
          <div key={name}>
            {view !== 'list' && (
              <div className="flex items-center gap-2 rounded-xl bg-slate-400/10 px-4 py-3 text-sm">
                <strong className="min-w-0 flex-1 truncate">
                  {name} · {tracks.length} 首
                </strong>
                <button
                  className="accent-text flex items-center gap-1 text-xs"
                  onClick={() => store.playQueue(tracks.map((song) => song.id))}
                >
                  <Play size={14} />
                  播放此{{ artist: '歌手', album: '专辑', language: '语种' }[view]}
                </button>
              </div>
            )}
            <ul>
              {tracks.map((song) => {
                const current = store.currentSongId === song.id;
                const reviewed = song.lyricsStatus === 'reviewed';
                return (
                  <li
                    onClick={(event) => {
                      if (
                        event.target instanceof Element &&
                        !event.target.closest('button,input,label,[data-row-actions]')
                      )
                        store.playSong(song.id);
                    }}
                    key={song.id}
                    className={
                      grid +
                      ' group cursor-pointer rounded-xl py-2 text-xs hover:bg-slate-400/10 ' +
                      (current ? 'accent-soft-bg' : '')
                    }
                  >
                    <input
                      type="checkbox"
                      aria-label={'选择 ' + song.title}
                      disabled={removing}
                      checked={selectedIds.includes(song.id)}
                      onChange={(event) =>
                        setSelectedIds(
                          event.target.checked
                            ? [...selected.map((item) => item.id), song.id]
                            : selected
                                .filter((item) => item.id !== song.id)
                                .map((item) => item.id),
                        )
                      }
                    />
                    <div className="flex min-w-0 items-center gap-3">
                      <CoverPicker
                        storageKey={'cover:track:' + song.id}
                        name={song.title}
                        className={
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br font-bold text-white ' +
                          (languages.includes(song.language)
                            ? colors[song.language]
                            : 'from-indigo-500 to-teal-500')
                        }
                      >
                        {song.hasArchivedAudio && song.coverUrl ? (
                          <img
                            alt={song.title + '内嵌封面'}
                            src={song.coverUrl}
                            className="h-full w-full object-cover"
                          />
                        ) : song.language === '待补充' ? (
                          '♪'
                        ) : (
                          Array.from(song.language)[0]
                        )}
                      </CoverPicker>
                      <div className="min-w-0">
                        <p
                          className={
                            'truncate text-sm font-semibold ' +
                            (current ? 'accent-text' : '')
                          }
                          title={song.title}
                        >
                          <button
                            type="button"
                            className="block w-full truncate text-left"
                            aria-label={'播放 ' + song.title}
                            onClick={() => store.playSong(song.id)}
                          >
                            {song.title}
                          </button>
                        </p>
                        <p className="truncate opacity-70 xl:hidden">
                          {song.language} · {song.artist} · {song.album}
                        </p>
                      </div>
                      {current && (
                        <AudioLines size={16} className="accent-text shrink-0" />
                      )}
                    </div>
                    <span className="hidden truncate xl:block" title={song.artist}>
                      {song.artist}
                    </span>
                    <span
                      className="hidden truncate opacity-75 xl:block"
                      title={song.album}
                    >
                      {song.album}
                    </span>
                    <span
                      className="hidden truncate xl:block"
                      title={
                        song.languageInferred
                          ? song.language + '（自动推测，可编辑）'
                          : song.language
                      }
                    >
                      {song.language}
                      {song.languageInferred && (
                        <span className="accent-text ml-1 text-[10px]">推测</span>
                      )}
                    </span>
                    <div className="col-start-2 row-start-2 flex flex-wrap gap-1 xl:col-auto xl:row-auto">
                      {song.moods.map((tag) => (
                        <span
                          className="break-all rounded-md bg-slate-400/15 px-1.5 py-0.5"
                          key={tag}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    {showReview && (
                      <span
                        className={
                          'flex items-center gap-1 ' +
                          (reviewed
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300')
                        }
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        {reviewed ? '已复核' : '待复核'}
                      </span>
                    )}
                    <span className="hidden tabular-nums opacity-75 xl:block">
                      {formatDisplayTime(song.durationSec)}
                    </span>
                    <div
                      data-row-actions
                      className="col-span-3 flex cursor-default items-center justify-end xl:col-auto"
                    >
                      <IconButton
                        icon={Pencil}
                        label="编辑歌曲信息"
                        onClick={() => setEditing(song)}
                      />

                      <IconButton
                        icon={FilePenLine}
                        label="校对歌词"
                        onClick={() => store.openLyricsModal(song.id)}
                      />
                      <IconButton
                        icon={Trash2}
                        danger
                        disabled={removing}
                        label="移出曲库"
                        onClick={() => {
                          if (
                            window.confirm(
                              '将《' +
                                song.title +
                                '》移出曲库和队列？本地音频和歌词文件会保留。',
                            )
                          )
                            void store.removeSongFromLibrary(song.id);
                        }}
                      />
                      <button
                        type="button"
                        aria-label={store.queue.includes(song.id) ? '已入队' : '加入队列'}
                        title={store.queue.includes(song.id) ? '已入队' : '加入队列'}
                        disabled={store.queue.includes(song.id)}
                        onClick={() => store.addToQueue(song.id)}
                        className="accent-text accent-soft-bg ml-1 flex h-11 w-11 items-center justify-center rounded-full transition hover:brightness-125 disabled:opacity-50"
                      >
                        {store.queue.includes(song.id) ? (
                          <Check size={21} />
                        ) : (
                          <ListPlus size={24} />
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {!songs.length && (
          <p role="status" className="p-6 text-sm">
            {members?.size === 0
              ? '歌单为空，点击侧栏的编辑图标添加歌曲。'
              : store.songs.length
                ? '未找到歌曲，请修改关键词或重置筛选。'
                : '曲库为空，可以导入本地音频。'}
          </p>
        )}
      </section>
      {editing && <TrackDetails song={editing} close={() => setEditing(null)} />}
    </section>
  );
}
