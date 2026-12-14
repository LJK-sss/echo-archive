import type { Song } from '../../types/music';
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

export async function importSongs(files: File[]) {
  const lyricsFiles = new Map(
    files
      .filter((file) => /\.lrc$/i.test(file.name))
      .map((file) => [stem(file).toLocaleLowerCase(), file]),
  );
  const audioFiles = files.filter(
    (file) =>
      file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name),
  );
  const songs: Song[] = [];
  const warnings: string[] = [];
  for (const file of audioFiles) {
    if (file.size === 0) {
      warnings.push(`${file.name} 为空，已跳过`);
      continue;
    }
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
    const durationSec = await readDuration(file);
    songs.push({
      id: crypto.randomUUID(),
      title: stem(file),
      artist: '未知歌手',
      album: '本地导入',
      year: 0,
      language: '纯音乐',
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
    });
  }
  if (!audioFiles.length) warnings.push('请选择音频文件，可同时选择同名 LRC');
  return { songs, warnings };
}
