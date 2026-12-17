import { genresOf } from './catalog';
import { detectLanguage, detectVocal, isTranslationLrcName } from '../../utils/language';
import { detectEditions } from '../../utils/edition';
import { readAudioTags, resolveTrackInfo } from '../../utils/audioTags';
import type { Song } from '../../types/music';
import { accessArchivedAudio } from '../../utils/archivedAudio';
import { parseLrc, serializeLrc } from '../../utils/lrc';

function stem(file: File) {
  return file.name.replace(/\.[^.]+$/, '');
}

async function readDuration(file: File): Promise<number> {
  if (!window.AudioContext) return 0;
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    return Number.isFinite(audio.duration) ? audio.duration : 0;
  } catch {
    return 0;
  } finally {
    await context?.close().catch(() => undefined);
  }
}

export async function importSongs(files: File[], existing: Song[]) {
  const lyricsFiles = new Map(
    files
      .filter((file) => /\.lrc$/i.test(file.name) && !isTranslationLrcName(file.name))
      .map((file) => [stem(file).toLocaleLowerCase(), file]),
  );
  const translationFiles = new Set(
    files
      .filter((file) => isTranslationLrcName(file.name))
      .map((file) => file.name.replace(/\.t\.lrc$/i, '').toLocaleLowerCase()),
  );
  const audioFiles = files.filter(
    (file) =>
      !/\.lrc$/i.test(file.name) &&
      (file.type.startsWith('audio/') ||
        /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name)),
  );
  const songs: Song[] = [];
  const warnings: string[] = [];
  const normalize = (value: string) => value.trim().normalize('NFKC').toLowerCase();
  const titles = new Set(existing.map((song) => normalize(song.title)));
  for (const file of audioFiles) {
    if (file.size === 0) {
      warnings.push(`${file.name} 为空，已跳过`);
      continue;
    }
    const tags = await readAudioTags(file);
    const { title, artist, album, year } = resolveTrackInfo(stem(file), tags);
    if (
      titles.has(normalize(title)) &&
      !window.confirm(`《${title}》已有同名归档，仍要保留两份吗？`)
    )
      continue;
    const lrc = lyricsFiles.get(stem(file).toLocaleLowerCase());
    let lrcRaw = '';
    if (lrc) {
      try {
        lrcRaw = serializeLrc(parseLrc(await lrc.text()));
        if (!lrcRaw) warnings.push(`${lrc.name} 没有可读取的时间戳`);
      } catch {
        warnings.push(`${lrc.name} 读取失败`);
      }
    }
    if (!lrcRaw)
      warnings.push(
        translationFiles.has(stem(file).toLocaleLowerCase())
          ? `《${title}》只有翻译歌词（.t.lrc），未当作原词导入。请选择原词 LRC，或在歌词工作台补充。`
          : `《${title}》已按无歌词导入。建议同时选择同名 LRC，也可稍后在歌词工作台补充。`,
      );

    const id = crypto.randomUUID();
    try {
      await accessArchivedAudio('readwrite', (store) => {
        store.put(tags, 'tags:1:' + id);
        return store.put(file, id);
      });
    } catch {
      warnings.push(`${file.name} 无法保存到浏览器，可能是存储空间不足`);
      continue;
    }
    titles.add(normalize(title));
    const coverUrl = tags.cover ? URL.createObjectURL(tags.cover) : undefined;
    const durationSec = tags.duration || (await readDuration(file));
    const lyricsText = lrcRaw || tags.lyrics;
    const editions = detectEditions(title, album, file.name);
    songs.push({
      id,
      title,
      artist,
      album,
      year,
      ...detectLanguage(tags.language, lyricsText, editions),
      vocal: detectVocal(tags.language, lyricsText, editions),
      moods: [],
      durationSec,
      coverGradient: 'from-indigo-500 to-slate-800',
      coverUrl,
      aura: {
        accent: '#818cf8',
        c1: 'rgba(79,70,229,0.45)',
        c2: 'rgba(15,118,110,0.35)',
        c3: 'rgba(30,41,59,0.3)',
      },
      rawGenres: tags.rawGenres,
      genres: genresOf(tags.rawGenres),
      ...(tags.rawGenres?.length ? { genresOrigin: 'file' as const } : {}),
      bpm: tags.bpm,
      audioUrl: URL.createObjectURL(file),
      lrcRaw,
      lyricsStatus: 'unreviewed',
      playCount: 0,
      isLocalBlob: true,
      hasArchivedAudio: true,
    });
  }
  if (!audioFiles.length)
    warnings.push('曲库需要音频文件。单独补充 LRC 请打开对应歌曲的歌词工作台。');
  return { songs, warnings };
}
