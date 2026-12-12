import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PLAYLIST_SHORTCUTS } from '../../data/mockSongs';
import { useMusicStore } from '../../store/useMusicStore';
import type { LanguageTag, MoodTag } from '../../types/music';
import { formatDisplayTime } from '../../utils/lrc';
import { importSongs } from './importSongs';

export function LibraryView() {
  const store = useMusicStore(
    useShallow((state) => ({
      songs: state.songs,
      queue: state.queue,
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
    })),
  );
  const [importing, setImporting] = useState(false);
  const query = store.searchQuery.trim().toLocaleLowerCase();
  const languages = [...new Set(store.songs.map((song) => song.language))];
  const moods = [...new Set(store.songs.flatMap((song) => song.moods))];
  const songs = store.songs.filter((song) => {
    const fields = [song.title, song.artist, song.album].map((value) =>
      value.toLocaleLowerCase(),
    );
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

  return (
    <section className="space-y-4" aria-labelledby="library-title">
      <header className="glass-panel rounded-3xl p-6">
        <h1 id="library-title" className="text-3xl font-bold">
          我的本地曲库
        </h1>
        <p className="mt-2 text-sm">
          {PLAYLIST_SHORTCUTS.find((item) => item.id === store.activeShortcutId)?.name} ·{' '}
          {songs.length} / {store.songs.length} 首
        </p>
        <label className="mt-4 block text-sm">
          导入本地音频和同名 LRC
          <input
            className="mt-2 block max-w-full"
            type="file"
            multiple
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.lrc"
            disabled={importing}
            onChange={async (event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (!files.length) return;
              setImporting(true);
              try {
                const result = await importSongs(files);
                store.addImportedSongs(result.songs);
                if (result.songs.length)
                  store.showToast('success', `已导入 ${result.songs.length} 首`);
                if (result.warnings.length)
                  store.showToast('warning', result.warnings.join('；'));
              } catch {
                store.showToast('error', '导入失败，请重新选择文件。');
              } finally {
                setImporting(false);
              }
            }}
          />
        </label>
        <p className="mt-2 text-xs opacity-75">
          {importing ? '正在读取音频…' : '导入曲目仅在当前会话可用，校对后可导出歌词。'}
        </p>
      </header>
      <div className="glass-panel flex flex-wrap items-end gap-3 rounded-2xl p-4">
        <label className="min-w-44 flex-1 text-sm">
          搜索歌曲
          <input
            className="mt-1 block w-full rounded-lg border border-current/20 bg-transparent px-3 py-2"
            placeholder="歌名、歌手或专辑"
            value={store.searchQuery}
            onChange={(event) => store.setSearchQuery(event.target.value)}
          />
        </label>
        <label className="text-sm">
          匹配方式
          <select
            className="ml-2 rounded-md bg-white p-2 dark:bg-slate-800"
            value={store.searchMode}
            onChange={(event) =>
              store.setSearchMode(event.target.value === 'strict' ? 'strict' : 'fuzzy')
            }
          >
            <option value="fuzzy">模糊包含</option>
            <option value="strict">严格匹配</option>
          </select>
        </label>
        <label className="text-sm">
          复核状态
          <select
            className="ml-2 rounded-md bg-white p-2 dark:bg-slate-800"
            value={store.statusFilter}
            onChange={(event) => {
              const value = event.target.value;
              store.setStatusFilter(
                value === 'reviewed' || value === 'unreviewed' ? value : 'all',
              );
            }}
          >
            <option value="all">全部</option>
            <option value="unreviewed">待复核</option>
            <option value="reviewed">已复核</option>
          </select>
        </label>
        <button
          type="button"
          className="accent-text p-2 text-sm"
          onClick={store.resetFilters}
        >
          重置筛选
        </button>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="语种与心情筛选">
        {languages.map((language: LanguageTag) => (
          <button
            key={language}
            type="button"
            aria-pressed={store.selectedLanguages.includes(language)}
            className="glass-panel rounded-full px-3 py-1 text-sm aria-pressed:font-bold aria-pressed:underline"
            onClick={() => store.toggleLanguageFilter(language)}
          >
            {language}
          </button>
        ))}
        {moods.map((mood: MoodTag) => (
          <button
            key={mood}
            type="button"
            aria-pressed={store.selectedMoods.includes(mood)}
            className="glass-panel rounded-full px-3 py-1 text-sm aria-pressed:font-bold aria-pressed:underline"
            onClick={() => store.toggleMoodFilter(mood)}
          >
            {mood}
          </button>
        ))}
      </div>
      {songs.length ? (
        <section className="glass-panel rounded-2xl p-4" aria-label="歌曲列表">
          <button
            type="button"
            className="accent-text mb-3 text-sm"
            onClick={() => store.addManyToQueue(songs.map((song) => song.id))}
          >
            将结果加入队列
          </button>
          <ul className="divide-y divide-slate-400/25">
            {songs.map((song) => (
              <li key={song.id} className="flex flex-wrap items-center gap-3 py-3">
                <span
                  className={`h-10 w-10 shrink-0 rounded-lg bg-gradient-to-br ${song.coverGradient}`}
                  aria-hidden="true"
                />
                <div className="min-w-32 flex-1">
                  <p className="font-semibold">{song.title}</p>
                  <p className="text-xs opacity-75">
                    {song.artist} · {song.album} · {song.language}
                  </p>
                </div>
                <span className="text-xs">{formatDisplayTime(song.durationSec)}</span>
                <span className="text-xs">
                  {song.lyricsStatus === 'reviewed' ? '已复核' : '待复核'}
                </span>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <button
                    type="button"
                    className="accent-text"
                    onClick={() => store.playSong(song.id)}
                  >
                    播放
                  </button>
                  <button
                    type="button"
                    className="accent-text"
                    disabled={store.queue.includes(song.id)}
                    onClick={() => store.addToQueue(song.id)}
                  >
                    {store.queue.includes(song.id) ? '已入队' : '加入队列'}
                  </button>
                  <button
                    type="button"
                    className="accent-text"
                    onClick={() => store.openLyricsModal(song.id)}
                  >
                    校对歌词
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="glass-panel rounded-2xl p-6" role="status">
          未找到歌曲，请修改关键词或重置筛选。
        </p>
      )}
    </section>
  );
}
