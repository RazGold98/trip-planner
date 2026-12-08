/** A freely licensed photo of a destination, as returned by GET /destinations/image. */
export type DestinationImage = {
  /** Standard-width thumbnail (1280px) on upload.wikimedia.org or thumb.wikimedia.org. */
  url: string;
  width: number;
  height: number;
  /** Plain text (HTML removed). */
  author: string;
  /** Short license name, e.g. "CC BY-SA 4.0" or "Public domain". */
  license: string;
  licenseUrl: string | null;
  /** The file's page on Wikimedia Commons. */
  sourceUrl: string;
  /** File name without the "File:" prefix. */
  title: string;
};

/**
 * Where destination photos come from (Wikimedia, or nothing). The abstract class is
 * the Nest injection token, like PlacesProvider.
 */
export abstract class DestinationImageSource {
  /** The best photo, or null when none is suitable. Throws on upstream failure (not cached). */
  abstract find(city: string, country: string | undefined): Promise<DestinationImage | null>;

  /**
   * The lead photo of the city article nearest to these coordinates (Wikipedia GeoSearch),
   * or null. Sources without a geo lookup return null.
   */
  findByCoordinates(lat: number, lng: number): Promise<DestinationImage | null> {
    void lat;
    void lng;
    return Promise.resolve(null);
  }

  /**
   * A country-level photo, only when it is clearly a city view or a landscape (the last
   * step of the chain), or null.
   */
  findCountry(country: string): Promise<DestinationImage | null> {
    void country;
    return Promise.resolve(null);
  }
}

/** DESTINATION_IMAGES=off: never any photo, no network. */
export class NoDestinationImageSource extends DestinationImageSource {
  async find(): Promise<DestinationImage | null> {
    return null;
  }
}
