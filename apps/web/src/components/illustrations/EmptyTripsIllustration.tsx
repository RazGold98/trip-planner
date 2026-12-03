/** A small suitcase with a compass sticker, for the empty trips list. Decorative. */
export function EmptyTripsIllustration() {
  return (
    <svg
      className="empty-illustration"
      width="132"
      height="112"
      viewBox="0 0 132 112"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse cx="66" cy="102" rx="44" ry="6" fill="#e3e6f0" />
      <rect
        x="50"
        y="14"
        width="32"
        height="16"
        rx="6"
        fill="none"
        stroke="#4f46e5"
        strokeWidth="4"
      />
      <rect
        x="22"
        y="26"
        width="88"
        height="70"
        rx="14"
        fill="#eef0ff"
        stroke="#4f46e5"
        strokeWidth="3"
      />
      <path d="M42 26v70M90 26v70" stroke="#c7cbf9" strokeWidth="6" />
      <circle cx="66" cy="61" r="16" fill="#ffffff" stroke="#2563eb" strokeWidth="3" />
      <path d="m66 49 4.5 12L66 73l-4.5-12Z" fill="#4f46e5" />
      <circle cx="66" cy="61" r="2.2" fill="#ffffff" />
      <circle cx="106" cy="20" r="4" fill="#f5b301" />
      <circle cx="18" cy="44" r="3" fill="#93c5fd" />
    </svg>
  );
}
