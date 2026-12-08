import { BadGatewayException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import request from 'supertest';
import type { DestinationImage } from '../src/destinations/destination-image.types';
import { DESTINATION_IMAGE_CACHE_VERSION } from '../src/destinations/destination-images.service';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

const BERLIN: DestinationImage = {
  url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Berlin.jpg/1280px-Berlin.jpg',
  width: 1280,
  height: 853,
  author: 'Jane Doe',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Berlin.jpg',
  title: 'Berlin.jpg',
};

/** GET /destinations/image with a fake image source (never the network). */
describe('Destination images (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let auth: string;
  let userCount = 0;
  const http = () => request(t.app.getHttpServer());
  const get = (query: Record<string, string>, authHeader = auth) =>
    http().get('/destinations/image').query(query).set('Authorization', authHeader);

  const newUserAuth = async () => {
    userCount += 1;
    const user = await t.app.get(UsersService).create(`u${userCount}@example.com`, 'not-a-hash');
    const token = await t.app
      .get(JwtService)
      .signAsync({ sub: user.id as string, email: user.email });
    return `Bearer ${token}`;
  };

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
  });

  beforeEach(async () => {
    t.destinations.reset();
    await connection.collection('destination_images').deleteMany({});
    // A fresh user per test: the 30-per-minute limit is per user.
    auth = await newUserAuth();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('needs a token (401)', async () => {
    await http().get('/destinations/image').query({ city: 'Berlin' }).expect(401);
    expect(t.destinations.calls).toHaveLength(0);
  });

  it.each([
    ['no city', {}],
    ['an empty city', { city: '   ' }],
    ['a city over 100 characters', { city: 'x'.repeat(101) }],
    ['a country over 100 characters', { city: 'Berlin', country: 'y'.repeat(101) }],
    ['an unknown parameter', { city: 'Berlin', size: 'large' }],
    ['a control character in the city', { city: 'Ber\u0000lin' }],
    ['a control character in cityEn', { city: 'ברלין', cityEn: 'Ber\nlin' }],
    ['an empty cityEn', { city: 'ברלין', cityEn: ' ' }],
    ['a cityEn over 100 characters', { city: 'ברלין', cityEn: 'x'.repeat(101) }],
    ['a countryEn over 100 characters', { city: 'ברלין', countryEn: 'x'.repeat(101) }],
    ['lat without lng', { city: 'Berlin', lat: '52.5' }],
    ['lng without lat', { city: 'Berlin', lng: '13.4' }],
    ['a latitude out of range', { city: 'Berlin', lat: '91', lng: '13.4' }],
    ['a longitude out of range', { city: 'Berlin', lat: '52.5', lng: '-181' }],
    ['a non-numeric latitude', { city: 'Berlin', lat: 'north', lng: '13.4' }],
    ['an infinite longitude', { city: 'Berlin', lat: '52.5', lng: 'Infinity' }],
    ['a bad tripId', { city: 'Berlin', tripId: 'not-an-id' }],
  ])('rejects %s with 400', async (_label, query) => {
    await get(query).expect(400);
    expect(t.destinations.calls).toHaveLength(0);
  });

  it('returns the image with author and license', async () => {
    t.destinations.images.set('berlin', BERLIN);
    const res = await get({ city: ' Berlin ', country: 'Germany' }).expect(200);
    expect(res.body).toEqual(BERLIN);
    expect(t.destinations.calls).toEqual([{ city: 'Berlin', country: 'Germany' }]);
  });

  it('answers 404 with a message when nothing suitable is found', async () => {
    const res = await get({ city: 'Nowhere' }).expect(404);
    expect(res.body.message).toBe('No image found for this destination');
  });

  it('serves a cached image without calling the source again (key ignores case and spaces)', async () => {
    t.destinations.images.set('berlin', BERLIN);
    await get({ city: 'Berlin', country: 'Germany' }).expect(200);
    await get({ city: 'berlin', country: ' GERMANY ' }).expect(200);
    expect(t.destinations.calls).toHaveLength(1);

    const stored = await connection
      .collection('destination_images')
      .findOne({ key: 'berlin|germany' });
    expect(stored?.image).toEqual(BERLIN);
    expect(stored?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);
  });

  it('caches "no image" for a shorter time and does not look again meanwhile', async () => {
    await get({ city: 'Nowhere' }).expect(404);
    await get({ city: 'Nowhere' }).expect(404);
    expect(t.destinations.calls).toHaveLength(1);

    const stored = await connection.collection('destination_images').findOne({ key: 'nowhere|' });
    expect(stored?.image).toBeNull();
    const ttl = stored!.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(5 * 3600 * 1000);
    expect(ttl).toBeLessThanOrEqual(6 * 3600 * 1000);
  });

  it('looks again after 6 hours for a "no image" stored with the old 3-day expiry', async () => {
    await connection.collection('destination_images').insertOne({
      key: 'berlin|',
      version: DESTINATION_IMAGE_CACHE_VERSION,
      image: null,
      fetchedAt: new Date(Date.now() - 7 * 3600 * 1000),
      expiresAt: new Date(Date.now() + 2 * 24 * 3600 * 1000),
    });
    t.destinations.images.set('berlin', BERLIN);
    await get({ city: 'Berlin' }).expect(200);
    expect(t.destinations.calls).toHaveLength(1);
  });

  it('looks again once a cached entry has expired', async () => {
    t.destinations.images.set('berlin', BERLIN);
    await get({ city: 'Berlin' }).expect(200);
    await connection
      .collection('destination_images')
      .updateOne({ key: 'berlin|' }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await get({ city: 'Berlin' }).expect(200);
    expect(t.destinations.calls).toHaveLength(2);
  });

  it('shares one lookup between concurrent requests for the same destination', async () => {
    t.destinations.images.set('rome', { ...BERLIN, title: 'Rome.jpg' });
    const results = await Promise.all([
      get({ city: 'Rome' }),
      get({ city: 'Rome' }),
      get({ city: 'Rome' }),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(t.destinations.calls).toHaveLength(1);
  });

  it('does not cache an upstream error, so the next request tries again', async () => {
    t.destinations.error = new BadGatewayException('Destination image provider request failed');
    await get({ city: 'Berlin' }).expect(502);
    t.destinations.error = undefined;
    t.destinations.images.set('berlin', BERLIN);
    await get({ city: 'Berlin' }).expect(200);
    expect(t.destinations.calls).toHaveLength(2);
  });

  it('limits each user to 30 requests a minute (429), without touching other users', async () => {
    t.destinations.images.set('berlin', BERLIN);
    for (let i = 0; i < 30; i += 1) {
      await get({ city: 'Berlin' }).expect(200);
    }
    await get({ city: 'Berlin' }).expect(429);
    await get({ city: 'Berlin' }, await newUserAuth()).expect(200);
  });

  it('does not count destination requests against the login limit', async () => {
    for (let i = 0; i < 5; i += 1) await get({ city: 'Nowhere' }).expect(404);
    await http()
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-password-123' })
      .expect(401);
  });

  describe('fallback chain', () => {
    const RIO_QUERY = { city: 'ריו דה זנרו', country: 'ברזיל' };

    it('Hebrew name fails, then the English name sent by the page finds the photo', async () => {
      t.destinations.images.set('rio de janeiro', { ...BERLIN, title: 'Rio.jpg' });
      const res = await get({ ...RIO_QUERY, cityEn: 'Rio de Janeiro', countryEn: 'Brazil' }).expect(
        200,
      );
      expect(res.body).toMatchObject({
        title: 'Rio.jpg',
        author: 'Jane Doe',
        license: 'CC BY-SA 4.0',
      });
      expect(t.destinations.calls).toEqual([
        { city: 'ריו דה זנרו', country: 'ברזיל' },
        { city: 'Rio de Janeiro', country: 'Brazil' },
      ]);
    });

    it('both names fail, then the coordinates find the photo', async () => {
      t.destinations.coordinateImages.set('-22.91,-43.17', { ...BERLIN, title: 'Geo.jpg' });
      const res = await get({ ...RIO_QUERY, lat: '-22.9068', lng: '-43.1729' }).expect(200);
      expect(res.body.title).toBe('Geo.jpg');
      expect(t.destinations.coordinateCalls).toEqual([{ lat: -22.9068, lng: -43.1729 }]);
    });

    it('answers 404 only when every step fails, and caches that answer', async () => {
      await get({ ...RIO_QUERY, cityEn: 'Rio de Janeiro', lat: '-22.9', lng: '-43.1' }).expect(404);
      expect(t.destinations.calls).toHaveLength(2);
      expect(t.destinations.coordinateCalls).toHaveLength(1);
      expect(t.destinations.countryCalls).toEqual(['ברזיל']);
      await get({ ...RIO_QUERY, cityEn: 'Rio de Janeiro', lat: '-22.9', lng: '-43.1' }).expect(404);
      expect(t.destinations.calls).toHaveLength(2);
    });

    it('does not cache "no image" when a step failed upstream', async () => {
      t.destinations.error = new BadGatewayException('Destination image provider request failed');
      await get({ ...RIO_QUERY, lat: '-22.9', lng: '-43.1' }).expect(502);
      expect(await connection.collection('destination_images').countDocuments()).toBe(0);
    });

    it('fills the English name and coordinates from my trip (canonical fields)', async () => {
      const trip = await http()
        .post('/trips')
        .set('Authorization', auth)
        .send({
          destinationCity: 'ריו דה זנרו',
          destinationCountry: 'ברזיל',
          destinationPlaceId: 'fake_city_rio',
          destinationCityHe: "ריו דה ז'נרו",
          destinationCityEn: 'Rio de Janeiro',
          destinationCountryHe: 'ברזיל',
          destinationCountryEn: 'Brazil',
          destinationCountryCode: 'BR',
          destinationLat: -22.9068,
          destinationLng: -43.1729,
          hotelName: 'Hotel',
          lat: -22.97,
          lng: -43.18,
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          purposes: ['food'],
          interests: ['museums'],
        })
        .expect(201);
      t.destinations.coordinateImages.set('-22.91,-43.17', { ...BERLIN, title: 'Geo.jpg' });
      const res = await get({
        city: "ריו דה ז'נרו",
        country: 'ברזיל',
        tripId: trip.body._id,
      }).expect(200);
      expect(res.body.title).toBe('Geo.jpg');
      expect(t.destinations.calls[1]).toEqual({ city: 'Rio de Janeiro', country: 'Brazil' });
    });

    it("uses an old trip's stored hotel coordinates, but never another user's trip", async () => {
      const trip = await http()
        .post('/trips')
        .set('Authorization', auth)
        .send({
          destinationCity: 'ריו דה זנרו',
          destinationCountry: 'ברזיל',
          hotelName: 'Hotel',
          lat: -22.9711,
          lng: -43.1822,
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          purposes: ['food'],
          interests: ['museums'],
        })
        .expect(201);
      t.destinations.coordinateImages.set('-22.97,-43.18', { ...BERLIN, title: 'Hotel area.jpg' });

      await get({ ...RIO_QUERY, tripId: trip.body._id }, await newUserAuth()).expect(404);
      expect(t.destinations.coordinateCalls).toHaveLength(0);

      await connection.collection('destination_images').deleteMany({});
      const res = await get({ ...RIO_QUERY, tripId: trip.body._id }).expect(200);
      expect(res.body.title).toBe('Hotel area.jpg');
      expect(t.destinations.coordinateCalls).toEqual([{ lat: -22.9711, lng: -43.1822 }]);
    });
  });

  it('looks again for an entry cached by older selection rules, and stores the new version', async () => {
    // A Prague answer from the old rules (no version field = version 1), still unexpired.
    await connection.collection('destination_images').insertOne({
      key: 'prague|czechia',
      image: { ...BERLIN, title: 'Brno-looking photo.jpg' },
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + 10 * 24 * 3600 * 1000),
    });
    t.destinations.images.set('prague', { ...BERLIN, title: 'Prague skyline.jpg' });

    const res = await get({ city: 'Prague', country: 'Czechia' }).expect(200);
    expect(res.body.title).toBe('Prague skyline.jpg');
    expect(t.destinations.calls).toHaveLength(1);

    const stored = await connection
      .collection('destination_images')
      .findOne({ key: 'prague|czechia' });
    expect(stored?.version).toBe(DESTINATION_IMAGE_CACHE_VERSION);
    expect(stored?.image.title).toBe('Prague skyline.jpg');
  });
});
