/**
 * Hand-picked Commons photos for destinations where the automatic choice is poor.
 * A curated file is tried first, but it still goes through the same checks (raster,
 * landscape, size, free license) and gets the same attribution.
 *
 * How to add one:
 *  1. Find the photo on https://commons.wikimedia.org and open its file page.
 *  2. Check the license (CC BY, CC BY-SA, CC0 or public domain), that it is landscape
 *     and at least 1000px wide, and that it really shows the city.
 *  3. Add the key exactly as destinationKey() builds it: "city|country" in lower case,
 *     as the trips spell them (add both the Hebrew and the English spelling if both are used),
 *     and the file name without the "File:" prefix, e.g.
 *       'prague|czechia': 'Some verified file name.jpg',
 *  4. Run: npm run destination-image:check -w @trip-planner/api -- "Prague" "Czechia"
 *
 * Only add files you have opened and checked: never guess a file name.
 */
export const CURATED_IMAGES: Readonly<Record<string, string>> = {};
