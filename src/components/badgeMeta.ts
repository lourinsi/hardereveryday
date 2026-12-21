import type { Badge } from '../lib/selectors'
import type { Tone } from './ui'

export const BADGE_META: Record<Badge, { label: string; tone: Tone; border: string }> = {
  CLEARED: { label: 'Cleared! ✅', tone: 'mint', border: 'border-mint-pop/70' },
  FARMED: { label: '2× Farmed! ⭐', tone: 'mint', border: 'border-amber-pop' },
  RESTING: { label: 'Resting 😴', tone: 'slate', border: 'border-slate-300' },
  SAVED: { label: 'Saved 🤝', tone: 'violet', border: 'border-violet-300' },
  SOS: { label: '🆘 0 skips left!', tone: 'sos', border: 'border-sos' },
  NOT_YET: { label: 'Not yet ⏳', tone: 'sun', border: 'border-line' },
  MISSED: { label: 'Missed ❌', tone: 'sos', border: 'border-sos/60' },
  ELIMINATED: { label: 'Out · libre 🍕', tone: 'slate', border: 'border-dashed border-slate-300' },
  READY: { label: 'Ready 🎒', tone: 'sky', border: 'border-line' },
}
