import type { ConfigService } from '@nestjs/config';
import { GoogleApiClient } from './google-api.client';
import {
  AUTOCOMPLETE_FIELD_MASK,
  AUTOCOMPLETE_URL,
  PLACE_DETAILS_URL,
} from './hotel-autocomplete.service';
import { DailyCap } from './place-details.service';
import { readPlacesConfig } from './places.config';

/**
 * Cities only (Places API (New) type collection). One value: Google does not allow
 * a type collection together with other types.
 */
export const DESTINATION_PRIMARY_TYPES = ['(cities)'];
export const MAX_DESTINATION_SUGGESTIONS = 5;
/**
 * Essentials-tier fields only (addressComponents has the city and country names in the
 * request's language). displayName would bill the session at the Pro tier.
 */
export const DESTINATION_DETAILS_FIELD_MASK = 'id,location,addressComponents';

/** One suggestion: Google's main text (the city) and secondary text (region, country). */
export type DestinationSuggestion = { placeId: string; mainText: string; secondaryText: string };

/** What one Place Details answer gives, in one language. */
export type DestinationDetails = {
  placeId: string;
  city?: string;
  country?: string;
  /** ISO 3166-1 alpha-2, e.g. "BR". */
  countryCode?: string;
  lat: number;
  lng: number;
};

export type DestinationLanguage = 'he' | 'en';

/** Where destination suggestions come from (Google, or a fixed fake list). The injection token. */
export abstract class DestinationSearchSource {
  /** Up to 5 cities for the typed text (part of the session `sessionToken`). */
  abstract autocomplete(input: string, sessionToken: string): Promise<DestinationSuggestion[]>;
  /**
   * The place's city and country in `language`, and its coordinates; null when Google has no
   * usable location. With a session token it ends the autocomplete session.
   */
  abstract details(
    placeId: string,
    language: DestinationLanguage,
    sessionToken?: string,
  ): Promise<DestinationDetails | null>;
}

type AutocompleteResponse = {
  suggestions?: {
    placePrediction?: {
      placeId?: string;
      structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
    };
  }[];
};

type AddressComponent = { longText?: string; shortText?: string; types?: string[] };
type DetailsResponse = {
  id?: string;
  location?: { latitude?: number; longitude?: number };
  addressComponents?: AddressComponent[];
};

/** The city part of an address, most specific first. */
const CITY_TYPES = [
  'locality',
  'postal_town',
  'administrative_area_level_3',
  'administrative_area_level_2',
  'administrative_area_level_1',
];

/** City, country and code from Google's addressComponents. */
export function readAddressComponents(components: readonly AddressComponent[] | undefined): {
  city?: string;
  country?: string;
  countryCode?: string;
} {
  const list = components ?? [];
  const of = (type: string) => list.find((c) => c.types?.includes(type));
  const cityComponent = CITY_TYPES.map(of).find((c) => c?.longText?.trim());
  const country = of('country');
  const code = country?.shortText?.trim().toUpperCase();
  return {
    city: cityComponent?.longText?.trim() || undefined,
    country: country?.longText?.trim() || undefined,
    countryCode: code && /^[A-Z]{2}$/.test(code) ? code : undefined,
  };
}

/**
 * Google Places Autocomplete (New) and Place Details (New) for cities. Every request counts
 * against GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY (here) and the shared daily cap
 * (GoogleApiClient).
 */
export class GoogleDestinationSearchSource extends DestinationSearchSource {
  readonly cap: DailyCap;

  constructor(
    private readonly google: GoogleApiClient,
    config: ConfigService,
  ) {
    super();
    this.cap = new DailyCap(
      readPlacesConfig(config).googleAutocompleteMaxRequestsPerDay,
      'GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY',
    );
  }

  async autocomplete(input: string, sessionToken: string): Promise<DestinationSuggestion[]> {
    this.cap.consume();
    const data = await this.google.request<AutocompleteResponse>({
      label: 'places:autocomplete(destination)',
      url: AUTOCOMPLETE_URL,
      method: 'POST',
      keyIn: 'header',
      fieldMask: AUTOCOMPLETE_FIELD_MASK,
      body: {
        input,
        sessionToken,
        includedPrimaryTypes: DESTINATION_PRIMARY_TYPES,
        languageCode: 'he',
      },
    });
    const out: DestinationSuggestion[] = [];
    for (const suggestion of data.suggestions ?? []) {
      const prediction = suggestion.placePrediction;
      const placeId = prediction?.placeId;
      const mainText = prediction?.structuredFormat?.mainText?.text;
      if (!placeId || !mainText) continue;
      out.push({
        placeId,
        mainText,
        secondaryText: prediction.structuredFormat?.secondaryText?.text ?? '',
      });
    }
    return out.slice(0, MAX_DESTINATION_SUGGESTIONS);
  }

  async details(
    placeId: string,
    language: DestinationLanguage,
    sessionToken?: string,
  ): Promise<DestinationDetails | null> {
    this.cap.consume();
    const data = await this.google.request<DetailsResponse>({
      label: 'places:details(destination)',
      url: `${PLACE_DETAILS_URL}/${encodeURIComponent(placeId)}`,
      method: 'GET',
      keyIn: 'header',
      fieldMask: DESTINATION_DETAILS_FIELD_MASK,
      query: { languageCode: language, ...(sessionToken ? { sessionToken } : {}) },
    });
    const lat = data.location?.latitude;
    const lng = data.location?.longitude;
    if (typeof lat !== 'number' || typeof lng !== 'number') return null;
    return {
      placeId: data.id ?? placeId,
      ...readAddressComponents(data.addressComponents),
      lat,
      lng,
    };
  }
}

type FakeCity = {
  placeId: string;
  he: string;
  en: string;
  countryHe: string;
  countryEn: string;
  code: string;
  region: string;
  lat: number;
  lng: number;
};

/** Sample cities for development and tests (real names, fixed data, no network). */
export const FAKE_DESTINATIONS: readonly FakeCity[] = [
  {
    placeId: 'fake_city_rio',
    he: "ריו דה ז'נרו",
    en: 'Rio de Janeiro',
    countryHe: 'ברזיל',
    countryEn: 'Brazil',
    code: 'BR',
    region: "מדינת ריו דה ז'נרו, ברזיל",
    lat: -22.9068,
    lng: -43.1729,
  },
  {
    placeId: 'fake_city_budapest',
    he: 'בודפשט',
    en: 'Budapest',
    countryHe: 'הונגריה',
    countryEn: 'Hungary',
    code: 'HU',
    region: 'הונגריה',
    lat: 47.4979,
    lng: 19.0402,
  },
  {
    placeId: 'fake_city_rome',
    he: 'רומא',
    en: 'Rome',
    countryHe: 'איטליה',
    countryEn: 'Italy',
    code: 'IT',
    region: 'לאציו, איטליה',
    lat: 41.9028,
    lng: 12.4964,
  },
  {
    placeId: 'fake_city_paris',
    he: 'פריז',
    en: 'Paris',
    countryHe: 'צרפת',
    countryEn: 'France',
    code: 'FR',
    region: 'צרפת',
    lat: 48.8566,
    lng: 2.3522,
  },
];

/** Lower case, no apostrophes / geresh, single spaces: "ריו דה זנרו" finds "ריו דה ז'נרו". */
export function looseText(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/['"׳״`’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The fake list (forgiving apostrophes, Hebrew or English). Records every call. */
export class FakeDestinationSearchSource extends DestinationSearchSource {
  readonly autocompleteCalls: { input: string; sessionToken: string }[] = [];
  readonly detailsCalls: {
    placeId: string;
    language: DestinationLanguage;
    sessionToken?: string;
  }[] = [];

  async autocomplete(input: string, sessionToken: string): Promise<DestinationSuggestion[]> {
    this.autocompleteCalls.push({ input, sessionToken });
    const q = looseText(input);
    return FAKE_DESTINATIONS.filter(
      (city) => looseText(city.he).startsWith(q) || looseText(city.en).startsWith(q),
    ).map((city) => ({ placeId: city.placeId, mainText: city.he, secondaryText: city.region }));
  }

  async details(
    placeId: string,
    language: DestinationLanguage,
    sessionToken?: string,
  ): Promise<DestinationDetails | null> {
    this.detailsCalls.push({ placeId, language, sessionToken });
    const city = FAKE_DESTINATIONS.find((c) => c.placeId === placeId);
    if (!city) return null;
    return {
      placeId,
      city: language === 'he' ? city.he : city.en,
      country: language === 'he' ? city.countryHe : city.countryEn,
      countryCode: city.code,
      lat: city.lat,
      lng: city.lng,
    };
  }
}
