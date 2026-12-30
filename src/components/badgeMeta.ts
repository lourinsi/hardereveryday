import { capital } from '../lib/notifications'
import type { Badge } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import type { Tone } from './ui'

export const BADGE_META: Record<Badge, { label: string; tone: Tone; border: string }> = {
  CLEARED: { label: 'Cleared! ✅', tone: 'mint', border: 'border-mint-pop/70' },
  SPECIAL: { label: 'Special! +3 🌟', tone: 'violet', border: 'border-violet-400' },
  RESTING: { label: 'Resting 😴', tone: 'slate', border: 'border-slate-300' },
  SAVED: { label: 'Helped 🤝', tone: 'sky', border: 'border-sky-pop/60' },
  SOS: { label: '🆘 No skip for today', tone: 'sos', border: 'border-sos' },
  HELP: { label: 'Getting help 🤝', tone: 'sky', border: 'border-sky-pop/60' },
  NOT_YET: { label: 'Not yet ⏳', tone: 'sun', border: 'border-line' },
  MISSED: { label: 'Missed ❌', tone: 'sos', border: 'border-sos/60' },
  ELIMINATED: { label: 'Eliminated 🍕', tone: 'slate', border: 'border-dashed border-slate-300' },
  READY: { label: 'Ready 🎒', tone: 'sky', border: 'border-line' },
  BEFORE: { label: 'Not in yet 👋', tone: 'slate', border: 'border-dashed border-slate-300' },
}

/**
 * What became of a day, in a few words, with its icon. `caption` is what the calendar writes under the date in place of
 * the day's target. Null while nothing has. A skip is only "scheduled" ahead of its day: `live` once that day has come.
 */
export function dayMeta(log: DailyLog | undefined, live = false): { icon: string; words: string; caption?: string } | null {
  switch (log?.status) {
    case 'CLEARED':
      if (log.resolved_via === 'grace_self') return { icon: '✅', words: 'cleared, logged late' }
      if (log.resolved_via === 'elsewhere') return { icon: '✅', words: 'worked out in another group' }
      return { icon: '✅', words: 'cleared' }
    case 'SPECIAL_CLEARED':
      return { icon: '🌟', words: 'Special Event cleared (+3)' }
    case 'SKIPPED':
      if (log.resolved_via === 'auto_skip') return { icon: '⏰', words: 'auto-skipped', caption: 'Skip' }
      if (log.resolved_via === 'pulled_scheduled_skip') return { icon: '🪝', words: 'missed, paid for with the skip of another rest day', caption: 'Skip' }
      if (log.resolved_via === 'missed_skip') return { icon: '🪙', words: 'missed, paid for with a skip', caption: 'Skip' }
      return { icon: '😴', words: 'rest day', caption: 'Skip' }
    case 'SAVED':
      return { icon: '🤝', words: 'helped by a friend', caption: 'Helped' }
    case 'MISSED':
      return { icon: '❌', words: 'missed', caption: 'Missed' }
    case 'PENDING':
      return log.skip_planned ? { icon: '😴', words: live ? 'skip' : 'rest day scheduled', caption: 'Skip' } : null
  }
  return null
}

/** Those words to start a line with: "Rest day". */
export const dayWords = (log: DailyLog | undefined, live = false): string => capital(dayMeta(log, live)?.words ?? '')
