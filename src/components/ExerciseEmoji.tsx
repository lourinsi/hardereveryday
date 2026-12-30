import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import { exerciseDef, type ExerciseKey } from '../lib/harderEveryday'

const SKIN = '#FFC23A'
const HAIR = '#5C3B2A'
const SHIRT = '#F4622D'
const SHORTS = '#777286'
const SHOES = '#3A3350'

/** A little picture filling its line, the size of an emoji. */
const Drawn = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 36 36" className="inline-block size-[1.15em] align-top" fill="none" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

/** Head and hair from the front, its middle at 0,0. */
const Head = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <circle r="4.3" fill={SKIN} />
    <path d="M-4.3-.5c0-2.9 1.9-4.6 4.3-4.6s4.3 1.7 4.3 4.6c-1.3-.3-2.3-.9-3-1.7-1.3 1-3.3 1.7-5.6 1.7z" fill={HAIR} />
  </g>
)

/** No emoji squats, hangs from a bar or skips rope, so those three are drawn, dressed like 🏃. */
const EMOJI: Record<ExerciseKey, ReactNode> = {
  pushups: '💪',
  pullups: (
    <Drawn>
      <path d="M4.4 4v30M31.6 4v30" stroke="#A9B8C9" strokeWidth="2.6" />
      <path d="M3.4 4.6h29.2" stroke="#7B8CA3" strokeWidth="2.8" />
      <path d="M16 27.5l-.8 4.3M20 27.5l1.8 3.6" stroke={SKIN} strokeWidth="3" />
      <path d="M14.7 32.9h.8M22 32.3l.9-.3" stroke={SHOES} strokeWidth="2.8" />
      <path d="M16.2 24.5v2.2M19.8 24.5v2.2" stroke={SHORTS} strokeWidth="4.4" />
      <path d="M18 18.6v4.2" stroke={SHIRT} strokeWidth="9.4" />
      <path d="M11.4 5l-.9 6.4 4 5M24.6 5l.9 6.4-4 5" stroke={SKIN} strokeWidth="3" />
      <Head x={18} y={10.9} />
    </Drawn>
  ),
  squats: (
    <Drawn>
      <path d="M14.6 32.8h5" stroke={SHOES} strokeWidth="3.2" />
      <path d="M13.6 24.6l3 6.6" stroke={SKIN} strokeWidth="4.6" />
      <path d="M24.6 24.2L14 23.6" stroke={SHORTS} strokeWidth="6.6" />
      <path d="M20.6 15.4l3.8 6" stroke={SHIRT} strokeWidth="8.4" />
      <path d="M18.6 15L5 14.4" stroke={SKIN} strokeWidth="3.2" />
      <path d="M19.6 15l-4-.2" stroke={SHIRT} strokeWidth="4.4" />
      <circle cx="16.6" cy="7.4" r="4.6" fill={SKIN} />
      <path d="M12.4 6.4C12.6 3 15 1.6 17.6 1.9c3 .3 4.6 2.9 4 5.7-.3 1.5-1.1 2.5-2 3.1-.4-1.7-.9-2.9-1.7-3.9-1.8.5-3.8.4-5.5-.4z" fill={HAIR} />
    </Drawn>
  ),
  distanceTenths: '🏃',
  plankSeconds: '⏱️',
  jumps: (
    <Drawn>
      <path d="M6.4 20.4C-.5 7.5 7.5 1.8 18 1.8s18.5 5.7 11.6 18.6" stroke="#E5447A" strokeWidth="1.9" />
      <path d="M16.2 26l-.6 3.6M19.8 26l.6 3.6" stroke={SKIN} strokeWidth="3" />
      <path d="M14.9 31h.8M20.3 31h.8" stroke={SHOES} strokeWidth="2.8" />
      <path d="M16.2 23.4v1.8M19.8 23.4v1.8" stroke={SHORTS} strokeWidth="4.4" />
      <path d="M18 17.2v4.4" stroke={SHIRT} strokeWidth="9" />
      <path d="M14.4 15.6l-3 4.2-4 .4M21.6 15.6l3 4.2 4 .4" stroke={SKIN} strokeWidth="2.9" />
      <path d="M7.2 20.4l-1.4.2M28.8 20.4l1.4.2" stroke={SHOES} strokeWidth="2.6" />
      <Head x={18} y={9.4} />
    </Drawn>
  ),
}

/** An exercise as one emoji, as big as the text around it. */
export function ExerciseEmoji({ kind, className }: { kind: ExerciseKey; className?: string }) {
  return (
    <span role="img" aria-label={exerciseDef(kind).label} className={cx('inline-block leading-[1.15]', className)}>
      {EMOJI[kind]}
    </span>
  )
}
