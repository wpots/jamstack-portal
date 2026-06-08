type SpotifyTokenResponse = {
  access_token: string;
  expires_in: number;
};

type SpotifyImage = {
  url: string;
  width?: number;
  height?: number;
};

type SpotifyTrack = {
  id: string;
  name: string;
  album?: {
    name?: string;
    images?: SpotifyImage[];
  };
  artists?: Array<{ name?: string }>;
};

type SpotifyTracksResponse = {
  tracks?: Array<SpotifyTrack | null>;
};

let cachedToken = '';
let tokenExpiresAt = 0;

function pickSpotifyImage(images: SpotifyImage[] = []): string {
  if (!images.length) {
    return '';
  }

  const sorted = [...images].sort((left, right) => (right.width || 0) - (left.width || 0));
  const medium = sorted.find((image) => (image.width || 0) >= 200 && (image.width || 0) <= 350);

  return medium?.url || sorted[0]?.url || '';
}

function getSpotifyCredentials() {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    throw new Error('SPOTIFY_NOT_CONFIGURED');
  }

  return { clientId, clientSecret };
}

async function getSpotifyAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }

  const { clientId, clientSecret } = getSpotifyCredentials();
  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (!response.ok) {
    throw new Error('SPOTIFY_TOKEN_FAILED');
  }

  const payload = (await response.json()) as SpotifyTokenResponse;
  cachedToken = payload.access_token;
  tokenExpiresAt = Date.now() + Math.max(payload.expires_in - 60, 60) * 1000;

  return cachedToken;
}

export type ResolvedSpotifyTrack = {
  id: string;
  title: string;
  artist: string;
  imageUrl: string;
  albumName?: string;
};

function mapSpotifyTrack(track: SpotifyTrack | null | undefined): ResolvedSpotifyTrack | null {
  if (!track?.id) {
    return null;
  }

  return {
    id: track.id,
    title: track.name || '',
    artist: track.artists?.[0]?.name || '',
    imageUrl: pickSpotifyImage(track.album?.images),
    albumName: track.album?.name,
  };
}

export async function fetchSpotifyTracksByIds(
  trackIds: string[],
): Promise<Record<string, ResolvedSpotifyTrack>> {
  const uniqueIds = [...new Set(trackIds.filter(Boolean))];

  if (!uniqueIds.length) {
    return {};
  }

  const token = await getSpotifyAccessToken();
  const tracks: Record<string, ResolvedSpotifyTrack> = {};

  for (let index = 0; index < uniqueIds.length; index += 50) {
    const chunk = uniqueIds.slice(index, index + 50);
    const url = new URL('https://api.spotify.com/v1/tracks');
    url.searchParams.set('ids', chunk.join(','));

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error('SPOTIFY_TRACKS_FAILED');
    }

    const payload = (await response.json()) as SpotifyTracksResponse;

    for (const track of payload.tracks || []) {
      const mapped = mapSpotifyTrack(track);

      if (mapped) {
        tracks[mapped.id] = mapped;
      }
    }
  }

  return tracks;
}
