import { authorize } from '../../services/intelligence';
import { WindowList } from './WindowList';
import { LibraryDrawer } from './LibraryDrawer';
import { columns, defaults, readColumns } from './catalog';
import { SlidersHorizontal } from 'lucide-react';
import { Organizer } from './Organizer';
import { MoodReview } from './MoodReview';
import { Sparkles } from 'lucide-react';
import { recommend } from '../../services/mood';
import { CoverPicker } from './CoverPicker';
import { Music, Upload, Search, RotateCcw, Pencil, Plus, AudioLines } from 'lucide-react';
import { colors, languages, moods, scenes, vocals } from './metadata';
import { displayLanguage } from '../../utils/language';
import { TrackDetails } from './TrackDetails';
import type { Song } from '../../types/music';
import { Columns3, Check, FilePenLine, ListPlus, Play, Trash2, X } from 'lucide-react';
import { IconButton } from '../IconButton';
import { useState, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PLAYLIST_SHORTCUTS } from '../../data/mockSongs';
import { useMusicStore } from '../../store/useMusicStore';

import { importSongs } from './importSongs';

// Store edits replace the song object, so updated metadata misses this cache.
const indexByTrack = new WeakMap<Song, string[]>();
function searchFields(song: Song) {
  const cached = indexByTrack.get(song);
  if (cached) return cached;
  const fields = [
    ...(song.genres ?? []),
    song.title,
    song.artist,
    song.album,
    song.year ? String(song.year) : '待补充',
    song.language,
    song.vocal ?? '未知',
    ...song.moods,
  ].map((value) => value.toLocaleLowerCase());
  indexByTrack.set(song, fields);
  return fields;
}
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
      selectedVocals: state.selectedVocals,
      selectedMoods: state.selectedMoods,
      addImportedSongs: state.addImportedSongs,
      showToast: state.showToast,
      setSearchQuery: state.setSearchQuery,
      setSearchMode: state.setSearchMode,
      setStatusFilter: state.setStatusFilter,
      resetFilters: state.resetFilters,
      toggleLanguageFilter: state.toggleLanguageFilter,
      toggleVocalFilter: state.toggleVocalFilter,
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
  const [view, setView] = useState<'list' | 'album' | 'artist' | 'language' | 'year'>(
    'list',
  );
  const [reviewIds, setReviewIds] = useState<string[]>([]);
  function review(items: Song[]) {
    setReviewIds(items.map((s) => s.id));
    recommend(items.filter((s) => s.moodSuggestion === undefined).map((s) => s.id));
  }
  const [editing, setEditing] = useState<Song | null>(null);
  const [notice, setNotice] = useState<string[]>([]);
  const shortcut =
    store.playlists.find((p) => p.id === store.activeShortcutId) ?? PLAYLIST_SHORTCUTS[0];
  const members = shortcut.songIds ? new Set(shortcut.songIds) : null;
  const selectedScenes = store.selectedMoods.filter((tag) => scenes.includes(tag));
  const selectedFeelings = store.selectedMoods.filter((tag) => !scenes.includes(tag));
  const [drawer, setDrawer] = useState('');
  const [visible, setVisible] = useState<string[]>(readColumns);
  const [genres, setGenres] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    setGenres([]);
    setFrom('');
    setTo('');
  }, [store.activeShortcutId]);
  const ordered = Object.keys(columns).filter((key) => visible.includes(key));
  function changeColumns(next: string[]) {
    setVisible(next);
    localStorage.setItem('echo-columns', JSON.stringify(next));
  }
  function reset() {
    store.resetFilters();
    store.setSearchMode('fuzzy');
    setGenres([]);
    setFrom('');
    setTo('');
  }
  const active = [
    ...store.selectedLanguages.map((label) => ({
      label,
      remove: () => store.toggleLanguageFilter(label),
    })),
    ...store.selectedVocals.map((label) => ({
      label,
      remove: () => store.toggleVocalFilter(label),
    })),
    ...store.selectedMoods.map((label) => ({
      label,
      remove: () => store.toggleMoodFilter(label),
    })),
    ...genres.map((label) => ({
      label,
      remove: () => setGenres(genres.filter((g) => g !== label)),
    })),
  ];
  if (from || to)
    active.push({
      label: (from || '不限') + ' – ' + (to || '不限'),
      remove: () => {
        setFrom('');
        setTo('');
      },
    });
  if (shortcut.status === 'all' && store.statusFilter !== 'all')
    active.push({
      label: store.statusFilter === 'reviewed' ? '已复核' : '待复核',
      remove: () => store.setStatusFilter('all'),
    });
  const songs = store.songs.filter((song) => {
    if (members && !members.has(song.id)) return false;
    if (genres.length && !genres.some((g) => song.genres?.includes(g))) return false;
    if (
      (from || to) &&
      (!song.year || song.year < Number(from) || (to && song.year > Number(to)))
    )
      return false;
    const matchesQuery =
      !query ||
      searchFields(song).some((value) =>
        store.searchMode === 'strict' ? value === query : value.includes(query),
      );
    return (
      matchesQuery &&
      (!store.selectedLanguages.length ||
        store.selectedLanguages.includes(song.language)) &&
      (!store.selectedVocals.length ||
        store.selectedVocals.includes(song.vocal ?? '未知')) &&
      (!selectedScenes.length ||
        selectedScenes.some((tag) => song.moods.includes(tag))) &&
      (!selectedFeelings.length ||
        selectedFeelings.some((mood) => song.moods.includes(mood))) &&
      (store.statusFilter === 'all' || store.statusFilter === song.lyricsStatus)
    );
  });

  const [organizing, setOrganizing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [removing, setRemoving] = useState(false);
  const chosen = new Set(selectedIds);
  const selected = songs.filter((song) => chosen.has(song.id));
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
    const key =
      view === 'list'
        ? '全部'
        : view === 'year'
          ? song.year
            ? song.year + ' 年'
            : '年份待补充'
          : view === 'language'
            ? displayLanguage(song)
            : (song[view as 'album' | 'artist'] ?? '待补充');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(song);
  }
  const chip =
    'rounded-full bg-slate-400/15 px-2.5 py-1 text-xs transition hover:bg-slate-400/25 aria-pressed:bg-[var(--accent)] aria-pressed:text-white';
  const grid =
    'grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2 px-2 xl:grid-cols-[var(--library-grid)]';
  const gridTracks = [
    '28px',
    'minmax(150px,2fr)',
    ...ordered.map((k) =>
      ['播放次数', '时长', '年份', 'BPM', '复核状态'].includes(k)
        ? '68px'
        : 'minmax(100px,1fr)',
    ),
    '192px',
  ].join(' ');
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
            <button
              className="flex items-center gap-2 rounded-full border border-slate-400/30 px-4 py-2.5"
              onClick={() => useMusicStore.getState().setActiveTab('ai-dj')}
            >
              <Sparkles size={15} />
              AI 点歌
            </button>
            <button
              className="rounded-full px-4 py-2 border border-slate-400/25 hover:bg-slate-400/15"
              onClick={() => setOrganizing(true)}
            >
              智能整理{selected.length ? ' · ' + selected.length : ''}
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
                  setNotice([]);
                  setImporting(true);
                  try {
                    const result = await importSongs(files, store.songs);
                    if (result.songs.length) {
                      authorize();
                      store.addImportedSongs(result.songs);
                      reset();
                    }
                    setNotice(result.warnings);
                  } catch {
                    setNotice(['导入失败，请重新选择文件。']);
                  } finally {
                    setImporting(false);
                  }
                }}
              />
            </label>
          </div>
        </div>
        {notice.length > 0 && (
          <div
            role="alert"
            className="flex w-full items-center justify-between gap-2 rounded-xl bg-amber-400/10 px-3 py-1 text-sm"
          >
            {notice.length <= 2 ? (
              <span className="min-w-0 break-words">{notice.join('；')}</span>
            ) : (
              <details className="min-w-0 flex-1">
                <summary className="cursor-pointer py-2 font-medium">
                  导入提示 · {notice.length} 条，展开查看
                </summary>
                <ul className="max-h-40 space-y-2 overflow-auto break-words pb-2">
                  {notice.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </details>
            )}
            <IconButton label="关闭提示" icon={X} onClick={() => setNotice([])} />
          </div>
        )}
      </header>
      <div className="glass-panel rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="mr-auto flex w-full justify-between rounded-xl bg-black/10 p-1 sm:w-auto">
            {(['list', 'artist', 'album'] as const).map((key) => (
              <button
                key={key}
                aria-label={
                  { list: '歌曲列表', artist: '按歌手查看', album: '按专辑查看' }[key]
                }
                aria-pressed={view === key}
                className="rounded-lg px-2 py-2 aria-pressed:bg-slate-400/25 aria-pressed:font-bold"
                onClick={() => setView(key)}
              >
                {
                  {
                    list: '歌曲列表',
                    album: '专辑',
                    artist: '歌手',
                  }[key]
                }
              </button>
            ))}
            <select
              aria-label="更多分组"
              className="max-w-24 rounded-lg bg-transparent px-2 text-xs dark:[color-scheme:dark]"
              value={view === 'language' || view === 'year' ? view : ''}
              onChange={(e) => setView(e.target.value as 'language' | 'year')}
            >
              <option value="" disabled>
                更多
              </option>
              <option value="language">按语种查看</option>
              <option value="year">按年份查看</option>
            </select>
          </div>
          <label className="flex min-w-0 flex-1 basis-24 items-center gap-2 rounded-full border border-slate-400/25 bg-black/5 px-3 py-2 focus-within:border-[var(--accent)] lg:max-w-sm">
            <Search size={15} />
            <input
              aria-label="搜索歌曲"
              placeholder="搜索歌曲或标签"
              className="min-w-0 flex-1 bg-transparent outline-none"
              value={store.searchQuery}
              onChange={(event) => store.setSearchQuery(event.target.value)}
            />
          </label>

          <button
            className="flex items-center gap-2 rounded-full border border-slate-400/30 px-3 py-2"
            onClick={() => setDrawer('高级筛选')}
          >
            <SlidersHorizontal size={15} />
            筛选{active.length || ''}
          </button>
          <IconButton
            icon={Columns3}
            label="自定义显示列"
            onClick={() => setDrawer('显示列')}
          />
          <IconButton icon={RotateCcw} label="重置筛选" onClick={reset} />
        </div>
        {active.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {active.map(({ label, remove }, i) => (
              <button
                key={i}
                className="accent-soft-bg flex items-center gap-2 rounded-full px-3 py-1 text-xs"
                onClick={remove}
              >
                {label}
                <X size={12} />
              </button>
            ))}
          </div>
        )}
        {drawer && (
          <LibraryDrawer
            title={drawer}
            close={() => setDrawer('')}
            reset={() => (drawer === '显示列' ? changeColumns(defaults) : reset())}
            action={drawer === '显示列' ? '完成' : '查看 ' + songs.length + ' 首'}
          >
            {drawer === '显示列' ? (
              Object.keys(columns).map((key) => (
                <label key={key} className="flex cursor-pointer justify-between">
                  <span>{key}</span>
                  <input
                    type="checkbox"
                    checked={visible.includes(key)}
                    onChange={() =>
                      changeColumns(
                        visible.includes(key)
                          ? visible.filter((k) => k !== key)
                          : [...visible, key],
                      )
                    }
                  />
                </label>
              ))
            ) : (
              <>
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
                    人声
                  </span>
                  {vocals.map((vocal) => (
                    <button
                      key={vocal}
                      className={chip}
                      aria-pressed={store.selectedVocals.includes(vocal)}
                      onClick={() => store.toggleVocalFilter(vocal)}
                    >
                      {vocal}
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
                  ]
                    .filter((tag) => !scenes.includes(tag))
                    .map((tag) => (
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
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-2 border-r border-slate-400/50 pr-3 text-sm font-bold">
                    场景
                  </span>
                  {scenes.map((tag) => (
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

                <fieldset>
                  <legend className="mb-3 font-bold">曲风</legend>
                  <div className="flex flex-wrap gap-2">
                    {[...new Set(store.songs.flatMap((s) => s.genres ?? []))].map((g) => (
                      <button
                        key={g}
                        className={chip}
                        aria-pressed={genres.includes(g)}
                        onClick={() =>
                          setGenres(
                            genres.includes(g)
                              ? genres.filter((v) => v !== g)
                              : [...genres, g],
                          )
                        }
                      >
                        {g}
                      </button>
                    ))}
                    {!store.songs.some((s) => s.genres?.length) && (
                      <span className="text-xs opacity-70">可在歌曲信息中补充曲风</span>
                    )}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="mb-3 font-bold">发行年份</legend>
                  <div className="flex items-center gap-2">
                    {[from, to].map((v, i) => (
                      <input
                        type="number"
                        key={i}
                        aria-label={i ? '结束年份' : '起始年份'}
                        placeholder={i ? '结束年份' : '起始年份'}
                        value={v}
                        onChange={(e) => (i ? setTo : setFrom)(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-slate-400/25 bg-transparent p-2"
                      />
                    ))}
                  </div>
                  {to && Number(from) > Number(to) && (
                    <p role="alert">起始年份应早于或等于结束年份</p>
                  )}
                </fieldset>
                <div className="flex gap-2">
                  {' '}
                  <button
                    className={chip}
                    aria-label="切换匹配方式"
                    onClick={() =>
                      store.setSearchMode(
                        store.searchMode === 'strict' ? 'fuzzy' : 'strict',
                      )
                    }
                  >
                    匹配：{store.searchMode === 'strict' ? '严格匹配' : '模糊包含'}
                  </button>
                  {shortcut.status === 'all' && (
                    <select
                      aria-label="复核状态"
                      className="rounded-full bg-slate-200 px-2 py-1 dark:bg-slate-800"
                      value={store.statusFilter}
                      onChange={(event) =>
                        store.setStatusFilter(
                          event.target.value as typeof store.statusFilter,
                        )
                      }
                    >
                      <option value="all">全部状态</option>
                      <option value="reviewed">已复核</option>
                      <option value="unreviewed">待复核</option>
                    </select>
                  )}
                </div>
              </>
            )}
          </LibraryDrawer>
        )}
      </div>
      <section
        style={{ '--library-grid': gridTracks } as React.CSSProperties}
        className="glass-panel overflow-x-auto rounded-2xl p-2"
        aria-label="歌曲列表"
      >
        <div
          style={
            {
              '--min-table':
                402 +
                ordered.reduce(
                  (n, k) =>
                    n +
                    (['时长', '年份', 'BPM', '播放次数', '复核状态'].includes(k)
                      ? 76
                      : 108),
                  0,
                ) +
                'px',
            } as React.CSSProperties
          }
          className="xl:min-w-[var(--min-table)]"
        >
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
                  icon={Sparkles}
                  label="批量推荐情绪"
                  onClick={() => review(selected)}
                />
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
                <IconButton
                  icon={X}
                  label="取消选择"
                  onClick={() => setSelectedIds([])}
                />
              </div>
            ) : (
              <>
                <span>歌曲标题</span>
                {ordered.map((label) => (
                  <span className="hidden xl:block" key={label}>
                    {label}
                  </span>
                ))}
              </>
            )}
          </div>
          <WindowList
            grouped={view !== 'list'}
            groups={[...groups].sort(([a], [b]) =>
              view === 'year' ? (parseInt(b) || 0) - (parseInt(a) || 0) : 0,
            )}
          >
            {(name, tracks, visible, header) => (
              <div key={name}>
                {header && view !== 'list' && (
                  <div className="window-heading mt-2 flex items-center gap-3 border-t border-slate-400/20 px-3 py-2 text-sm">
                    <strong
                      className="min-w-0 truncate text-slate-700 dark:text-slate-200"
                      title={name}
                    >
                      {name}
                    </strong>
                    <span className="mr-auto shrink-0 text-xs font-normal tabular-nums text-slate-500 dark:text-slate-400">
                      {tracks.length} 首
                    </span>
                    <button
                      className="flex shrink-0 items-center gap-1.5 rounded-full border border-slate-400/25 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                      onClick={() => {
                        store.playQueue(tracks.map((song) => song.id));
                        store.showToast(
                          'success',
                          '正在播放 ' + name + ' · ' + tracks.length + ' 首',
                        );
                      }}
                    >
                      <Play size={14} />
                      播放此
                      {
                        { artist: '歌手', album: '专辑', language: '语种', year: '年份' }[
                          view
                        ]
                      }
                    </button>
                  </div>
                )}
                <ul>
                  {visible.map((song) => {
                    const current = store.currentSongId === song.id;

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
                          ' group cursor-pointer rounded-xl py-2 text-xs transition-colors ' +
                          (current || chosen.has(song.id)
                            ? 'accent-soft-bg shadow-[inset_3px_0_var(--accent)]'
                            : 'hover:bg-slate-400/10 focus-within:bg-slate-400/10')
                        }
                      >
                        <input
                          type="checkbox"
                          aria-label={'选择 ' + song.title}
                          disabled={removing}
                          checked={chosen.has(song.id)}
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
                              (languages.includes(displayLanguage(song))
                                ? colors[displayLanguage(song)]
                                : song.vocal === '纯音乐'
                                  ? 'from-lime-500 to-teal-600'
                                  : 'from-indigo-500 to-teal-500')
                            }
                          >
                            {song.hasArchivedAudio && song.coverUrl ? (
                              <img
                                alt={song.title + '内嵌封面'}
                                src={song.coverUrl}
                                className="h-full w-full object-cover"
                              />
                            ) : ['待补充', '纯音乐'].includes(displayLanguage(song)) ? (
                              '♪'
                            ) : (
                              Array.from(displayLanguage(song))[0]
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
                            <p className="break-words text-xs opacity-70 xl:hidden">
                              {ordered.map((k) => columns[k](song)).join(' · ')}
                            </p>
                          </div>
                          {current && (
                            <AudioLines size={16} className="accent-text shrink-0" />
                          )}
                        </div>
                        {ordered.map((k) => (
                          <span
                            key={k}
                            className="hidden truncate xl:block"
                            title={columns[k](song)}
                          >
                            {columns[k](song)}
                          </span>
                        ))}
                        {!allSelected && (
                          <div
                            data-row-actions
                            className="col-span-3 flex cursor-default items-center justify-end xl:col-auto"
                          >
                            <IconButton
                              icon={Sparkles}
                              label={'情绪推荐 ' + song.title}
                              onClick={() => review([song])}
                            />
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
                              aria-label={
                                store.queue.includes(song.id) ? '已入队' : '加入队列'
                              }
                              title={
                                store.queue.includes(song.id) ? '已入队' : '加入队列'
                              }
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
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </WindowList>
          {!songs.length && (
            <p role="status" className="p-6 text-sm">
              {members?.size === 0
                ? '歌单为空，点击侧栏的编辑图标添加歌曲。'
                : store.songs.length
                  ? '未找到歌曲，请修改关键词或重置筛选。'
                  : '曲库为空，可以导入本地音频。'}
            </p>
          )}
        </div>
      </section>
      {organizing && (
        <Organizer
          selection={selected.length ? selected : songs}
          close={() => setOrganizing(false)}
        />
      )}
      {reviewIds.length > 0 && (
        <MoodReview ids={reviewIds} close={() => setReviewIds([])} />
      )}
      {editing && <TrackDetails song={editing} close={() => setEditing(null)} />}
    </section>
  );
}
