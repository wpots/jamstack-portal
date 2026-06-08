import { createJsonResponse, ensureGetRequest } from './_shared/feedback';
import { fetchSpotifyTracksByIds } from './_shared/spotify';

type NetlifyEvent = {
  httpMethod?: string;
  queryStringParameters?: Record<string, string | undefined> | null;
};

function parseTrackIds(value?: string | null): string[] {
  if (!value?.trim()) {
    return [];
  }

  return [...new Set(value.split(',').map((id) => id.trim()).filter(Boolean))];
}

export async function handler(event: NetlifyEvent) {
  try {
    ensureGetRequest(event);

    const ids = parseTrackIds(event.queryStringParameters?.ids || event.queryStringParameters?.id);

    if (!ids.length) {
      return createJsonResponse(400, { error: 'MISSING_TRACK_IDS' });
    }

    if (ids.length > 100) {
      return createJsonResponse(400, { error: 'TOO_MANY_TRACK_IDS' });
    }

    const tracks = await fetchSpotifyTracksByIds(ids);
    const oneWeekInSeconds = 60 * 60 * 24 * 7;

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${oneWeekInSeconds}, s-maxage=${oneWeekInSeconds}`,
      },
      body: JSON.stringify({ tracks }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';

    if (message === 'METHOD_NOT_ALLOWED') {
      return createJsonResponse(405, { error: message });
    }

    if (message === 'SPOTIFY_NOT_CONFIGURED') {
      return createJsonResponse(503, { error: message });
    }

    return createJsonResponse(502, { error: 'SPOTIFY_LOOKUP_FAILED' });
  }
}
