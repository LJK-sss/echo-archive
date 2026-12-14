import { splitTitle } from './metadata';
import type { Song } from '../../types/music';
import { accessArchivedAudio } from '../../utils/archivedAudio';
import { parseLrc, serializeLrc } from '../../utils/lrc';

function stem(file: File) {
  return file.name.replace(/\.[^.]+$/, '');
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  );
}

function readSyncsafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function detectImageMime(bytes: Uint8Array, declaredMime?: string): string {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === 'GIF8') {
    return 'image/gif';
  }
  if (declaredMime && declaredMime.toLowerCase().startsWith('image/')) {
    return declaredMime.toLowerCase();
  }
  return 'image/jpeg';
}

function extractId3Cover(bytes: Uint8Array): Blob | null {
  if (bytes.length < 10 || readAscii(bytes, 0, 3) !== 'ID3') return null;
  const verMajor = bytes[3];
  const flags = bytes[5];
  const tagSize = readSyncsafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let pos = 10;
  if (verMajor >= 3 && (flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
    const extSize = verMajor === 4 ? readSyncsafeInt(bytes, pos) : readUint32BE(bytes, pos) + 4;
    pos += extSize;
  }

  const headerSize = verMajor === 2 ? 6 : 10;
  while (pos + headerSize <= tagEnd) {
    if (bytes[pos] === 0) break;
    const frameId = readAscii(bytes, pos, pos + (verMajor === 2 ? 3 : 4));
    let frameSize = 0;
    let frameFlags = 0;
    if (verMajor === 2) {
      frameSize = (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
    } else if (verMajor === 4) {
      frameSize = readSyncsafeInt(bytes, pos + 4);
      frameFlags = (bytes[pos + 8] << 8) | bytes[pos + 9];
    } else {
      frameSize = readUint32BE(bytes, pos + 4);
      frameFlags = (bytes[pos + 8] << 8) | bytes[pos + 9];
    }

    pos += headerSize;
    if (frameSize <= 0 || pos + frameSize > tagEnd) break;
    const frameEnd = pos + frameSize;

    if (frameId === 'APIC' || frameId === 'PIC') {
      let cursor = pos;
      // ID3v2.4 Data Length Indicator flag
      if (verMajor === 4 && (frameFlags & 0x0001) !== 0) {
        cursor += 4;
      }
      if (cursor >= frameEnd) return null;

      const encoding = bytes[cursor];
      cursor += 1;

      let declaredMime = '';
      if (frameId === 'PIC') {
        const fmt = readAscii(bytes, cursor, cursor + 3).toLowerCase();
        declaredMime = fmt === 'png' ? 'image/png' : 'image/jpeg';
        cursor += 3;
      } else {
        let mimeEnd = cursor;
        while (mimeEnd < frameEnd && bytes[mimeEnd] !== 0) {
          mimeEnd += 1;
        }
        declaredMime = readAscii(bytes, cursor, mimeEnd);
        cursor = mimeEnd + 1;
      }

      // Skip picture type byte
      cursor += 1;

      // Skip null-terminated description
      if (encoding === 1 || encoding === 2) {
        while (cursor + 1 < frameEnd) {
          if (bytes[cursor] === 0 && bytes[cursor + 1] === 0) {
            cursor += 2;
            break;
          }
          cursor += 2;
        }
      } else {
        while (cursor < frameEnd && bytes[cursor] !== 0) {
          cursor += 1;
        }
        cursor += 1;
      }

      if (cursor < frameEnd) {
        const imgBytes = bytes.slice(cursor, frameEnd);
        if (imgBytes.length > 0) {
          return new Blob([imgBytes], { type: detectImageMime(imgBytes, declaredMime) });
        }
      }
    }

    pos = frameEnd;
  }

  return null;
}

function extractFlacCover(bytes: Uint8Array): Blob | null {
  if (bytes.length < 8 || readAscii(bytes, 0, 4) !== 'fLaC') return null;
  let pos = 4;
  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    pos += 4;
    if (pos + blockLen > bytes.length) break;

    if (blockType === 6 && blockLen > 32) {
      let cursor = pos + 4; // skip picture type
      const mimeLen = readUint32BE(bytes, cursor);
      cursor += 4;
      const declaredMime = readAscii(bytes, cursor, cursor + mimeLen);
      cursor += mimeLen;
      const descLen = readUint32BE(bytes, cursor);
      cursor += 4 + descLen + 16; // skip description + width/height/depth/colors
      if (cursor + 4 <= pos + blockLen) {
        const imgLen = readUint32BE(bytes, cursor);
        cursor += 4;
        if (imgLen > 0 && cursor + imgLen <= pos + blockLen) {
          const imgBytes = bytes.slice(cursor, cursor + imgLen);
          return new Blob([imgBytes], { type: detectImageMime(imgBytes, declaredMime) });
        }
      }
    }

    pos += blockLen;
    if (isLast) break;
  }
  return null;
}

function findMp4CoverData(bytes: Uint8Array, start: number, end: number): Blob | null {
  let pos = start;
  while (pos + 8 <= end) {
    let size = readUint32BE(bytes, pos);
    const type = readAscii(bytes, pos + 4, pos + 8);
    let headerLen = 8;
    if (size === 1 && pos + 16 <= end) {
      // 64-bit extended size (read lower 32 bits for practical file sizes)
      size = readUint32BE(bytes, pos + 12);
      headerLen = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerLen || pos + size > end) break;

    const payloadStart = pos + headerLen;
    const atomEnd = pos + size;

    if (type === 'covr') {
      let inner = payloadStart;
      while (inner + 16 <= atomEnd) {
        const innerSize = readUint32BE(bytes, inner);
        const innerType = readAscii(bytes, inner + 4, inner + 8);
        if (innerSize < 16 || inner + innerSize > atomEnd) break;
        if (innerType === 'data') {
          const imgBytes = bytes.slice(inner + 16, inner + innerSize);
          if (imgBytes.length > 0) {
            return new Blob([imgBytes], { type: detectImageMime(imgBytes) });
          }
        }
        inner += innerSize;
      }
    } else if (type === 'moov' || type === 'udta' || type === 'ilst') {
      const found = findMp4CoverData(bytes, payloadStart, atomEnd);
      if (found) return found;
    } else if (type === 'meta' && payloadStart + 4 <= atomEnd) {
      const found = findMp4CoverData(bytes, payloadStart + 4, atomEnd);
      if (found) return found;
    }

    pos = atomEnd;
  }
  return null;
}

function extractEmbeddedCoverUrl(buffer: ArrayBuffer): string | undefined {
  try {
    const bytes = new Uint8Array(buffer);
    const blob =
      extractId3Cover(bytes) ??
      extractFlacCover(bytes) ??
      findMp4CoverData(bytes, 0, bytes.length);
    if (!blob || blob.size === 0) return undefined;
    return URL.createObjectURL(blob);
  } catch {
    return undefined;
  }
}

async function readDuration(buffer: ArrayBuffer): Promise<number> {
  if (!window.AudioContext) return 0;
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(buffer.slice(0));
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

    const id = crypto.randomUUID();
    try {
      await accessArchivedAudio('readwrite', (store) => store.put(file, id));
    } catch {
      warnings.push(`${file.name} 无法保存到浏览器，可能是存储空间不足`);
      continue;
    }
    titles.add(normalize(title));
    let buffer: ArrayBuffer | null = null;
    try {
      buffer = await file.arrayBuffer();
    } catch {
      buffer = null;
    }
    const coverUrl = buffer ? extractEmbeddedCoverUrl(buffer) : undefined;
    const durationSec = buffer ? await readDuration(buffer) : 0;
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
      coverUrl,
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
