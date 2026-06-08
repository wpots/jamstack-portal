import {
  resolveManualImageUrlFromSources,
  resolveSpotifyTrackIdFromSources,
} from '@/composables/useContent/resolveArtwork.ts';
import type { ProgramItem, ProgramSongEntry } from '@/composables/useContent/program.types';
import { findRepertoireMatch } from '@/composables/useFeedback/resolveRatingSong.ts';

export type FeedbackDisplaySong = {
  sys?: { id?: string };
  title?: string;
  artist?: string;
  spotifyTrackId?: string;
  imageUrl?: string;
};

type RepertoireSong = FeedbackDisplaySong & {
  sys?: { id?: string };
};

export function isProgramSongPerformed(
  song: ProgramSongEntry,
  repertoire: RepertoireSong[] = [],
): boolean {
  if (song.linkedScore?.sys?.id) {
    return true;
  }

  return Boolean(findRepertoireMatch(song, repertoire));
}

function mapPerformedSong(
  song: ProgramSongEntry,
  repertoire: RepertoireSong[],
): FeedbackDisplaySong | null {
  const linkedScoreId = song.linkedScore?.sys?.id;
  const fromRepertoire = findRepertoireMatch(song, repertoire);
  const linked = song.linkedScore;

  if (linkedScoreId) {
    return {
      sys: { id: linkedScoreId },
      title: linked?.title || song.title || fromRepertoire?.title,
      artist: linked?.artist || song.artist || fromRepertoire?.artist,
      spotifyTrackId: resolveSpotifyTrackIdFromSources(song, linked, fromRepertoire),
      imageUrl: resolveManualImageUrlFromSources(song, linked, fromRepertoire),
    };
  }

  if (fromRepertoire?.sys?.id) {
    return {
      sys: { id: fromRepertoire.sys.id },
      title: fromRepertoire.title || song.title,
      artist: fromRepertoire.artist || song.artist,
      spotifyTrackId: resolveSpotifyTrackIdFromSources(song, fromRepertoire),
      imageUrl: resolveManualImageUrlFromSources(song, fromRepertoire),
    };
  }

  return null;
}

function mapReferenceSong(song: ProgramSongEntry): FeedbackDisplaySong {
  return {
    title: song.title,
    artist: song.artist,
    spotifyTrackId: song.spotifyTrackId,
    imageUrl: song.imageUrl,
  };
}

export function getProgramSongLists(
  programItems: ProgramItem[] = [],
  repertoire: RepertoireSong[] = [],
) {
  const performedSongs: FeedbackDisplaySong[] = [];
  const referenceSongs: FeedbackDisplaySong[] = [];
  const seenPerformed = new Set<string>();
  const seenReference = new Set<string>();

  for (const item of programItems) {
    if (item.type !== 'set' || !Array.isArray(item.songs)) {
      continue;
    }

    for (const song of item.songs) {
      if (isProgramSongPerformed(song, repertoire)) {
        const mapped = mapPerformedSong(song, repertoire);
        const dedupeKey = mapped?.sys?.id || (mapped?.title || '').toLowerCase();

        if (!mapped || !dedupeKey || seenPerformed.has(dedupeKey)) {
          continue;
        }

        seenPerformed.add(dedupeKey);
        performedSongs.push(mapped);
        continue;
      }

      const titleKey = (song.title || '').toLowerCase();

      if (!titleKey || seenReference.has(titleKey)) {
        continue;
      }

      seenReference.add(titleKey);
      referenceSongs.push(mapReferenceSong(song));
    }
  }

  return { performedSongs, referenceSongs };
}
