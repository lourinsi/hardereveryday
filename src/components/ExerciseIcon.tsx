import type { ExerciseKey } from '../lib/harderEveryday'
import { cx } from '../lib/cx'

const SKIN = '#F2C38F'
const INK = '#2B2340'
const SHIRT = '#FFD44D'
const SHORTS = '#60A5FA'

/** Tiny original cartoon figures for each exercise. */
export function ExerciseIcon({ kind, className }: { kind: ExerciseKey; className?: string }) {
  const common = { fill: 'none', stroke: INK, strokeWidth: 3, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg viewBox="0 0 64 64" className={cx('size-12 shrink-0', className)} aria-hidden="true">
      <ellipse cx="32" cy="58" rx="26" ry="3.5" fill="#F1E3BF" />
      {kind === 'pushups' && (
        <g>
          <path d="M14 44l30-6" stroke={SHIRT} strokeWidth="9" strokeLinecap="round" />
          <path d="M44 38l9 4" stroke={SHORTS} strokeWidth="8" strokeLinecap="round" />
          <path d="M53 42l6 13" {...common} />
          <path d="M18 43v12M26 41v14" {...common} />
          <circle cx="10" cy="40" r="6.5" fill={SKIN} stroke={INK} strokeWidth="2.5" />
          <path d="M8 40h.01M12 40h.01" {...common} strokeWidth="2.5" />
        </g>
      )}
      {kind === 'pullups' && (
        <g>
          <path d="M8 6v50M56 6v50" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
          <path d="M6 8h52" stroke="#64748B" strokeWidth="4" strokeLinecap="round" />
          <path d="M22 9l6 16M42 9l-6 16" {...common} />
          <circle cx="32" cy="24" r="7" fill={SKIN} stroke={INK} strokeWidth="2.5" />
          <path d="M29.5 24h.01M34.5 24h.01" {...common} strokeWidth="2.5" />
          <path d="M32 31v11" stroke={SHIRT} strokeWidth="11" strokeLinecap="round" />
          <path d="M32 43v4" stroke={SHORTS} strokeWidth="11" strokeLinecap="round" />
          <path d="M28 50l-1 6M36 50l1 6" {...common} />
        </g>
      )}
      {kind === 'squats' && (
        <g>
          <circle cx="30" cy="14" r="7" fill={SKIN} stroke={INK} strokeWidth="2.5" />
          <path d="M27.5 14h.01M32.5 14h.01" {...common} strokeWidth="2.5" />
          <path d="M28 22l-2 14" stroke={SHIRT} strokeWidth="11" strokeLinecap="round" />
          <path d="M30 26h20" {...common} />
          <path d="M26 38h11" stroke={SHORTS} strokeWidth="10" strokeLinecap="round" />
          <path d="M37 39l-1 16M24 40l-4 15" {...common} />
          <path d="M8 22c-3 3-3 7 0 10M4 18c-5 6-5 13 0 19" stroke="#BAE6FD" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </g>
      )}
      {kind === 'distanceTenths' && (
        <g>
          <circle cx="38" cy="12" r="7" fill={SKIN} stroke={INK} strokeWidth="2.5" />
          <path d="M40.5 12h.01" {...common} strokeWidth="2.5" />
          <path d="M35 21l-6 15" stroke={SHIRT} strokeWidth="11" strokeLinecap="round" />
          <path d="M34 25l10 6M30 24l-9 5" {...common} />
          <path d="M28 38l-3 4" stroke={SHORTS} strokeWidth="10" strokeLinecap="round" />
          <path d="M29 42l10 6 -2 7M24 43l-9 10" {...common} />
          <path d="M6 30h8M3 38h8M8 46h6" stroke="#BAE6FD" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {kind === 'jumps' && (
        <g>
          <path d="M18 13C3 36 8 57 32 56.5S61 36 46 13" stroke="#FB7185" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <circle cx="32" cy="13" r="7" fill={SKIN} stroke={INK} strokeWidth="2.5" />
          <path d="M29.5 13h.01M34.5 13h.01" {...common} strokeWidth="2.5" />
          <path d="M32 22v10" stroke={SHIRT} strokeWidth="11" strokeLinecap="round" />
          <path d="M28 23l-10-10M36 23l10-10" {...common} />
          <path d="M32 35v2" stroke={SHORTS} strokeWidth="11" strokeLinecap="round" />
          <path d="M29 40l-7 12M35 40l7 12" {...common} />
          <path d="M7 8l3 3M57 8l-3 3M5 18h4M55 18h4" stroke="#BAE6FD" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      )}
      {kind === 'plankSeconds' && (
        <g>
          <path d="M16 42l30-4" stroke={SHIRT} strokeWidth="9" strokeLinecap="round" />
          <path d="M46 38l7 4" stroke={SHORTS} strokeWidth="8" strokeLinecap="round" />
          <path d="M53 42l5 13" {...common} />
          <path d="M18 43l2 12h9" {...common} />
          <circle cx="11" cy="40" r="6.5" fill={SKIN} stroke={INK} strokeWidth="2.5" />
          <path d="M9 40h.01M13 40h.01" {...common} strokeWidth="2.5" />
          <circle cx="44" cy="14" r="9" fill="#fff" stroke={INK} strokeWidth="2.5" />
          <path d="M44 9v5l3 2M41 3h6" {...common} strokeWidth="2.5" />
        </g>
      )}
    </svg>
  )
}
