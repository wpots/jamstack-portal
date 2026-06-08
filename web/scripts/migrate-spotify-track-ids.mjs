#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, '.env');
const reportPath = path.join(__dirname, 'output', 'spotify-track-id-migration.json');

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

      env[trimmed.slice(0, separatorIndex).trim()] = trimmed.slice(separatorIndex + 1).trim();
      return env;
    }, {});
}

function requireEnv(env, keys) {
  const missing = keys.filter((key) => !env[key]?.trim());

  if (missing.length) {
    throw new Error(`Ontbrekende env vars: ${missing.join(', ')}`);
  }
}

function isSpotifyHostedUrl(url = '') {
  return /(?:scdn\.co|spotifycdn\.com|spotify\.com)/i.test(url);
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

const TITLE_SEARCH_OVERRIDES = {
  'uptown funk': 'Uptown Funk',
  'put your record on': 'Put Your Records On',
};

function buildSearchQueries(title, artist) {
  const override = TITLE_SEARCH_OVERRIDES[normalizeText(title)];
  const normalizedTitle = override || title.trim();

  return [...new Set([
    [`track:"${normalizedTitle.replaceAll('"', '\\"')}"`, artist ? `artist:"${artist.replaceAll('"', '\\"')}"` : ''].filter(Boolean).join(' '),
    [normalizedTitle, artist].filter(Boolean).join(' '),
    normalizedTitle,
  ])];
}

function scoreSpotifyMatch(track, title, artist) {
  const trackTitle = normalizeText(track?.name);
  const trackArtist = normalizeText(track?.artists?.[0]?.name);
  const wantedTitle = normalizeText(title);
  const wantedArtist = normalizeText(artist);
  let score = 0;

  if (trackTitle === wantedTitle) score += 4;
  else if (trackTitle.includes(wantedTitle) || wantedTitle.includes(trackTitle)) score += 2;

  if (trackArtist === wantedArtist) score += 4;
  else if (trackArtist.includes(wantedArtist) || wantedArtist.includes(trackArtist)) score += 2;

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
    throw new Error(`Spotify token request failed: ${response.status}`);
  }

  return (await response.json()).access_token;
}

async function searchSpotifyTrackId(token, title, artist) {
  for (const [index, query] of buildSearchQueries(title, artist).entries()) {
    const url = new URL('https://api.spotify.com/v1/search');
    url.searchParams.set('q', query);
    url.searchParams.set('type', 'track');
    url.searchParams.set('limit', '8');

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
      continue;
    }

    const tracks = (await response.json()).tracks?.items || [];
    const minimumScore = index === 0 ? 4 : 3;
    const best = tracks
      .map((track) => ({ track, score: scoreSpotifyMatch(track, title, artist) }))
      .sort((left, right) => right.score - left.score)[0];

    if (best?.track?.id && best.score >= minimumScore) {
      return {
        id: best.track.id,
        title: best.track.name,
        artist: best.track.artists?.[0]?.name || '',
        confidence: best.score,
      };
    }
  }

  return null;
}

async function fetchScores(spaceId, deliveryToken) {
  const query = `
    query GetScores($limit: Int!, $skip: Int!) {
      scoreCollection(limit: $limit, skip: $skip) {
        total
        items {
          sys { id }
          title
          artist
          spotifyTrackId
          imageUrl
        }
      }
    }
  `;

  const items = [];
  let skip = 0;
  let total = Infinity;

  while (skip < total) {
    const response = await fetch(`https://graphql.contentful.com/content/v1/spaces/${spaceId}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${deliveryToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables: { limit: 100, skip } }),
    });

    const payload = await response.json();

    if (payload.errors?.length) {
      throw new Error(payload.errors.map((error) => error.message).join('\n'));
    }

    const collection = payload.data.scoreCollection;
    total = collection.total;
    items.push(...collection.items);
    skip += 100;
  }

  return items;
}

async function cma(spaceId, environment, token, route, options = {}, attempt = 1) {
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
    if (attempt < 3 && (response.status === 401 || response.status === 429)) {
      await sleep(1000 * attempt);
      return cma(spaceId, environment, token, route, options, attempt + 1);
    }

    throw new Error(`${route} ${response.status}: ${payload?.message || text}`);
  }

  return payload;
}

function detectLocale(fields = {}) {
  const firstField = Object.values(fields).find((value) => value && typeof value === 'object');
  return Object.keys(firstField || {})[0] || 'nl-NL';
}

async function updateEntry({ spaceId, environment, token, entryId, spotifyTrackId, clearSpotifyImageUrl, publish }) {
  const entry = await cma(spaceId, environment, token, `/entries/${entryId}`);
  const locale = detectLocale(entry.fields);
  const nextFields = {
    ...entry.fields,
    spotifyTrackId: {
      ...(entry.fields.spotifyTrackId || {}),
      [locale]: spotifyTrackId,
    },
  };

  if (clearSpotifyImageUrl) {
    nextFields.imageUrl = {
      ...(entry.fields.imageUrl || {}),
      [locale]: null,
    };
  }

  if (entry.fields.albumart) {
    nextFields.albumart = {
      ...(entry.fields.albumart || {}),
      [locale]: null,
    };
  }

  const updated = await cma(spaceId, environment, token, `/entries/${entryId}`, {
    method: 'PUT',
    headers: { 'X-Contentful-Version': String(entry.sys.version) },
    body: JSON.stringify({ fields: nextFields }),
  });

  if (!publish) {
    return updated;
  }

  return cma(spaceId, environment, token, `/entries/${entryId}/published`, {
    method: 'PUT',
    headers: { 'X-Contentful-Version': String(updated.sys.version) },
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldMigrateScore(score) {
  if (score.spotifyTrackId?.trim() && onlyMissing) {
    return false;
  }

  const imageUrl = score.imageUrl?.trim() || '';

  if (imageUrl && !isSpotifyHostedUrl(imageUrl)) {
    return false;
  }

  return !score.spotifyTrackId?.trim() || isSpotifyHostedUrl(imageUrl);
}

async function main() {
  const env = {
    ...process.env,
    ...loadEnv(envPath),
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
  const spotifyToken = await getSpotifyToken(env.SPOTIFY_CLIENT_ID, env.SPOTIFY_CLIENT_SECRET);
  const scores = await fetchScores(spaceId, deliveryToken);
  const candidates = scores.filter(shouldMigrateScore);

  console.log(`Scores: ${scores.length}`);
  console.log(`Te migreren: ${candidates.length}`);
  console.log(shouldApply ? 'Modus: APPLY' : 'Modus: DRY RUN');

  const report = {
    generatedAt: new Date().toISOString(),
    mode: shouldApply ? 'apply' : 'dry-run',
    updated: [],
    skipped: [],
    failed: [],
  };

  for (const [index, score] of candidates.entries()) {
    const label = `${score.title} — ${score.artist}`;

    try {
      const match = await searchSpotifyTrackId(spotifyToken, score.title, score.artist);

      if (!match?.id) {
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
        spotifyTrackId: match.id,
        spotifyTrack: match.title,
        spotifyArtist: match.artist,
        confidence: match.confidence,
        clearedImageUrl: isSpotifyHostedUrl(score.imageUrl),
      };

      if (shouldApply) {
        await updateEntry({
          spaceId,
          environment,
          managementToken,
          entryId: score.sys.id,
          spotifyTrackId: match.id,
          clearSpotifyImageUrl: isSpotifyHostedUrl(score.imageUrl),
          publish: shouldPublish,
        });
      }

      report.updated.push(result);
      console.log(`✓ ${label}`);
      console.log(`  ${match.id}`);
    } catch (error) {
      report.failed.push({
        id: score.sys.id,
        title: score.title,
        artist: score.artist,
        reason: error instanceof Error ? error.message : String(error),
      });
      console.log(`✗ ${label}`);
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
