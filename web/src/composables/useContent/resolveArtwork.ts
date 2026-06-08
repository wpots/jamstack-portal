import type { ArtworkSource } from './artwork.types.ts';

function isSpotifyHostedUrl(url: string): boolean {
  return /(?:scdn\.co|spotifycdn\.com)/i.test(url);
}

export function resolveManualImageUrl(source?: ArtworkSource): string {
  const url = source?.imageUrl?.trim() || '';

  if (!url || isSpotifyHostedUrl(url)) {
    return '';
  }

  return url;
}

export function resolveSpotifyTrackId(source?: ArtworkSource): string {
  return source?.spotifyTrackId?.trim() || '';
}

export function resolveManualImageUrlFromSources(
  ...sources: (ArtworkSource | undefined)[]
): string {
  for (const source of sources) {
    const imageUrl = resolveManualImageUrl(source);

    if (imageUrl) {
      return imageUrl;
    }
  }

  return '';
}

export function resolveFallbackImageUrl(source?: ArtworkSource): string {
  return source?.imageUrl?.trim() || '';
}

export function resolveFallbackImageUrlFromSources(
  ...sources: (ArtworkSource | undefined)[]
): string {
  for (const source of sources) {
    const imageUrl = resolveFallbackImageUrl(source);

    if (imageUrl) {
      return imageUrl;
    }
  }

  return '';
}

export function resolveSpotifyTrackIdFromSources(
  ...sources: (ArtworkSource | undefined)[]
): string {
  for (const source of sources) {
    const trackId = resolveSpotifyTrackId(source);

    if (trackId) {
      return trackId;
    }
  }

  return '';
}
