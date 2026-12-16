import { splitTitle } from '../modules/library/metadata';

export async function readAudioTags(file: Blob) {
  try {
    const { parseBlob, selectCover } = await import('music-metadata');
    const { common, format } = await parseBlob(file, { duration: false });
    const picture = selectCover(common.picture);
    const cover =
      picture && picture.data.length
        ? new Blob([new Uint8Array(picture.data)], { type: picture.format })
        : undefined;
    return {
      rawGenres: common.genres,
      bpm: common.bpm,
      genre: common.genres?.join(' '),
      language: common.language,
      lyrics: common.lyrics
        ?.map((line) => line.text || line.syncText?.map((word) => word.text).join(' '))
        .join(' '),
      title: common.title?.trim(),
      artist:
        common.artists
          ?.map((a) => a.trim())
          .filter(Boolean)
          .join(' / ') ||
        common.artist?.trim() ||
        common.albumArtist?.trim(),
      album: common.album?.trim(),
      year: common.year || common.originalYear,
      duration: format.duration,
      cover,
    };
  } catch {
    return {};
  }
}

export function resolveTrackInfo(
  filename: string,
  tags: Awaited<ReturnType<typeof readAudioTags>>,
) {
  const fallback = splitTitle(filename);
  const artist = tags.artist;
  const collaborators = fallback.artist.split(/[,，、&]/).map((name) => name.trim());
  return {
    title: tags.title || fallback.title,
    artist:
      artist && !(collaborators.length > 1 && collaborators.includes(artist))
        ? artist
        : fallback.artist,
    album: tags.album || '待补充',
    year: tags.year || 0,
  };
}
