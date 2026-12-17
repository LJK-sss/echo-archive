import { recordFeedback } from '../../services/learning';
import { genreAliases } from './catalog';
import { languages, moods, vocals } from './metadata';
import { useEffect, useRef, useState } from 'react';
import type { Song, VocalTag } from '../../types/music';
import { useMusicStore } from '../../store/useMusicStore';
import { normalizeGenres, normalizeMoodTag, normalizeMoods } from '../../utils/tags';

export function TrackDetails({ song, close }: { song: Song; close: () => void }) {
  const songs = useMusicStore((s) => s.songs);
  const [draft, setDraft] = useState('');
  const [language, setLanguage] = useState(
    song.language === '纯音乐' ? '待补充' : song.language,
  );
  const [vocal, setVocal] = useState<VocalTag>(song.vocal ?? '未知');
  function addMood() {
    const value = draft.trim();
    if (!value) return;
    const tag = normalizeMoodTag(value);
    setTags([...new Set([...tags, tag])]);
    if (tag !== value) setRawMoods([...new Set([...rawMoods, value])]);
    setDraft('');
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const [tags, setTags] = useState(song.moods);
  const [rawMoods, setRawMoods] = useState<string[]>(song.rawMoods ?? []);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      aria-label="编辑歌曲信息"
      className="glass-modal w-[min(26rem,92vw)] rounded-3xl p-6 text-inherit backdrop:bg-black/60"
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const title = String(values.get('title')).trim();
          if (!title) return;
          const nextLanguage =
            vocal === '纯音乐' ? '待补充' : language.trim() || '待补充';
          const rawGenresText = String(values.get('genres')).trim();
          const nextGenres = normalizeGenres([rawGenresText]);
          const genresChanged =
            JSON.stringify(nextGenres) !== JSON.stringify(song.genres ?? []);
          const moodInput = normalizeMoods([...tags, draft]);
          const nextTags = moodInput.tags;
          const nextRawMoods = [...new Set([...rawMoods, ...moodInput.raw])].filter(
            (raw) => nextTags.includes(normalizeMoodTag(raw)),
          );
          const changes = {
            title,
            artist: String(values.get('artist')).trim() || '未知歌手',
            album: String(values.get('album')).trim() || '待补充',
            genres: nextGenres,
            ...(genresChanged
              ? {
                  rawGenres: rawGenresText ? [rawGenresText] : [],
                  genresOrigin: 'manual' as const,
                }
              : {}),
            year: Number(values.get('year')) || 0,
            vocal,
            languageInferred:
              nextLanguage === song.language && vocal === (song.vocal ?? '未知')
                ? song.languageInferred
                : false,
            language: nextLanguage,
            ...(tags !== song.moods || draft.trim()
              ? {
                  moods: nextTags,
                  ...(nextRawMoods.length ? { rawMoods: nextRawMoods } : {}),
                  autoMoods: false,
                  moodOrigin: 'edit' as const,
                  moodSuggestion: null,
                }
              : {}),
          };
          if (changes.moods)
            recordFeedback(
              {
                ...song,
                genres: changes.genres,
                language: changes.language,
                vocal: changes.vocal,
                artist: changes.artist,
              },
              changes.moods,
              true,
            );
          useMusicStore.setState((state) => {
            const songs = state.songs.map((item) =>
              item.id === song.id ? { ...item, ...changes } : item,
            );
            return {
              songs,
              currentSong: songs.find((item) => item.id === state.currentSongId) ?? null,
            };
          });
          close();
          useMusicStore.getState().showToast('success', '歌曲信息已保存');
        }}
      >
        <h2 className="text-lg font-bold">编辑歌曲信息</h2>
        {(['title', 'artist', 'album'] as const).map((key) => (
          <label key={key} className="block text-sm">
            {{ title: '歌名', artist: '歌手', album: '专辑' }[key]}
            <input
              className="mt-1 block w-full rounded-lg border border-slate-400/30 bg-transparent p-2"
              name={key}
              defaultValue={song[key]}
              required={key === 'title'}
              pattern={key === 'title' ? '.*\\S.*' : undefined}
            />
          </label>
        ))}
        <label className="block text-sm">
          曲风
          <input
            className="mt-1 block w-full rounded-lg border border-slate-400/30 bg-transparent p-2"
            list="genres"
            name="genres"
            placeholder="多个曲风用逗号分隔"
            defaultValue={song.genres?.join('，')}
          />
          <datalist id="genres">
            {Object.keys(genreAliases).map((g) => (
              <option value={g} key={g} />
            ))}
          </datalist>
        </label>
        <label className="block text-sm">
          发行年份
          <input
            type="number"
            name="year"
            min="1000"
            max="9999"
            defaultValue={song.year || ''}
            placeholder="待补充"
            className="mt-1 block w-full rounded-lg border border-slate-400/30 bg-transparent p-2"
          />
        </label>
        <label className="block text-sm">
          人声
          <select
            aria-label="人声"
            value={vocal}
            onChange={(e) => setVocal(e.target.value as VocalTag)}
            className="mt-1 block w-full rounded-lg border border-slate-400/30 bg-transparent p-2"
          >
            {vocals.map((item) => (
              <option key={item} value={item} className="text-slate-900">
                {item}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend className="mb-2 border-l-4 border-[var(--accent)] pl-2 text-sm font-bold">
            语种
          </legend>
          <input
            aria-label="语种"
            list="languages"
            value={language}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setLanguage(e.target.value)}
            maxLength={16}
            placeholder={vocal === '纯音乐' ? '纯音乐不填写语种' : '选择或填写语种'}
            disabled={vocal === '纯音乐'}
            className="w-full rounded-lg border border-slate-400/30 bg-transparent p-2 text-sm disabled:opacity-40"
          />
          <datalist id="languages">
            {[
              ...new Set([
                ...languages,
                ...songs.map((s) => s.language).filter((lang) => lang !== '纯音乐'),
              ]),
            ].map((lang) => (
              <option key={lang} value={lang} />
            ))}
          </datalist>
          <p className="mt-1 text-xs opacity-70">
            {vocal === '纯音乐'
              ? '纯音乐只记录在“人声”一项，语种留空'
              : song.languageInferred
                ? '语种由系统推测，可修改后保存确认'
                : '可直接输入其他语种'}
          </p>
        </fieldset>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-3 border-l-4 border-[var(--accent)] pl-2 text-sm font-bold">
            情绪标签
          </legend>
          {[...new Set([...moods, ...songs.flatMap((s) => s.moods), ...tags])].map(
            (tag) => (
              <button
                key={tag}
                type="button"
                aria-pressed={tags.includes(tag)}
                className="rounded-full bg-slate-400/15 px-3 py-1 text-xs aria-pressed:bg-[var(--accent)] aria-pressed:text-white"
                onClick={() =>
                  setTags(
                    tags.includes(tag)
                      ? tags.filter((item) => item !== tag)
                      : [...tags, tag],
                  )
                }
              >
                {tag}
              </button>
            ),
          )}
          <div className="flex w-full gap-2 text-sm">
            <input
              aria-label="自定义情绪"
              placeholder="输入其他情绪"
              className="min-w-0 flex-1 rounded-lg border border-slate-400/30 bg-transparent p-2"
              maxLength={16}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addMood();
                }
              }}
            />
            <button
              type="button"
              className="accent-text font-bold"
              disabled={!draft.trim()}
              onClick={addMood}
            >
              添加
            </button>
          </div>
        </fieldset>
        <div className="flex justify-end gap-4 text-sm">
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="accent-btn rounded-full px-5 py-2 text-white">
            保存信息
          </button>
        </div>
      </form>
    </dialog>
  );
}
