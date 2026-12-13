import type { ReactNode, SVGProps } from 'react';

/**
 * Small inline line icons (24x24 grid, 1.75 stroke, currentColor).
 * Decorative by default (aria-hidden); put the meaning in nearby text.
 */
type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { size?: number };

function Icon({ size = 18, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </Icon>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </Icon>
  );
}

export function BedIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 18V7M3 14h18v4M21 14v-2.5A3.5 3.5 0 0 0 17.5 8H11v6" />
      <circle cx="7" cy="11" r="1.75" />
    </Icon>
  );
}

export function TagIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 13.2 13.2 20a1.8 1.8 0 0 1-2.5 0L4 13.3V4h9.3l6.7 6.7a1.8 1.8 0 0 1 0 2.5Z" />
      <circle cx="8.5" cy="8.5" r="1.25" />
    </Icon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function PencilIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
      <path d="m13.5 6.5 4 4" />
    </Icon>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </Icon>
  );
}

export function LogoutIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" />
    </Icon>
  );
}

export function UserIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </Icon>
  );
}

export function CheckBadgeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3 14.4 4.6 17.3 4.5 18.2 7.3 20.5 9 19.6 11.8 20.5 14.6 18.2 16.3 17.3 19.1 14.4 19 12 20.6 9.6 19 6.7 19.1 5.8 16.3 3.5 14.6 4.4 11.8 3.5 9 5.8 7.3 6.7 4.5 9.6 4.6Z" />
      <path d="m8.8 12 2.2 2.2 4.2-4.4" />
    </Icon>
  );
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </Icon>
  );
}

export function StarIcon(props: IconProps) {
  return (
    <Icon {...props} fill="currentColor" stroke="none">
      <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z" />
    </Icon>
  );
}

export function NoteIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 3h9l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
      <path d="M14 3v5h5M8 13h8M8 17h5" />
    </Icon>
  );
}

export function HeartIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
    </Icon>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 11 12 4l8 7" />
      <path d="M6 9.5V19a1 1 0 0 0 1 1h3.5v-5h3v5H17a1 1 0 0 0 1-1V9.5" />
    </Icon>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Icon>
  );
}

/** Paper plane (sending, e.g. to the Telegram bot). */
export function SendIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5 21 3Z" />
    </Icon>
  );
}

export function LayersIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m12 4 8.5 4.5L12 13 3.5 8.5 12 4Z" />
      <path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" />
    </Icon>
  );
}

/** Two people (friends). */
export function UsersIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="8" r="3.25" />
      <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" />
      <path d="M15.5 5.2a3.25 3.25 0 0 1 0 5.6" />
      <path d="M17 14.3a5.5 5.5 0 0 1 3.5 5.2" />
    </Icon>
  );
}

/** Fork and knife (food). */
export function UtensilsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10" />
      <path d="M17 21V3c-2 1.2-3 3.6-3 6.5V14h3" />
    </Icon>
  );
}

/** A building with columns (culture and history). */
export function LandmarkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 9 12 4l8.5 5Z" />
      <path d="M6 10.5v7M10 10.5v7M14 10.5v7M18 10.5v7" />
      <path d="M3.5 20.5h17" />
    </Icon>
  );
}

/** Mountains (nature). */
export function MountainIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m3 19 6.5-11 4 6.5 2-3L21 19Z" />
    </Icon>
  );
}

/** A crescent moon (nightlife). */
export function MoonIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
    </Icon>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Icon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </Icon>
  );
}

/** Sparkles: "בנה לי לוז" (a schedule made for you). */
export function SparklesIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 3.5 11.6 8.4 16.5 10 11.6 11.6 10 16.5 8.4 11.6 3.5 10 8.4 8.4Z" />
      <path d="M18 14.5v5M15.5 17h5" />
      <path d="M17.5 3.5v3M16 5h3" />
    </Icon>
  );
}

/** A small smiling face (search hint). */
export function SmileIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.8 14a4 4 0 0 0 6.4 0" />
      <path d="M9.3 9.6v.2M14.7 9.6v.2" />
    </Icon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  );
}

/** Points left: "forward" in RTL. */
export function ChevronLeftIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m14.5 6-6 6 6 6" />
    </Icon>
  );
}

/** Points right: "back" in RTL. */
export function ChevronRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m9.5 6 6 6-6 6" />
    </Icon>
  );
}

export function HelpCircleIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.6M12 16.8v.2" />
    </Icon>
  );
}

/** Airport arrival: a plane coming down to a runway line. */
export function PlaneLandingIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 20h18" />
      <path d="M4.5 9.5 6 5l1.6.5 1.5 3.6 4.2 1.2-1.3-6.1 2 .6 3.4 6.6 3 .9a1.7 1.7 0 0 1-.9 3.3L5.6 12.1a2 2 0 0 1-1.1-2.6Z" />
    </Icon>
  );
}

/** Rest: a sofa. */
export function SofaIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3" />
      <path d="M3 13a2 2 0 0 1 4 0v1h10v-1a2 2 0 0 1 4 0v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4Z" />
      <path d="M6 19v2M18 19v2" />
    </Icon>
  );
}

/** Nap: "zzz". */
export function ZzzIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 12h6l-6 7h6" />
      <path d="M13 5h5l-5 6h5" />
      <path d="M17 15h3l-3 4h3" />
    </Icon>
  );
}

/** A clock (an entry's time). */
export function ClockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Icon>
  );
}

/** An "i" in a circle (place details). */
export function InfoIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.8v.2" />
    </Icon>
  );
}

/** A cup (cafes). */
export function CoffeeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z" />
      <path d="M15.5 10.5h1.5a2.5 2.5 0 0 1 0 5h-1.8" />
      <path d="M8.5 3.5v2.5M12 3.5v2.5" />
    </Icon>
  );
}

/** Six dots: a drag handle (filled, unlike the line icons). */
export function GripIcon({ size = 16, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {[6, 12, 18].map((y) => (
        <g key={y}>
          <circle cx="9" cy={y} r="1.6" />
          <circle cx="15" cy={y} r="1.6" />
        </g>
      ))}
    </svg>
  );
}

/** Three dots in a row: "more actions". */
export function MoreIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="6" cy="12" r="1.1" fill="currentColor" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" />
      <circle cx="18" cy="12" r="1.1" fill="currentColor" />
    </Icon>
  );
}

/** A list with bullets (the schedule tab). */
export function ListIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 6.5h10M10 12h10M10 17.5h10" />
      <rect x="3.5" y="4.5" width="4" height="4" rx="1" />
      <rect x="3.5" y="10" width="4" height="4" rx="1" />
      <rect x="3.5" y="15.5" width="4" height="4" rx="1" />
    </Icon>
  );
}

/** A folded map (the map tab). */
export function MapIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m3.5 6.5 5.5-2.5 6 2.5 5.5-2.5v13.5L15 20l-6-2.5-5.5 2.5Z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </Icon>
  );
}

/** A compass (the discover tab). */
export function CompassIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m15.5 8.5-2 5-5 2 2-5Z" />
    </Icon>
  );
}

/** An arrow pointing right: "back" in RTL. */
export function ArrowRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Icon>
  );
}

/** A navigation arrow (open directions). */
export function NavigateIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3 19.5 20 12 16.5 4.5 20Z" />
    </Icon>
  );
}

/** Up and down arrows (change the position in the day). */
export function ReorderIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 4v16M4.5 7.5 8 4l3.5 3.5" />
      <path d="M16 20V4M12.5 16.5 16 20l3.5-3.5" />
    </Icon>
  );
}
