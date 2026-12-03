/**
 * Manual check of the destination photo choice against the REAL Wikipedia / Commons.
 * Makes up to 10 Wikimedia requests. Never run from tests. Nothing is stored.
 *
 *   npm run destination-image:check -w @trip-planner/api -- "Prague" "Czechia"
 *
 * Needs DESTINATION_IMAGES_CONTACT (root .env or the shell) for the User-Agent, as
 * Wikimedia's User-Agent policy asks. Prints every candidate with its score and reasons,
 * and the chosen file. Prints nothing about the contact value.
 */
import { WikimediaImageSource } from '../src/destinations/wikimedia-image.source';
import { WikimediaClient } from '../src/destinations/wikimedia.client';

async function main(): Promise<void> {
  const [city, country] = process.argv.slice(2);
  if (!city?.trim()) {
    console.error(
      'Usage: npm run destination-image:check -w @trip-planner/api -- "<city>" "<country>"',
    );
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

  const source = new WikimediaImageSource(new WikimediaClient(contact));
  const report = await source.explain(city.trim(), country?.trim() || undefined);

  console.log(`\n${city}${country ? `, ${country}` : ''}  (${report.requests} Wikimedia requests)`);
  console.log(`names matched: ${report.names.join(' | ') || '-'}\n`);
  for (const c of report.candidates) {
    const mark = c === report.chosen ? '>>' : c.rejected ? 'xx' : '  ';
    const score = c.score === undefined ? '   ' : String(c.score).padStart(3);
    console.log(`${mark} ${score}  ${c.file}  [${c.sources.join(', ')}]`);
    if (c.rejected) console.log(`         rejected: ${c.rejected}`);
    for (const reason of c.reasons) console.log(`         ${reason}`);
  }
  if (report.image) {
    console.log(`\nchosen: ${report.image.title}`);
    console.log(`  ${report.image.url}`);
    console.log(`  ${report.image.author} · ${report.image.license} · ${report.image.sourceUrl}`);
  } else {
    console.log('\nno suitable photo (the API would answer 404)');
  }
}

main().catch((err: unknown) => {
  console.error(`lookup failed: ${(err as Error).message}`);
  process.exitCode = 1;
});
