import { useId } from 'react';

/*
 * Drawing data in a 720x330 viewBox, not layout values. The two 4s stand on a suspension bridge
 * as its towers; a moon is the 0 between them. The deck breaks beneath it, and all that joins
 * the two sides is a dotted line between two stars, blue and pink as in the hero.
 */
const DECK = 240;
/** Hangers of the left half, from its cable down to the deck: x and the cable's y there. */
const HANGERS = [
  [36, 223],
  [62, 202],
  [88, 174],
  [240, 161],
  [266, 186],
] as const;

/** A decorative "404" for the not-found page, on navy. Twinkles only when motion is allowed. */
export function LostBridge({ className }: { className?: string }) {
  const id = useId().replace(/[^\w-]/g, '');
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 720 330"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <defs>
        <linearGradient
          id={`moon-${id}`}
          gradientUnits="userSpaceOnUse"
          x1="298"
          y1="88"
          x2="422"
          y2="212"
        >
          <stop offset="0%" className="[stop-color:var(--color-accent-soft)]" />
          <stop offset="100%" className="[stop-color:var(--color-accent-2-soft)]" />
        </linearGradient>
        <radialGradient id={`glow-${id}`}>
          <stop offset="40%" className="[stop-color:var(--color-accent-soft)]" stopOpacity="0.28" />
          <stop offset="100%" className="[stop-color:var(--color-accent-soft)]" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* The moon: the 0. */}
      <circle cx="360" cy="150" r="130" fill={`url(#glow-${id})`} />
      <circle cx="360" cy="150" r="62" strokeWidth="12" stroke={`url(#moon-${id})`} />

      <HalfBridge starClassName="fill-accent-soft" />
      <g transform="matrix(-1 0 0 1 720 0)">
        <HalfBridge starClassName="fill-accent-2-soft" />
      </g>
      {/* The towers: upright on both sides, so not part of the mirrored half. */}
      {[168, 552].map((x) => (
        <text
          key={x}
          x={x}
          y={DECK - 2}
          textAnchor="middle"
          fontSize="205"
          className="fill-primary font-display font-semibold lining-nums"
        >
          4
        </text>
      ))}

      {/* What is left of the span. */}
      <path
        d={`M324 ${DECK} H396`}
        strokeWidth="2"
        strokeDasharray="1 9"
        className="stroke-primary motion-safe:animate-twinkle"
      />

      {/* Water, and the moon in it. */}
      <path
        d="M20 292 H180 M540 292 H700 M120 310 H250 M470 310 H600"
        strokeWidth="1"
        className="stroke-primary opacity-25"
      />
      <path
        d="M306 288 H414 M326 300 H394 M338 312 H382 M350 323 H370"
        strokeWidth="2"
        stroke={`url(#moon-${id})`}
        className="opacity-60"
      />
    </svg>
  );
}

/** The left half: the deck out to the break, the cable over its tower, and the star at its end. */
function HalfBridge({ starClassName }: { starClassName: string }) {
  return (
    <>
      <path d={`M8 ${DECK} H292 l6 5`} strokeWidth="3" className="stroke-primary" />
      <path d={`M8 ${DECK + 9} H290`} strokeWidth="1" className="stroke-primary opacity-50" />
      <path
        d={`M8 ${DECK - 2} Q84 196 118 124 M220 120 Q240 178 290 198`}
        strokeWidth="1.5"
        className="stroke-accent-soft opacity-70"
      />
      {HANGERS.map(([x, y]) => (
        <path
          key={x}
          d={`M${x} ${y} V${DECK}`}
          strokeWidth="1"
          className="stroke-accent-soft opacity-50"
        />
      ))}
      <path d="M301 258 l8 5" strokeWidth="3" className="stroke-primary opacity-70" />
      <circle cx="312" cy={DECK} r="4.5" className={starClassName} />
    </>
  );
}
