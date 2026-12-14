import { splitTitle } from './metadata';
import type { Song } from '../../types/music';
import { accessArchivedAudio } from '../../utils/archivedAudio';
import { parseLrc, serializeLrc } from '../../utils/lrc';

function stem(file: File) {
  return file.name.replace(/\.[^.]+$/, '');
}

async function readDuration(file: File): Promise<number> {
  if (!window.AudioContext) return 0;
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    return Number.isFinite(audio.duration) ? audio.duration : 0;
  } catch {
    return 0;
  } finally {
    await context.close();
  }
}

export async function importSongs(files: File[], existing: Song[]) {
  const lyricsFiles = new Map(
    files
      .filter((file) => /\.lrc$/i.test(file.name))
      .map((file) => [stem(file).toLocaleLowerCase(), file]),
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
    const { title, artist } = splitTitle(stem(file));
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
        `《${title}》已按无歌词导入。建议同时选择同名 LRC，也可稍后在歌词工作台补充。`,
      );
    const durationSec = await readDuration(file);
    const id = crypto.randomUUID();
    try {
      await accessArchivedAudio('readwrite', (store) => store.put(file, id));
    } catch {
      warnings.push(`${file.name} 无法保存到浏览器，可能是存储空间不足`);
      continue;
    }
    titles.add(normalize(title));
    songs.push({
      id,
      title,
      artist,
      album: '待补充',
      year: 0,
      language: '待补充',
      moods: [],
      durationSec,
      coverGradient: 'from-indigo-500 to-slate-800',
      aura: {
        accent: '#818cf8',
        c1: 'rgba(79,70,229,0.45)',
        c2: 'rgba(15,118,110,0.35)',
        c3: 'rgba(30,41,59,0.3)',
      },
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
