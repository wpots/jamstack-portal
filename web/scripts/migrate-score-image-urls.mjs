#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, '.env');
const reportPath = path.join(__dirname, 'output', 'score-image-migration.json');

const args = new Set(process.argv.slice(2));
const shouldApply = args.has('--apply');
const shouldPublish = !args.has('--no-publish');
const onlyMissing = !args.has('--all');

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  return fs.readFileSync(filePath, 'utf8')
    .split('\n')
    .reduce((env, line) => {
      const trimmed = line.trim();

      if (!trimmed || trimmed.startsWith('#')) {
        return env;
      }

      const separatorIndex = trimmed.indexOf('=');

      if (separatorIndex === -1) {
        return env;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim();

      env[key] = value;
      return env;
    }, {});
}

function requireEnv(env, keys) {
  const missing = keys.filter((key) => !env[key]?.trim());

  if (missing.length) {
    throw new Error(`Ontbrekende env vars: ${missing.join(', ')}`);
  }
}

function normalizeText(value = '') {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .replaceAll(/[^a-z0-9\s]+/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function escapeSpotifyQuery(value = '') {
  return value.replaceAll('"', '\\"');
}

const TITLE_SEARCH_OVERRIDES = {
  'uptown funk': 'Uptown Funk',
  'put your record on': 'Put Your Records On',
};

function normalizeTitleForSearch(title = '') {
  const override = TITLE_SEARCH_OVERRIDES[normalizeText(title)];

  return override || title.trim();
}

function buildSearchQueries(title, artist) {
  const normalizedTitle = normalizeTitleForSearch(title);
  const queries = [
    [
      `track:"${escapeSpotifyQuery(normalizedTitle)}"`,
      artist ? `artist:"${escapeSpotifyQuery(artist)}"` : '',
    ]
      .filter(Boolean)
      .join(' '),
    [normalizedTitle, artist].filter(Boolean).join(' '),
    normalizedTitle,
  ];

  if (normalizedTitle !== title.trim()) {
    queries.push([title.trim(), artist].filter(Boolean).join(' '));
  }

  return [...new Set(queries)];
}

function pickSpotifyImage(images = []) {
  if (!images.length) {
    return '';
  }

  const sorted = [...images].sort((left, right) => (right.width || 0) - (left.width || 0));
  const medium = sorted.find((image) => (image.width || 0) >= 200 && (image.width || 0) <= 350);

  return medium?.url || sorted[0]?.url || '';
}

function scoreSpotifyMatch(track, title, artist) {
  const trackTitle = normalizeText(track?.name);
  const trackArtist = normalizeText(track?.artists?.[0]?.name);
  const wantedTitle = normalizeText(title);
  const wantedArtist = normalizeText(artist);

  let score = 0;

  if (trackTitle === wantedTitle) {
    score += 4;
  } else if (trackTitle.includes(wantedTitle) || wantedTitle.includes(trackTitle)) {
    score += 2;
  }

  if (trackArtist === wantedArtist) {
    score += 4;
  } else if (
    trackArtist.includes(wantedArtist) ||
    wantedArtist.includes(trackArtist)
  ) {
    score += 2;
  }

  return score;
}

async function getSpotifyToken(clientId, clientSecret) {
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
    throw new Error(`Spotify token request failed: ${response.status} ${await response.text()}`);
  }

  const payload = await response.json();
  return payload.access_token;
}

async function requestSpotifySearch(token, query) {
  const url = new URL('https://api.spotify.com/v1/search');
  url.searchParams.set('q', query);
  url.searchParams.set('type', 'track');
  url.searchParams.set('limit', '8');

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Spotify search failed for "${query}": ${response.status}`);
  }

  const payload = await response.json();
  return payload.tracks?.items || [];
}

function pickBestSpotifyMatch(tracks, title, artist, minimumScore) {
  const ranked = tracks
    .map((track) => ({
      track,
      score: scoreSpotifyMatch(track, title, artist),
    }))
    .sort((left, right) => right.score - left.score);

  const best = ranked[0];

  if (!best || best.score < minimumScore) {
    return null;
  }

  return {
    track: best.track,
    imageUrl: pickSpotifyImage(best.track.album?.images),
    confidence: best.score,
  };
}

async function searchSpotifyTrack(token, title, artist) {
  const queries = buildSearchQueries(title, artist);

  for (const [index, query] of queries.entries()) {
    const tracks = await requestSpotifySearch(token, query);
    const minimumScore = index === 0 ? 4 : 3;
    const match = pickBestSpotifyMatch(tracks, title, artist, minimumScore);

    if (match?.imageUrl) {
      return match;
    }
  }

  return null;
}

async function fetchContentfulScores(spaceId, deliveryToken) {
  const query = `
    query GetScores($limit: Int!, $skip: Int!) {
      scoreCollection(limit: $limit, skip: $skip) {
        total
        items {
          sys { id }
          title
          artist
          imageUrl
        }
      }
    }
  `;

  const items = [];
  const limit = 100;
  let skip = 0;
  let total = Infinity;

  while (skip < total) {
    const response = await fetch(
      `https://graphql.contentful.com/content/v1/spaces/${spaceId}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${deliveryToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query,
          variables: { limit, skip },
        }),
      },
    );

    if (!response.ok) {
      throw new Error(`Contentful delivery query failed: ${response.status}`);
    }

    const payload = await response.json();

    if (payload.errors?.length) {
      throw new Error(payload.errors.map((error) => error.message).join('\n'));
    }

    const collection = payload.data?.scoreCollection;
    total = collection?.total || 0;
    items.push(...(collection?.items || []));
    skip += limit;
  }

  return items;
}

async function contentfulManagementRequest(spaceId, environment, token, route, options = {}) {
  const response = await fetch(
    `https://api.contentful.com/spaces/${spaceId}/environments/${environment}${route}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/vnd.contentful.management.v1+json',
        ...(options.headers || {}),
      },
    },
  );

  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const message = payload?.message || text || response.statusText;
    throw new Error(`Contentful CMA ${route} failed: ${response.status} ${message}`);
  }

  return payload;
}

function detectLocale(fields = {}) {
  const firstField = Object.values(fields).find((value) => value && typeof value === 'object');
  const [locale] = Object.keys(firstField || {});

  if (!locale) {
    throw new Error('Kon locale niet bepalen op Contentful entry');
  }

  return locale;
}

async function updateScoreEntry({
  spaceId,
  environment,
  managementToken,
  entryId,
  imageUrl,
  locale,
  publish,
}) {
  const entry = await contentfulManagementRequest(
    spaceId,
    environment,
    managementToken,
    `/entries/${entryId}`,
  );

  const entryLocale = locale || detectLocale(entry.fields);
  const nextFields = {
    ...entry.fields,
    imageUrl: {
      ...(entry.fields.imageUrl || {}),
      [entryLocale]: imageUrl,
    },
    albumart: {
      ...(entry.fields.albumart || {}),
      [entryLocale]: null,
    },
  };

  const updated = await contentfulManagementRequest(
    spaceId,
    environment,
    managementToken,
    `/entries/${entryId}`,
    {
      method: 'PUT',
      headers: {
        'X-Contentful-Version': String(entry.sys.version),
      },
      body: JSON.stringify({ fields: nextFields }),
    },
  );

  if (!publish) {
    return updated;
  }

  return contentfulManagementRequest(
    spaceId,
    environment,
    managementToken,
    `/entries/${entryId}/published`,
    {
      method: 'PUT',
      headers: {
        'X-Contentful-Version': String(updated.sys.version),
      },
    },
  );
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function main() {
  const env = {
    ...loadEnv(envPath),
    ...process.env,
  };

  requireEnv(env, [
    'VUE_APP_CONTENTFUL_SPACE_ID',
    'VUE_APP_CONTENTFUL_ACCESS_TOKEN',
    'CONTENTFUL_MANAGEMENT_TOKEN',
    'SPOTIFY_CLIENT_ID',
    'SPOTIFY_CLIENT_SECRET',
  ]);

  const spaceId = env.VUE_APP_CONTENTFUL_SPACE_ID;
  const deliveryToken = env.VUE_APP_CONTENTFUL_ACCESS_TOKEN;
  const managementToken = env.CONTENTFUL_MANAGEMENT_TOKEN;
  const environment = env.CONTENTFUL_ENVIRONMENT || 'master';
  const spotifyToken = await getSpotifyToken(
    env.SPOTIFY_CLIENT_ID,
    env.SPOTIFY_CLIENT_SECRET,
  );

  const scores = await fetchContentfulScores(spaceId, deliveryToken);
  const candidates = onlyMissing
    ? scores.filter((score) => !score.imageUrl?.trim())
    : scores;

  console.log(`Gevonden scores: ${scores.length}`);
  console.log(`Te verwerken: ${candidates.length}`);
  console.log(shouldApply ? 'Modus: APPLY' : 'Modus: DRY RUN');

  const report = {
    generatedAt: new Date().toISOString(),
    mode: shouldApply ? 'apply' : 'dry-run',
    total: candidates.length,
    updated: [],
    skipped: [],
    failed: [],
  };

  for (const [index, score] of candidates.entries()) {
    const label = `${score.title} — ${score.artist}`;

    try {
      const match = await searchSpotifyTrack(
        spotifyToken,
        score.title,
        score.artist,
      );

      if (!match?.imageUrl) {
        report.failed.push({
          id: score.sys.id,
          title: score.title,
          artist: score.artist,
          reason: 'Geen betrouwbare Spotify-match',
        });
        console.log(`✗ ${label}`);
        await sleep(150);
        continue;
      }

      const result = {
        id: score.sys.id,
        title: score.title,
        artist: score.artist,
        imageUrl: match.imageUrl,
        spotifyTrack: match.track.name,
        spotifyArtist: match.track.artists?.[0]?.name || '',
        confidence: match.confidence,
      };

      if (shouldApply) {
        await updateScoreEntry({
          spaceId,
          environment,
          managementToken,
          entryId: score.sys.id,
          imageUrl: match.imageUrl,
          publish: shouldPublish,
        });
      }

      report.updated.push(result);
      console.log(`✓ ${label}`);
      console.log(`  ${match.imageUrl}`);
    } catch (error) {
      report.failed.push({
        id: score.sys.id,
        title: score.title,
        artist: score.artist,
        reason: error instanceof Error ? error.message : String(error),
      });
      console.log(`✗ ${label}`);
      console.log(`  ${error instanceof Error ? error.message : error}`);
    }

    if (index < candidates.length - 1) {
      await sleep(200);
    }
  }

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  console.log('\nSamenvatting');
  console.log(`  Gelukt: ${report.updated.length}`);
  console.log(`  Mislukt: ${report.failed.length}`);
  console.log(`  Rapport: ${reportPath}`);

  if (report.failed.length) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
