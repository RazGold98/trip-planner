/**
 * One-off check of the timeline's Wikimedia place photos on well-known places (real
 * Wikidata / Commons calls; no Google, no database). For each place: the matched Wikidata
 * item, its distance, the photo, license, author, lookup time, and whether the 250px
 * thumbnail loads from Commons.
 *
 *   npm run place-photo:check -w @trip-planner/api
 *
 * Needs DESTINATION_IMAGES_CONTACT (root .env or the shell) for the User-Agent.
 * Names and coordinates are typed in here, as Google gives them; nothing is stored.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WikimediaClient } from '../src/destinations/wikimedia.client';
import { isWikimediaPhotoCategory } from '../src/place-photos/place-photo-categories';
import { nameMatchScore } from '../src/place-photos/place-name-match';
import { WikimediaPlacePhotoLookup } from '../src/place-photos/wikimedia-place-photo.lookup';

type Sample = { name: string; lat: number; lng: number; category: string; mustNotMatch?: boolean };

const SAMPLES: Sample[] = [
  { name: 'Rockefeller Center', lat: 40.758678, lng: -73.978798, category: 'architecture' },
  { name: 'Empire State Building', lat: 40.748441, lng: -73.985664, category: 'architecture' },
  { name: 'The Metropolitan Museum of Art', lat: 40.779437, lng: -73.963244, category: 'museums' },
  { name: 'Central Park', lat: 40.782865, lng: -73.965355, category: 'nature' },
  { name: 'Brooklyn Bridge', lat: 40.706086, lng: -73.996864, category: 'architecture' },
  { name: 'Times Square', lat: 40.758, lng: -73.985542, category: 'scenic_views' },
  { name: 'The High Line', lat: 40.74799, lng: -74.004765, category: 'nature' },
  { name: 'Grand Central Terminal', lat: 40.752726, lng: -73.977229, category: 'architecture' },
  { name: 'Colosseum', lat: 41.890251, lng: 12.492373, category: 'history_sites' },
  { name: 'Pantheon', lat: 41.898614, lng: 12.476869, category: 'history_sites' },
  { name: 'Trevi Fountain', lat: 41.900932, lng: 12.483313, category: 'history_sites' },
  { name: 'Roman Forum', lat: 41.892462, lng: 12.485325, category: 'history_sites' },
  { name: "St. Peter's Basilica", lat: 41.902167, lng: 12.453937, category: 'architecture' },
  { name: 'Piazza Navona', lat: 41.89921, lng: 12.473074, category: 'history_sites' },
  { name: 'Villa Borghese', lat: 41.914211, lng: 12.492303, category: 'nature' },
  { name: "Campo de' Fiori", lat: 41.895546, lng: 12.472203, category: 'local_markets' },
  // Must not match (the app skips restaurants anyway; checked here without the gate).
  {
    name: "Carmine's Italian Restaurant - Times Square",
    lat: 40.757498,
    lng: -73.986654,
    category: 'restaurants',
    mustNotMatch: true,
  },
  {
    name: 'Hotel Abruzzi',
    lat: 41.898957,
    lng: 12.476918,
    category: 'architecture',
    mustNotMatch: true,
  },
];

/** Set PLACE_PHOTO_CHECK_DIR to save each thumbnail there (to look at the photos). */
async function thumbnailLoads(url: string, userAgent: string, place: string): Promise<string> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': userAgent } });
    const type = res.headers.get('content-type') ?? '';
    const body = Buffer.from(await res.arrayBuffer());
    const bytes = body.byteLength;
    const dir = process.env.PLACE_PHOTO_CHECK_DIR;
    if (dir && res.ok) {
      const file = `${place.replace(/[^a-z0-9]+/gi, '-')}.jpg`;
      writeFileSync(join(dir, file), body);
    }
    return res.ok && type.startsWith('image/') ? `yes (${type}, ${bytes} B)` : `no (${res.status})`;
  } catch (err) {
    return `no (${(err as Error).name})`;
  }
}

async function main() {
  const contact = process.env.DESTINATION_IMAGES_CONTACT?.trim();
  if (!contact) {
    console.error('Set DESTINATION_IMAGES_CONTACT first: Wikimedia asks for it. Nothing was sent.');
    process.exit(1);
  }
  const client = new WikimediaClient(contact);
  client.timeoutMs = 3_000;
  // Time per request, to see which step is slow.
  const steps: string[] = [];
  const getJson = client.getJson.bind(client);
  client.getJson = (async (host, path, query) => {
    const start = Date.now();
    try {
      return await getJson(host, path, query);
    } finally {
      steps.push(`${query?.action ?? host} ${Date.now() - start}ms`);
    }
  }) as typeof client.getJson;
  const lookup = new WikimediaPlacePhotoLookup(client);
  const userAgent = `TripPlanner/1.0 (${contact}) Node.js/${process.versions.node}`;

  // PLACE_PHOTO_CHECK_ONLY="Pantheon,Trevi Fountain": only these places.
  const only = process.env.PLACE_PHOTO_CHECK_ONLY?.split(',').map((name) => name.trim());
  for (const sample of SAMPLES.filter((s) => !only || only.includes(s.name))) {
    const started = Date.now();
    steps.length = 0;
    try {
      const report = await lookup.findWithReport(sample);
      const ms = Date.now() - started;
      const { photo, item } = report;
      const label = item
        ? [...item.labels].sort(
            (a, b) => nameMatchScore(sample.name, b) - nameMatchScore(sample.name, a),
          )[0]
        : '';
      console.log(
        JSON.stringify({
          place: sample.name,
          gate: isWikimediaPhotoCategory(sample.category),
          mustNotMatch: Boolean(sample.mustNotMatch),
          qid: item?.id,
          label,
          distanceM: item ? Math.round(item.distanceM) : undefined,
          file: photo?.fileTitle,
          p18: item?.file,
          license: photo?.license,
          author: photo?.author,
          ms,
          steps: [...steps],
          thumb: photo ? await thumbnailLoads(photo.thumbUrl, userAgent, sample.name) : undefined,
          thumbSize: photo ? `${photo.width}x${photo.height}` : undefined,
          // The nearby items, to spot a better item that was missed.
          nearby: report.nearby
            .slice(0, 8)
            .map(
              (near) =>
                `${near.id} ${Math.round(near.distanceM)}m ${near.labels.slice(0, 3).join(' / ')}`,
            ),
        }),
      );
    } catch (err) {
      console.log(
        JSON.stringify({
          place: sample.name,
          error: (err as Error).message,
          steps: [...steps],
          ms: Date.now() - started,
        }),
      );
    }
    // Wikimedia etiquette: one lookup at a time, with a short pause.
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

void main();
