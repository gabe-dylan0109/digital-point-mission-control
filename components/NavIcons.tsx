type NavIconProps = { size?: number };

const MX =
  'transition-transform duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none';

const lift = `${MX} group-hover:-translate-y-0.5 group-focus-visible:-translate-y-0.5`;
const liftMore = `${MX} group-hover:-translate-y-1 group-focus-visible:-translate-y-1`;
const nudge = `${MX} group-hover:translate-x-0.5 group-focus-visible:translate-x-0.5`;
const lid = `${MX} origin-[12px_9px] group-hover:-translate-y-0.5 group-hover:-rotate-6 group-focus-visible:-translate-y-0.5 group-focus-visible:-rotate-6`;

function svgBase(size: number) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className: 'overflow-visible',
  };
}

/** Mission Board — 2×2 cells; the far cell lifts independently. */
export function NavBoardIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg {...p}>
      <rect x="4" y="4" width="7" height="7" rx="1.25" />
      <rect x="13" y="4" width="7" height="7" rx="1.25" className={lift} />
      <rect x="4" y="13" width="7" height="7" rx="1.25" />
      <rect x="13" y="13" width="7" height="7" rx="1.25" />
    </svg>
  );
}

/** Department Ops — stacked layers; upper plates rise. */
export function NavOpsIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg {...p}>
      <rect x="4.5" y="15.5" width="15" height="3.25" rx="1" />
      <rect x="6" y="10.5" width="12" height="3.25" rx="1" className={lift} />
      <rect x="7.5" y="5.5" width="9" height="3.25" rx="1" className={liftMore} />
    </svg>
  );
}

/** Armory — crate body stays; lid hinges up. */
export function NavArmoryIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg {...p}>
      <path d="M5 10.5h14v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-8z" />
      <line x1="12" y1="10.5" x2="12" y2="20" />
      <path d="M4.75 10.5 7 5.75h10l2.25 4.75" className={lid} />
    </svg>
  );
}

/** Timeline — calendar frame stays; the marked day nudges. */
export function NavTimelineIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg {...p}>
      <rect x="4" y="6" width="16" height="14" rx="2" />
      <line x1="4" y1="10.25" x2="20" y2="10.25" />
      <line x1="8" y1="3.75" x2="8" y2="7.25" />
      <line x1="16" y1="3.75" x2="16" y2="7.25" />
      <rect x="8" y="13.25" width="3.25" height="3.25" rx="0.6" fill="currentColor" stroke="none" className={nudge} />
    </svg>
  );
}

/** Messages — bubble stays; inner strokes shift. */
export function NavMessagesIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg {...p}>
      <path d="M5 6.25h14A1.75 1.75 0 0 1 20.75 8v7A1.75 1.75 0 0 1 19 16.75h-9.25L5.25 20v-3.25H5A1.75 1.75 0 0 1 3.25 15V8A1.75 1.75 0 0 1 5 6.25z" />
      <line x1="8" y1="10" x2="16" y2="10" className={nudge} />
      <line x1="8" y1="13.25" x2="13.5" y2="13.25" className={lift} />
    </svg>
  );
}

/** Financial Ledger — dollar mark; full turn on row hover/focus. */
export function NavFinanceIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg
      {...p}
      className={`${p.className} origin-center transition-transform duration-500 ease-in-out group-hover:rotate-[360deg] group-focus-visible:rotate-[360deg] motion-reduce:transform-none motion-reduce:transition-none`}
    >
      <line x1="12" y1="4.25" x2="12" y2="19.75" />
      <path d="M15.75 8.1c0-1.7-1.7-3.1-3.75-3.1S8.25 6.4 8.25 8.1c0 1.55 1.35 2.45 3.75 3.15s3.75 1.55 3.75 3.2c0 1.75-1.7 3.2-3.75 3.2s-3.75-1.45-3.75-3.2" />
    </svg>
  );
}

/** Executive Vault — body stays; shackle lifts. */
export function NavVaultIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg {...p}>
      <rect x="6" y="11" width="12" height="9" rx="1.5" />
      <circle cx="12" cy="15.75" r="1.15" fill="currentColor" stroke="none" />
      <path d="M8.5 11V8.35a3.5 3.5 0 0 1 7 0V11" className={lift} />
    </svg>
  );
}

/** Flight Recorder — dish stays; sweep arm rotates on hover. */
export function NavRecorderIcon({ size = 16 }: NavIconProps) {
  const p = svgBase(size);
  return (
    <svg {...p}>
      <circle cx="12" cy="13" r="7.25" />
      <circle cx="12" cy="13" r="4.25" />
      <circle cx="12" cy="13" r="1.15" fill="currentColor" stroke="none" />
      <path
        d="M12 13V5.75"
        className={`${MX} origin-[12px_13px] group-hover:rotate-[28deg] group-focus-visible:rotate-[28deg]`}
      />
    </svg>
  );
}
