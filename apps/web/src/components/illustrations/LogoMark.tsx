/** The app mark: a rounded tile with a paper plane over an orbit. Decorative. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="logo-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#logo-mark-bg)" />
      <ellipse
        cx="16"
        cy="17"
        rx="10"
        ry="4.5"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.45"
        strokeWidth="1.4"
        transform="rotate(-18 16 17)"
      />
      <path d="M8 15.5 24 9l-5.2 15-3.3-5.6L8 15.5Z" fill="#ffffff" />
      <path d="m15.5 18.4 3.6-5.6" stroke="#4f46e5" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
