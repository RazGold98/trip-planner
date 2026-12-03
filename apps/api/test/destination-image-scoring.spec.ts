import {
  type CandidateText,
  cityNames,
  scoreCandidate,
} from '../src/destinations/destination-image-scoring';

const candidate = (overrides: Partial<CandidateText>): CandidateText => ({
  file: 'Photo.jpg',
  description: '',
  categories: [],
  width: 2000,
  height: 1300,
  sources: ['page'],
  ...overrides,
});

describe('destination image scoring (unit)', () => {
  const prague = cityNames('Prague', 'פראג', 'Prague');
  const telAviv = cityNames('Tel Aviv', 'תל אביב-יפו', 'Tel Aviv-Yafo');

  it('builds name variants (local names, hyphen parts, parentheses removed)', () => {
    expect(prague).toEqual(expect.arrayContaining(['prague', 'praha', 'פראג']));
    expect(telAviv).toEqual(
      expect.arrayContaining(['tel aviv', 'tel aviv yafo', 'yafo', 'תל אביב']),
    );
    expect(cityNames('Lisbon (city)')).toContain('lisbon');
  });

  it('rejects a photo that does not mention the destination', () => {
    expect(scoreCandidate(candidate({ file: 'Nice street.jpg' }), prague).rejected).toMatch(
      /does not mention/,
    );
  });

  it('accepts the destination in the title, description or a category (any variant)', () => {
    expect(
      scoreCandidate(candidate({ file: 'Praha hlavni nadrazi.jpg' }), prague).rejected,
    ).toBeUndefined();
    expect(
      scoreCandidate(candidate({ description: 'Evening over Prague' }), prague).rejected,
    ).toBeUndefined();
    expect(
      scoreCandidate(candidate({ categories: ['Bridges in Prague'] }), prague).rejected,
    ).toBeUndefined();
  });

  it('rejects a Brno-like photo: another known city named, ours only weakly', () => {
    const score = scoreCandidate(
      candidate({ file: 'Brno old town.jpg', categories: ['Prague-Brno railway', 'Brno'] }),
      prague,
    );
    expect(score.rejected).toMatch(/another city \(brno\)/);
  });

  it('keeps a photo of our city whose title names it, even if another city is in a category', () => {
    const score = scoreCandidate(
      candidate({ file: 'Prague skyline.jpg', categories: ['Trains from Vienna'] }),
      prague,
    );
    expect(score.rejected).toBeUndefined();
  });

  it('rejects "in <other place>" categories when the city is only in the description', () => {
    const score = scoreCandidate(
      candidate({ description: 'Day trip from Prague', categories: ['Castles in Karlštejn'] }),
      prague,
    );
    expect(score.rejected).toMatch(/another place/);
  });

  it('does not treat a country category as another place', () => {
    const score = scoreCandidate(
      candidate({ description: 'Prague at dusk', categories: ['Sunsets in the Czech Republic'] }),
      prague,
      ['czechia'],
    );
    expect(score.rejected).toBeUndefined();
  });

  it('treats Jaffa as part of Tel Aviv-Yafo, not another city', () => {
    expect(
      scoreCandidate(
        candidate({ file: 'Jaffa port view.jpg', categories: ['Tel Aviv-Yafo'] }),
        telAviv,
      ).rejected,
    ).toBeUndefined();
  });

  it('rejects people/event photos by title and ranks them down by category', () => {
    expect(
      scoreCandidate(candidate({ file: 'Tel Aviv Pride Parade 2019.jpg' }), telAviv).rejected,
    ).toMatch(/people or event photo \((pride|parade)\)/);
    const crowd = scoreCandidate(
      candidate({ file: 'Tel Aviv 2019 06.jpg', categories: ['Crowds in Tel Aviv'] }),
      telAviv,
    );
    expect(crowd.rejected).toBeUndefined();
    expect(crowd.score).toBeLessThan(0);
  });

  it('scores a skyline above a plain street photo, and lead images and width a little higher', () => {
    const skyline = scoreCandidate(
      candidate({ file: 'Prague skyline at sunset.jpg', categories: ['Skylines of Prague'] }),
      prague,
    );
    const street = scoreCandidate(candidate({ file: 'Prague Vodickova street.jpg' }), prague);
    expect(skyline.score).toBeGreaterThan(street.score);
    expect(skyline.reasons.join(' ')).toMatch(/scenic: skyline/);

    const lead = scoreCandidate(
      candidate({ file: 'Prague street.jpg', sources: ['en-lead'] }),
      prague,
    );
    expect(lead.score).toBe(street.score + 2);
  });

  it('does not penalise the month "March" in a file name', () => {
    expect(
      scoreCandidate(candidate({ file: 'Prague in March 2019.jpg' }), prague).rejected,
    ).toBeUndefined();
  });
});
