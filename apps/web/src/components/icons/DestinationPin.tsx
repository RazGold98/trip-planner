import './DestinationPin.css';

/** A map pin in a soft accent circle, shown before a destination title. Decorative. */
export function DestinationPin({ size = 'md' }: { size?: 'sm' | 'md' }) {
  return (
    <span className={`destination-pin destination-pin-${size}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <path
          className="destination-pin-body"
          d="M12 22c-.3 0-.6-.1-.8-.3C9.6 20.2 4.5 15.2 4.5 9.9a7.5 7.5 0 0 1 15 0c0 5.3-5.1 10.3-6.7 11.8-.2.2-.5.3-.8.3Z"
        />
        <circle className="destination-pin-dot" cx="12" cy="9.8" r="2.7" />
      </svg>
    </span>
  );
}
