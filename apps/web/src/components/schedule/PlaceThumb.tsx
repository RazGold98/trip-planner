import { useState } from 'react';
import type { Thumbnail } from '../../utils/place-thumbnails';
import { CategoryIcon } from '../CategoryIcon';

/**
 * The timeline's 3:2 thumbnail: the warm category fallback, with the photo faded in over
 * it once loaded (a failed image leaves the fallback). Fixed size: no layout shift.
 */
export function PlaceThumb({
  category,
  thumbnail,
  onLoaded,
}: {
  category: string;
  thumbnail?: Thumbnail;
  onLoaded: (url: string | undefined) => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const url = thumbnail && thumbnail.url !== failedUrl ? thumbnail.url : undefined;

  return (
    <span className="tl-thumb">
      <CategoryIcon category={category} size={24} />
      {url && (
        <img
          className={`tl-thumb-img${loadedUrl === url ? ' is-loaded' : ''}`}
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => {
            setLoadedUrl(url);
            onLoaded(url);
          }}
          onError={() => {
            setFailedUrl(url);
            onLoaded(undefined);
          }}
        />
      )}
    </span>
  );
}
