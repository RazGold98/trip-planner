import { BadGatewayException } from '@nestjs/common';
import { runImageChain } from '../src/destinations/destination-image-chain';
import {
  type DestinationImage,
  DestinationImageSource,
} from '../src/destinations/destination-image.types';
import { destinationImageKey } from '../src/destinations/destination-images.service';

const photo = (title: string): DestinationImage => ({
  url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${title}`,
  width: 1280,
  height: 853,
  author: 'Jane Doe',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  sourceUrl: `https://commons.wikimedia.org/wiki/File:${title}`,
  title,
});

/** Answers per step from fixed maps; an Error value is thrown. */
class StepSource extends DestinationImageSource {
  readonly log: string[] = [];
  constructor(
    private readonly byName: Record<string, DestinationImage | Error> = {},
    private readonly byCoordinates: DestinationImage | Error | null = null,
    private readonly byCountry: Record<string, DestinationImage | Error> = {},
  ) {
    super();
  }
  private answer(value: DestinationImage | Error | null | undefined) {
    if (value instanceof Error) throw value;
    return value ?? null;
  }
  async find(city: string, country: string | undefined) {
    this.log.push(`name:${city}|${country ?? ''}`);
    return this.answer(this.byName[city]);
  }
  async findByCoordinates(lat: number, lng: number) {
    this.log.push(`coordinates:${lat},${lng}`);
    return this.answer(this.byCoordinates);
  }
  async findCountry(country: string) {
    this.log.push(`country:${country}`);
    return this.answer(this.byCountry[country]);
  }
}

const RIO = {
  city: 'ריו דה זנרו',
  country: 'ברזיל',
  cityEn: 'Rio de Janeiro',
  countryEn: 'Brazil',
  lat: -22.9068,
  lng: -43.1729,
};

describe('runImageChain', () => {
  it('stops at the Hebrew name when it finds a photo', async () => {
    const source = new StepSource({ 'ריו דה זנרו': photo('he.jpg') });
    const result = await runImageChain(source, RIO);
    expect(result.step).toBe('name');
    expect(result.image?.title).toBe('he.jpg');
    expect(source.log).toEqual(['name:ריו דה זנרו|ברזיל']);
  });

  it('Hebrew fails, then the Latin name succeeds (with the English country)', async () => {
    const source = new StepSource({ 'Rio de Janeiro': photo('latin.jpg') });
    const result = await runImageChain(source, RIO);
    expect(result.step).toBe('latin');
    expect(result.image).toMatchObject({ title: 'latin.jpg', author: 'Jane Doe' });
    expect(source.log).toEqual(['name:ריו דה זנרו|ברזיל', 'name:Rio de Janeiro|Brazil']);
    expect(result.attempts.map((a) => [a.step, a.found])).toEqual([
      ['name', false],
      ['latin', true],
    ]);
  });

  it('both names fail, then the coordinates succeed', async () => {
    const source = new StepSource({}, photo('geo.jpg'));
    const result = await runImageChain(source, RIO);
    expect(result.step).toBe('coordinates');
    expect(result.image?.license).toBe('CC BY-SA 4.0');
    expect(source.log[2]).toBe('coordinates:-22.9068,-43.1729');
  });

  it('tries the country last (English name preferred)', async () => {
    const source = new StepSource({}, null, { Brazil: photo('country.jpg') });
    const result = await runImageChain(source, RIO);
    expect(result.step).toBe('country');
    expect(source.log).toEqual([
      'name:ריו דה זנרו|ברזיל',
      'name:Rio de Janeiro|Brazil',
      'coordinates:-22.9068,-43.1729',
      'country:Brazil',
    ]);
  });

  it('returns no image when every step fails', async () => {
    const result = await runImageChain(new StepSource(), RIO);
    expect(result.image).toBeNull();
    expect(result.attempts).toHaveLength(4);
  });

  it('skips steps it has no data for, and the Latin step when it equals the name', async () => {
    const source = new StepSource();
    await runImageChain(source, { city: 'Rome', cityEn: 'rome' });
    expect(source.log).toEqual(['name:Rome|']);
  });

  it('goes on after an upstream error, and uses a later photo', async () => {
    const source = new StepSource(
      { 'ריו דה זנרו': new BadGatewayException('down') },
      photo('geo.jpg'),
    );
    const result = await runImageChain(source, RIO);
    expect(result.step).toBe('coordinates');
    expect(result.attempts[0]).toMatchObject({ step: 'name', found: false, error: 'down' });
  });

  it('throws the first error when no step found a photo (never "no image" for an outage)', async () => {
    const source = new StepSource({ 'ריו דה זנרו': new BadGatewayException('down') });
    await expect(runImageChain(source, RIO)).rejects.toBeInstanceOf(BadGatewayException);
  });
});

describe('destinationImageKey', () => {
  it('keeps the old key without extras, and adds the extras otherwise', () => {
    expect(destinationImageKey({ city: 'Berlin', country: 'Germany' })).toBe('berlin|germany');
    expect(destinationImageKey(RIO)).toBe(
      'ריו דה זנרו|ברזיל|en:rio de janeiro|brazil|@-22.91,-43.17',
    );
  });
});
