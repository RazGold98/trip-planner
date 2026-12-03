import { useEffect, useRef, useState } from 'react';
import type { DestinationImage } from '../../api/destinations';
import { useDestinationImage } from './useDestinationImage';
import './DestinationPhoto.css';

/**
 * The destination photo behind the trip hero: fades in once decoded, with a dark
 * scrim for text contrast and a slow zoom (off with reduced motion). Decorative;
 * the credit line is separate (PhotoCredit).
 */
export function HeroPhoto({ image }: { image: DestinationImage }) {
  const [loadedUrl, setLoadedUrl] = useState<string>();
  return (
    <div className="hero-photo" aria-hidden="true">
      <img
        className={`hero-photo-img${loadedUrl === image.url ? ' is-loaded' : ''}`}
        src={image.url}
        width={image.width}
        height={image.height}
        alt=""
        loading="eager"
        decoding="async"
        onLoad={() => setLoadedUrl(image.url)}
      />
    </div>
  );
}

/** "תמונה: <author> · <license> · ויקימדיה", with links to the license and the Commons page. */
export function PhotoCredit({ image }: { image: DestinationImage }) {
  return (
    <p className="photo-credit">
      תמונה: <bdi className="photo-credit-author">{image.author}</bdi> ·{' '}
      {image.licenseUrl ? (
        <a href={image.licenseUrl} target="_blank" rel="noopener noreferrer">
          <bdi>{image.license}</bdi>
        </a>
      ) : (
        <bdi>{image.license}</bdi>
      )}{' '}
      ·{' '}
      <a href={image.sourceUrl} target="_blank" rel="noopener noreferrer">
        ויקימדיה
      </a>
    </p>
  );
}

type CardDestination = { destinationCity: string; destinationCountry: string };

/**
 * A thin photo strip at the top of a trip card. Looks the photo up only once the
 * card is near the viewport (requests share a queue of 3), and shows nothing until
 * the image has loaded, so cards without a photo keep their usual look.
 */
export function TripCardCover({ trip }: { trip: CardDestination }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const image = useDestinationImage(trip, visible);
  const [loadedUrl, setLoadedUrl] = useState<string>();

  useEffect(() => {
    const card = ref.current?.parentElement;
    if (!card || visible) return;
    if (typeof IntersectionObserver === 'undefined') {
      // Very old browsers: no lazy loading, look up right away.
      const timer = setTimeout(() => setVisible(true));
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, [visible]);

  const shown = image && loadedUrl === image.url;
  return (
    <div ref={ref} className={`card-cover${shown ? ' is-loaded' : ''}`} aria-hidden="true">
      {image && (
        <img
          src={image.url}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setLoadedUrl(image.url)}
        />
      )}
    </div>
  );
}
