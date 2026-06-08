import { ref, watch, type Ref } from 'vue';
import type { ArtworkSource, SpotifyTrackArtwork } from '@/composables/useContent/artwork.types.ts';
import {
  resolveFallbackImageUrlFromSources,
  resolveManualImageUrlFromSources,
  resolveSpotifyTrackIdFromSources,
} from '@/composables/useContent/resolveArtwork.ts';

const artworkCache = new Map<string, string>();
const pendingRequests = new Map<string, Promise<void>>();

function getApiBase(): string {
  return import.meta.env.PROD ? '/api/v1' : '/api/v1';
}

async function requestSpotifyTracks(trackIds: string[]): Promise<Record<string, SpotifyTrackArtwork>> {
  const url = new URL(`${getApiBase()}/spotify-track`, window.location.origin);
  url.searchParams.set('ids', trackIds.join(','));

  const response = await fetch(url.toString());

  if (!response.ok) {
    throw new Error('SPOTIFY_ARTWORK_REQUEST_FAILED');
  }

  const payload = (await response.json()) as { tracks?: Record<string, SpotifyTrackArtwork> };

  return payload.tracks || {};
}

async function loadTrackArtwork(trackIds: string[]): Promise<void> {
  const missing = trackIds.filter((trackId) => !artworkCache.has(trackId));

  if (!missing.length) {
    return;
  }

  const requestKey = missing.sort().join(',');

  if (pendingRequests.has(requestKey)) {
    await pendingRequests.get(requestKey);
    return;
  }

  const request = requestSpotifyTracks(missing)
    .then((tracks) => {
      for (const trackId of missing) {
        artworkCache.set(trackId, tracks[trackId]?.imageUrl || '');
      }
    })
    .finally(() => {
      pendingRequests.delete(requestKey);
    });

  pendingRequests.set(requestKey, request);
  await request;
}

export async function prefetchSpotifyArtwork(trackIds: string[]): Promise<void> {
  await loadTrackArtwork([...new Set(trackIds.filter(Boolean))]);
}

export function getCachedSpotifyArtwork(trackId: string): string {
  return artworkCache.get(trackId) || '';
}

export function useSongArtwork(
  getSources: () => ArtworkSource[],
): { artworkUrl: Ref<string>; isLoading: Ref<boolean> } {
  const artworkUrl = ref('');
  const isLoading = ref(false);

  watch(
    getSources,
    async (sources) => {
      const manualUrl = resolveManualImageUrlFromSources(...sources);

      if (manualUrl) {
        artworkUrl.value = manualUrl;
        isLoading.value = false;
        return;
      }

      const trackId = resolveSpotifyTrackIdFromSources(...sources);

      if (trackId) {
        const cached = getCachedSpotifyArtwork(trackId);

        if (cached) {
          artworkUrl.value = cached;
          isLoading.value = false;
          return;
        }

        isLoading.value = true;

        try {
          await loadTrackArtwork([trackId]);
          artworkUrl.value = getCachedSpotifyArtwork(trackId);
        } catch {
          artworkUrl.value = '';
        } finally {
          isLoading.value = false;
        }

        if (artworkUrl.value) {
          return;
        }
      }

      artworkUrl.value = resolveFallbackImageUrlFromSources(...sources);
      isLoading.value = false;
    },
    { immediate: true, deep: true },
  );

  return { artworkUrl, isLoading };
}
