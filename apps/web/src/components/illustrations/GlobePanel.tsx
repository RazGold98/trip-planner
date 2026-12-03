import './GlobePanel.css';

/** Width of one loop of the drifting land (must match the globe-turn keyframes). */
const GLOBE_LOOP = 300;

/** Simple, made-up continent shapes (not a real map). */
const LAND = [
  'M95 120c22-18 58-20 72-4 10 12-4 26 8 40 12 15 2 34-18 36-22 2-26 22-46 18-24-5-30-36-28-58 1-14 0-22 12-32Z',
  'M150 230c18-6 38 4 40 22 2 20-12 30-10 48 2 16-12 30-26 24-16-7-12-30-22-44-10-16 2-44 18-50Z',
  'M220 110c20-12 52-14 76-2 18 9 30 26 22 40-8 15-30 8-42 20-14 14-34 10-46-2-14-14-28-44-10-56Z',
  'M240 200c16-8 40-4 52 10 12 15 6 36-10 46-18 11-40 4-48-12-8-15-10-36 6-44Z',
  'M310 260c12-4 26 2 28 14 2 13-10 22-22 20-14-2-20-28-6-34Z',
];

/**
 * Decorative side panel: a stylized globe with simple continent shapes, thin
 * latitude/longitude lines, pins and a dotted flight path. Pure SVG/CSS: no map,
 * no network. Hidden from assistive technology.
 */
export function GlobePanel({
  className = '',
  variant = 'light',
}: {
  className?: string;
  /** 'dark': a glowing globe for the deep-blue login screen. */
  variant?: 'light' | 'dark';
}) {
  const dark = variant === 'dark';
  // Gradient ids differ per variant so two globes on one page never share fills.
  const ocean = dark ? 'globe-ocean-dark' : 'globe-ocean';
  return (
    <div className={`globe-panel globe-panel-${variant} ${className}`} aria-hidden="true">
      <div className="globe-panel-glow" />
      <svg className="globe" viewBox="0 0 400 400" focusable="false">
        <defs>
          <radialGradient id="globe-ocean" cx="38%" cy="32%" r="75%">
            <stop offset="0" stopColor="#dbeafe" />
            <stop offset="0.55" stopColor="#a5c8f7" />
            <stop offset="1" stopColor="#6f9de8" />
          </radialGradient>
          <radialGradient id="globe-ocean-dark" cx="38%" cy="32%" r="75%">
            <stop offset="0" className="globe-stop-ocean-light" />
            <stop offset="0.5" className="globe-stop-ocean" />
            <stop offset="1" className="globe-stop-ocean-deep" />
          </radialGradient>
          <radialGradient id="globe-halo" r="50%">
            <stop offset="0.7" className="globe-stop-halo" />
            <stop offset="1" className="globe-stop-halo" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="globe-shine" cx="32%" cy="26%" r="40%">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.7" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <clipPath id="globe-clip">
            <circle cx="200" cy="200" r="150" />
          </clipPath>
        </defs>

        {/* Orbit ring behind the globe */}
        <ellipse
          className="globe-orbit"
          cx="200"
          cy="200"
          rx="185"
          ry="62"
          transform="rotate(-16 200 200)"
        />

        {dark && (
          <circle className="globe-halo" cx="200" cy="200" r="196" fill="url(#globe-halo)" />
        )}

        <circle cx="200" cy="200" r="150" fill={`url(#${ocean})`} />

        <g clipPath="url(#globe-clip)">
          {/* Land drifts sideways very slowly; a second copy one globe-width away makes it loop. */}
          <g className="globe-drift">
            {[0, -GLOBE_LOOP].map((offset) => (
              <g key={offset} className="globe-land" transform={`translate(${offset} 0)`}>
                {LAND.map((d) => (
                  <path key={d} d={d} />
                ))}
              </g>
            ))}
          </g>
          <g className="globe-grid">
            <path d="M50 200h300M62 140h276M62 260h276M90 90h220M90 310h220" />
            <ellipse cx="200" cy="200" rx="60" ry="150" />
            <ellipse cx="200" cy="200" rx="115" ry="150" />
            <path d="M200 50v300" />
          </g>
        </g>

        <circle cx="200" cy="200" r="150" fill="url(#globe-shine)" />
        <circle
          cx="200"
          cy="200"
          r="150"
          fill="none"
          stroke="#ffffff"
          strokeOpacity={dark ? 0.45 : 0.6}
          strokeWidth="2"
        />

        {/* Flight path with pins */}
        <path className="globe-route" d="M128 150C170 92 252 96 276 170S236 262 180 248" />
        <g className="globe-pins">
          <g transform="translate(128 150)">
            <circle r="9" className="globe-pin-halo" />
            <circle r="5" className="globe-pin" />
          </g>
          <g transform="translate(276 170)">
            <circle r="9" className="globe-pin-halo" />
            <circle r="5" className="globe-pin globe-pin-alt" />
          </g>
          <g transform="translate(180 248)">
            <circle r="9" className="globe-pin-halo" />
            <circle r="5" className="globe-pin" />
          </g>
        </g>
        <g className="globe-plane" transform="translate(236 104) rotate(28)">
          <path
            d="M-10 0 10-6 4 0 10 6Z"
            className="globe-plane-shape"
            fill="#ffffff"
            stroke="#4f46e5"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </g>
      </svg>

      <div className="globe-panel-cards">
        <span className="globe-chip globe-chip-a" />
        <span className="globe-chip globe-chip-b" />
      </div>
    </div>
  );
}
