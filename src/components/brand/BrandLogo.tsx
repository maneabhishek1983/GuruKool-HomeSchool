import React from 'react';

const FOREST = '#1E4D3B';
const MARIGOLD = '#E8A317';

/**
 * The GuruKool mark: the double "o" of the name as two linked rings –
 * the tutor and the child, together.
 */
export function RingsMark({
  size = 28,
  title,
  outer = FOREST,
  inner = MARIGOLD,
  className,
}: {
  size?: number;
  /** Give a title when the mark stands alone; leave it out beside the name. */
  title?: string;
  outer?: string;
  inner?: string;
  className?: string;
}) {
  const a11y = title
    ? { role: 'img' as const, 'aria-label': title }
    : { 'aria-hidden': true as const };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      {...a11y}
    >
      <circle
        cx="38"
        cy="50"
        r="22"
        fill="none"
        stroke={outer}
        strokeWidth="9"
      />
      <circle
        cx="62"
        cy="50"
        r="22"
        fill="none"
        stroke={inner}
        strokeWidth="9"
      />
      {/* Over-under at the top crossing, so the rings read as linked. */}
      <path
        d="M45.5 29.3 A22 22 0 0 1 54.9 35.9"
        fill="none"
        stroke={outer}
        strokeWidth="9"
      />
    </svg>
  );
}

/**
 * The name as a wordmark, with the rings standing in for "oo". Its size
 * follows the font size set on it (or its parent).
 */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="GuruKool"
      className={`inline-flex items-baseline font-display font-bold tracking-tight text-gk-ink ${className}`}
    >
      <span aria-hidden="true">guruk</span>
      <svg
        aria-hidden="true"
        viewBox="10 22 80 56"
        className="mx-[0.03em] inline-block h-[0.6em] w-[0.86em] self-baseline"
      >
        <circle
          cx="38"
          cy="50"
          r="22"
          fill="none"
          stroke={FOREST}
          strokeWidth="12"
        />
        <circle
          cx="62"
          cy="50"
          r="22"
          fill="none"
          stroke={MARIGOLD}
          strokeWidth="12"
        />
        <path
          d="M45.5 29.3 A22 22 0 0 1 54.9 35.9"
          fill="none"
          stroke={FOREST}
          strokeWidth="12"
        />
      </svg>
      <span aria-hidden="true">l</span>
    </span>
  );
}
