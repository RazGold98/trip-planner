import { useState } from 'react';
import type { DestinationImage } from '../../api/destinations';
import './DestinationPhoto.css';

/**
 * The destination photo behind the trip hero: fades in once decoded, with a flat dark
 * overlay for text contrast and a slow zoom (off with reduced motion). Decorative;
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
