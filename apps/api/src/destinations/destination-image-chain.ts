import type { DestinationImage, DestinationImageSource } from './destination-image.types';

/** What the image lookup knows about the destination. Only `city` is required. */
export type DestinationImageQuery = {
  /** As shown on the trip (usually Hebrew). */
  city: string;
  country?: string;
  /** The English / Latin city name (canonical, or derived from the hotel's address). */
  cityEn?: string;
  countryEn?: string;
  /** The city's coordinates (canonical), or the hotel's for an old trip. */
  lat?: number;
  lng?: number;
};

/**
 * The chain's steps, in order:
 * - name: the city as given (Hebrew) with its country,
 * - latin: the English / Latin name, when it differs,
 * - coordinates: the nearest city article on Wikipedia (GeoSearch),
 * - country: a country-level city view or landscape, last.
 */
export const IMAGE_CHAIN_STEPS = ['name', 'latin', 'coordinates', 'country'] as const;
export type ImageChainStep = (typeof IMAGE_CHAIN_STEPS)[number];

export type ImageChainAttempt = {
  step: ImageChainStep;
  /** What the step looked for (for the check script). */
  input: string;
  found: boolean;
  /** The upstream error message, when the step failed. */
  error?: string;
};

export type ImageChainResult = {
  image: DestinationImage | null;
  step?: ImageChainStep;
  attempts: ImageChainAttempt[];
};

/** Lower case, single spaces, no punctuation: "Rio de Janeiro" equals "rio de  janeiro". */
function sameName(a: string, b: string): boolean {
  const clean = (text: string) =>
    text
      .normalize('NFC')
      .toLowerCase()
      .replace(/['"׳״`’.,-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  return clean(a) === clean(b);
}

/**
 * Tries each step in turn and stops at the first acceptable image (the source keeps its
 * format, size, orientation and license checks and the attribution at every step).
 * A step that throws (Wikimedia down) does not stop the chain; but when no step found an
 * image and one of them failed, the first error is thrown, so "no image" is never cached
 * because of an outage.
 */
export async function runImageChain(
  source: DestinationImageSource,
  query: DestinationImageQuery,
): Promise<ImageChainResult> {
  const attempts: ImageChainAttempt[] = [];
  let firstError: unknown;

  const steps: {
    step: ImageChainStep;
    input: string;
    run: () => Promise<DestinationImage | null>;
  }[] = [];
  steps.push({
    step: 'name',
    input: [query.city, query.country].filter(Boolean).join(', '),
    run: () => source.find(query.city, query.country),
  });
  if (query.cityEn && !sameName(query.cityEn, query.city)) {
    const cityEn = query.cityEn;
    steps.push({
      step: 'latin',
      input: [cityEn, query.countryEn].filter(Boolean).join(', '),
      run: () => source.find(cityEn, query.countryEn),
    });
  }
  if (query.lat !== undefined && query.lng !== undefined) {
    const { lat, lng } = query;
    steps.push({
      step: 'coordinates',
      input: `${lat},${lng}`,
      run: () => source.findByCoordinates(lat, lng),
    });
  }
  const countryName = query.countryEn ?? query.country;
  if (countryName) {
    steps.push({ step: 'country', input: countryName, run: () => source.findCountry(countryName) });
  }

  for (const { step, input, run } of steps) {
    try {
      const image = await run();
      attempts.push({ step, input, found: !!image });
      if (image) return { image, step, attempts };
    } catch (err) {
      firstError ??= err;
      attempts.push({ step, input, found: false, error: (err as Error)?.message ?? 'error' });
    }
  }
  if (firstError !== undefined) throw firstError;
  return { image: null, attempts };
}
