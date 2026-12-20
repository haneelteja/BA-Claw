/**
 * BA Claw's mark: three raking claw strokes. Drawn with `currentColor` so a
 * caller sets the colour through text classes, and sized through `className`
 * rather than width/height attributes, matching how the rest of
 * `components/ui` is styled.
 *
 * `ClawMark` is the bare glyph; `Logo` is the glyph in its indigo tile, which
 * is the lockup used in the app header, the sign-in screen and the public
 * minutes page.
 */
export function ClawMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <g stroke="currentColor" strokeLinecap="round" transform="rotate(-14 12 12)">
        <path d="M5.2 7.4c0 4.3 1.4 8 4.2 11.1" strokeWidth={2} />
        <path d="M10.6 3.6c0 6 2 11.3 6 15.7" strokeWidth={2.6} />
        <path d="M16.4 7.4c0 4.3 1.4 8 4.2 11.1" strokeWidth={2} />
      </g>
    </svg>
  );
}

const TILE_SIZES = {
  sm: { tile: "h-6 w-6 rounded-md", glyph: "h-4 w-4" },
  lg: { tile: "h-11 w-11 rounded-xl shadow-sm", glyph: "h-7 w-7" },
} as const;

export function Logo({ size = "sm" }: { size?: keyof typeof TILE_SIZES }) {
  const { tile, glyph } = TILE_SIZES[size];

  return (
    <span className={`flex shrink-0 items-center justify-center bg-indigo-600 text-white ${tile}`}>
      <ClawMark className={glyph} />
    </span>
  );
}
