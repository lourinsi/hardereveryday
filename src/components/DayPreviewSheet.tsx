import { ChevronLeft, ChevronRight, FlaskConical } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { badgeFor, findLogIn, summaryOfLog } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { DayPlanner } from './DayPlanner'
import { DayBadges } from './Header'
import { ChunkyButton, Notice, Pill, Sheet } from './ui'

/**
 * Double-tap a calendar day to open it here: your day exactly as the Today tab would show it, so
 * you can plan it ahead (exercises, the Day 100/200/300 choice, a scheduled rest day), finish it
 * if it's today, or look back. The arrows step day by day without closing.
 */
export function DayPreviewSheet({
  date,
  friendId,
  onNavigate,
  onClose,
}: {
  date: E.ISODate | null
  /** Whose calendar was double-tapped, when it isn't yours: their day shows above your plan. */
  friendId?: string
  onNavigate: (date: E.ISODate) => void
  onClose: () => void
}) {
  return (
    <Sheet open={date !== null} onClose={onClose} title={date && `🔭 ${E.formatWeekdayDate(date)}`} className="bg-cream!">
      {date && <PreviewBody date={date} friendId={friendId} onNavigate={onNavigate} onClose={onClose} />}
    </Sheet>
  )
}

function PreviewBody({
  date,
  friendId,
  onNavigate,
  onClose,
}: {
  date: E.ISODate
  friendId?: string
  onNavigate: (date: E.ISODate) => void
  onClose: () => void
}) {
  const { today, setSelectedDate, setTab, setPreviewDate, notify } = useApp()
  const info = E.getDayInfo(date)
  const strength = info.dayType === 'STRENGTH'
  return (
    <div className="space-y-4">
      <div className="flex items-stretch overflow-hidden rounded-full border-[3px] border-white bg-white shadow-[0_4px_0_0_rgba(146,108,30,0.25)]">
        <button
          type="button"
          aria-label="Previous day"
          disabled={date <= E.CHALLENGE_START}
          onClick={() => onNavigate(E.addDays(date, -1))}
          className="grid w-11 shrink-0 place-items-center bg-cream-deep text-ink disabled:opacity-30"
        >
          <ChevronLeft className="size-6" strokeWidth={3} />
        </button>
        <div className="min-w-0 flex-1 truncate px-2 py-2 text-center font-display text-[15px] font-semibold tracking-wide uppercase">
          Day {info.dayOfYear} •{' '}
          <span className={strength ? 'text-sky-ink' : 'text-mint-deep'}>{strength ? '💪 Strength Day' : '🏃 Cardio / Core Day'}</span>
        </div>
        <button
          type="button"
          aria-label="Next day"
          disabled={date >= E.CHALLENGE_END}
          onClick={() => onNavigate(E.addDays(date, 1))}
          className="grid w-11 shrink-0 place-items-center bg-cream-deep text-ink disabled:opacity-30"
        >
          <ChevronRight className="size-6" strokeWidth={3} />
        </button>
      </div>

      <DayBadges info={info} />
      <PreviewNotice date={date} />
      {friendId && <FriendDay friendId={friendId} date={date} />}
      <DayPlanner date={date} />

      <div className="flex flex-wrap justify-center gap-2 pt-1">
        <ChunkyButton
          tone="sky"
          size="sm"
          onClick={() => {
            setSelectedDate(date)
            setTab('today')
            onClose()
          }}
        >
          Open in Today
        </ChunkyButton>
        {date !== today && (
          <ChunkyButton
            tone="white"
            size="sm"
            onClick={() => {
              setPreviewDate(date)
              notify(`🧪 Previewing ${E.formatWeekdayDate(date)} as today`)
            }}
          >
            <FlaskConical className="size-4" /> Preview as today
          </ChunkyButton>
        )}
      </div>
    </div>
  )
}

/** What you can do with this day right now. Eliminated members get MyDayBanner's notice instead. */
function PreviewNotice({ date }: { date: E.ISODate }) {
  const { me, today, canLog, canPlan } = useApp()
  if (me.status !== 'ACTIVE') return null
  if (date < today) {
    return (
      <Notice tone="slate" icon={<span className="text-xl">📜</span>} title="Looking back">
        Past days are read-only.
      </Notice>
    )
  }
  if (canLog(date)) {
    return (
      <Notice tone="mint" icon={<span className="text-xl">⏱️</span>} title="It's today — this is live">
        Log it, finish it and tick your GC video right here before midnight (Asia/Manila).
      </Notice>
    )
  }
  if (canPlan(date)) {
    return (
      <Notice tone="sky" icon={<span className="text-xl">🔭</span>} title="Plan ahead">
        Tick your exercises and tap Save Partial Progress, or schedule a rest day — nothing is charged now. Finishing and the GC video
        check-in open on the day itself.
      </Notice>
    )
  }
  return (
    <Notice tone="slate" icon={<span className="text-xl">👀</span>} title="Preview only">
      This day can’t be planned right now.
    </Notice>
  )
}

/** The double-tapped friend's day, so their calendar colour still makes sense above your own plan. */
function FriendDay({ friendId, date }: { friendId: string; date: E.ISODate }) {
  const { snapshot, today } = useApp()
  const friend = snapshot.profiles.find((p) => p.id === friendId)
  if (!friend) return null
  const meta = BADGE_META[badgeFor(snapshot, friend, date, today)]
  const summary = summaryOfLog(findLogIn(snapshot, friend.id, date))
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border-2 border-line bg-white p-2.5">
      <Avatar profile={friend} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-display text-[15px] font-semibold">{`${friend.display_name}'s day`}</div>
        {summary && <div className="truncate text-xs font-bold text-ink-soft">{summary}</div>}
      </div>
      <Pill tone={meta.tone}>{meta.label}</Pill>
    </div>
  )
}
