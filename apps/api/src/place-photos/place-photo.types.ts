/** A freely licensed Wikimedia Commons photo of one place (stored in place_photos). */
export type WikimediaPlacePhoto = {
  /** File name without the "File:" prefix. */
  fileTitle: string;
  /** About 250px wide, on upload.wikimedia.org. */
  thumbUrl: string;
  width: number;
  height: number;
  /** Plain text (HTML removed). */
  author: string;
  /** Short license name, e.g. "CC BY-SA 4.0". */
  license: string;
  licenseUrl: string | null;
  /** The file's page on Wikimedia Commons. */
  filePageUrl: string;
};

/** What the lookup gets: Google data, used for this lookup only and never stored. */
export type PlacePhotoQuery = { name: string; lat: number; lng: number };

/** Finds a Wikimedia photo of a place. The abstract class is the Nest injection token. */
export abstract class PlacePhotoLookup {
  /** The photo, or null when there is no confident match. Throws on upstream failure. */
  abstract find(query: PlacePhotoQuery): Promise<WikimediaPlacePhoto | null>;
}
