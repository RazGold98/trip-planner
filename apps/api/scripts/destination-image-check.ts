/**
 * Manual check of the destination photo chain against the REAL Wikipedia / Commons.
 * Never run from tests. Nothing is stored. Up to 10 Wikimedia requests per name step,
 * 2 for the coordinates step, up to 10 for the country step.
 *
 *   npm run destination-image:check -w @trip-planner/api -- "<city>" "<country>" \
 *     [--en "<English city>"] [--country-en "<English country>"] [--lat <lat> --lng <lng>]
 *
 * Runs the same chain as GET /destinations/image (name, latin, coordinates, country),
 * stopping at the first step with an acceptable photo, and prints each step: every
 * candidate with its score and reasons, and which step found the photo.
 * Needs DESTINATION_IMAGES_CONTACT (root .env or the shell) for the User-Agent, as
 * Wikimedia's User-Agent policy asks. Prints nothing about the contact value.
 */
import { runImageChain } from '../src/destinations/destination-image-chain';
import type { DestinationImage } from '../src/destinations/destination-image.types';
import {
  isScenicChoice,
  type LookupReport,
  WikimediaImageSource,
} from '../src/destinations/wikimedia-image.source';
import { WikimediaClient } from '../src/destinations/wikimedia.client';

const USAGE =
  'Usage: npm run destination-image:check -w @trip-planner/api -- "<city>" "<country>" [--en "<city>"] [--country-en "<country>"] [--lat <lat> --lng <lng>]';

function printReport(label: string, report: LookupReport): void {
  console.log(`\n[${label}]  (${report.requests} Wikimedia requests)`);
  console.log(`names matched: ${report.names.join(' | ') || '-'}`);
  for (const c of report.candidates) {
    const mark = c === report.chosen ? '>>' : c.rejected ? 'xx' : '  ';
    const score = c.score === undefined ? '   ' : String(c.score).padStart(3);
    console.log(`${mark} ${score}  ${c.file}  [${c.sources.join(', ')}]`);
    if (c.rejected) console.log(`         rejected: ${c.rejected}`);
    for (const reason of c.reasons) console.log(`         ${reason}`);
  }
}

/** The real source, printing what each step looked at. */
class ReportingSource extends WikimediaImageSource {
  override async find(city: string, country: string | undefined): Promise<DestinationImage | null> {
    const report = await this.explain(city, country);
    printReport(`name: ${city}${country ? `, ${country}` : ''}`, report);
    return report.image;
  }

  override async findByCoordinates(lat: number, lng: number): Promise<DestinationImage | null> {
    const { image, articles, requests } = await this.explainCoordinates(lat, lng);
    console.log(`\n[coordinates: ${lat},${lng}]  (${requests} Wikimedia requests)`);
    console.log(`city articles nearby: ${articles.join(' | ') || '-'}`);
    if (image) console.log(`>> ${image.title}`);
    return image;
  }

  override async findCountry(country: string): Promise<DestinationImage | null> {
    const report = await this.explain(country, undefined);
    printReport(`country: ${country}`, report);
    const scenic = isScenicChoice(report);
    if (report.image && !scenic) console.log('   (not clearly a city view or landscape: not used)');
    return scenic ? report.image : null;
  }
}

function parseArgs(argv: string[]) {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      flags[arg.slice(2)] = argv[i + 1] ?? '';
      i += 1;
    } else positional.push(arg);
  }
  return { positional, flags };
}

async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const [city, country] = positional;
  const lat = flags.lat === undefined ? undefined : Number(flags.lat);
  const lng = flags.lng === undefined ? undefined : Number(flags.lng);
  const badCoordinates =
    (lat === undefined) !== (lng === undefined) ||
    (lat !== undefined && (!Number.isFinite(lat) || Math.abs(lat) > 90)) ||
    (lng !== undefined && (!Number.isFinite(lng) || Math.abs(lng) > 180));
  if (!city?.trim() || badCoordinates) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  const contact = process.env.DESTINATION_IMAGES_CONTACT?.trim();
  if (!contact || !/^(https?:\/\/\S+|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(contact)) {
    console.error(
      'Set DESTINATION_IMAGES_CONTACT (an email or URL) in the root .env first: Wikimedia asks for it. Nothing was sent.',
    );
    process.exitCode = 1;
    return;
  }

  const source = new ReportingSource(new WikimediaClient(contact));
  const result = await runImageChain(source, {
    city: city.trim(),
    country: country?.trim() || undefined,
    cityEn: flags.en?.trim() || undefined,
    countryEn: flags['country-en']?.trim() || undefined,
    lat,
    lng,
  });

  console.log('\nsteps:');
  for (const a of result.attempts) {
    console.log(
      `  ${a.found ? '✔' : a.error ? '!' : '✘'} ${a.step}: ${a.input}${a.error ? ` (${a.error})` : ''}`,
    );
  }
  if (result.image) {
    console.log(`\nfound by step "${result.step}": ${result.image.title}`);
    console.log(`  ${result.image.url}`);
    console.log(`  ${result.image.author} · ${result.image.license} · ${result.image.sourceUrl}`);
  } else {
    console.log('\nno suitable photo at any step (the API would answer 404)');
  }
}

main().catch((err: unknown) => {
  console.error(`lookup failed: ${(err as Error).message}`);
  process.exitCode = 1;
});
