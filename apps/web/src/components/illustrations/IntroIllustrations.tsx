import type { ReactNode } from 'react';

/**
 * Original illustrations for the "how it works" steps: a large main icon on a soft
 * tile, with a smaller badge icon. Line style matching components/icons (round caps,
 * indigo strokes). Colors are fixed hex values that match the design tokens.
 * Decorative: the step title and text carry the meaning.
 */

const INDIGO = '#4f46e5';
const BLUE = '#2563eb';
const SOFT = '#eef0ff';
const LINE = {
  fill: 'none',
  stroke: INDIGO,
  strokeWidth: 5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function Frame({ children, badge }: { children: ReactNode; badge: ReactNode }) {
  return (
    <svg
      className="intro-illustration"
      viewBox="0 0 200 150"
      width="200"
      height="150"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="intro-badge" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={INDIGO} />
          <stop offset="1" stopColor={BLUE} />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="140" rx="62" ry="6" fill="#dfe3f5" />
      {/* Main tile */}
      <rect x="44" y="18" width="112" height="112" rx="30" fill="#ffffff" />
      <rect x="44" y="18" width="112" height="112" rx="30" fill={SOFT} opacity="0.7" />
      <g transform="translate(44 18)">{children}</g>
      {/* Badge (bottom-left, the visual "end" in RTL) */}
      <g transform="translate(26 82)">
        <circle cx="26" cy="26" r="28" fill="#ffffff" />
        <circle cx="26" cy="26" r="24" fill="url(#intro-badge)" />
        <g transform="translate(10 10)">{badge}</g>
      </g>
      {/* Sparkles */}
      <path d="M166 30v10M161 35h10" {...LINE} strokeWidth={3} stroke="#93c5fd" />
      <circle cx="170" cy="96" r="4" fill="#c7d2fe" />
    </svg>
  );
}

const BADGE_LINE = { ...LINE, stroke: '#ffffff', strokeWidth: 3 } as const;

/** Step 1: map pin + hotel bed. */
export function IntroDestinationArt() {
  return (
    <Frame
      badge={
        <g>
          <path d="M5 23V9M5 18h22v5M27 18v-3a4 4 0 0 0-4-4h-9v7" {...BADGE_LINE} />
          <circle cx="10" cy="13.5" r="2.2" fill="#ffffff" />
        </g>
      }
    >
      <path d="M56 92s-26-22-26-44a26 26 0 0 1 52 0c0 22-26 44-26 44Z" {...LINE} fill="#ffffff" />
      <circle cx="56" cy="47" r="9" {...LINE} />
    </Frame>
  );
}

/** Step 2: calendar + heart. */
export function IntroPreferencesArt() {
  return (
    <Frame
      badge={
        <path
          d="M16 26s-11-6.6-11-14.5A5.8 5.8 0 0 1 16 8a5.8 5.8 0 0 1 11 3.5C27 19.4 16 26 16 26Z"
          {...BADGE_LINE}
          fill="#ffffff"
        />
      }
    >
      <rect x="22" y="30" width="68" height="60" rx="12" {...LINE} fill="#ffffff" />
      <path d="M22 48h68M40 22v14M72 22v14" {...LINE} />
      <circle cx="40" cy="64" r="4" fill={INDIGO} />
      <circle cx="56" cy="64" r="4" fill="#c7d2fe" />
      <circle cx="72" cy="64" r="4" fill={INDIGO} />
      <circle cx="40" cy="78" r="4" fill="#c7d2fe" />
      <circle cx="56" cy="78" r="4" fill={INDIGO} />
    </Frame>
  );
}

/** Step 3: compass + list of places. */
export function IntroAttractionsArt() {
  return (
    <Frame
      badge={
        <g>
          <circle cx="16" cy="16" r="11" {...BADGE_LINE} />
          <path d="m20.5 11.5-3 6-6 3 3-6 6-3Z" fill="#ffffff" />
        </g>
      }
    >
      <rect x="22" y="22" width="68" height="70" rx="12" {...LINE} fill="#ffffff" />
      <circle cx="38" cy="42" r="5" fill={INDIGO} />
      <path d="M50 42h26" {...LINE} />
      <circle cx="38" cy="58" r="5" fill="#60a5fa" />
      <path d="M50 58h20" {...LINE} />
      <circle cx="38" cy="74" r="5" fill="#a78bfa" />
      <path d="M50 74h24" {...LINE} />
    </Frame>
  );
}

/** Step 4: calendar with a check + paper plane. */
export function IntroScheduleArt() {
  return (
    <Frame badge={<path d="M4 15 28 5l-7 22-5.5-8.5L4 15Zm11.5 3.5L28 5" {...BADGE_LINE} />}>
      <rect x="22" y="30" width="68" height="60" rx="12" {...LINE} fill="#ffffff" />
      <path d="M22 48h68M40 22v14M72 22v14" {...LINE} />
      <path d="m42 68 9 9 18-18" {...LINE} stroke={BLUE} />
    </Frame>
  );
}
