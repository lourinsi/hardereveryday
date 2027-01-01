import { CalendarDays, HeartHandshake } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { badgeFor, findLogIn, monthAllowance, monthSkips, reservedBreakdown, scheduledSkips } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { CommentText } from './DayComment'
import { DayResult } from './DayResult'
import { SavesUsed, StatusPills } from './PlayerBadges' // PICTURE/VIDEO OFF: VideoStreak
import { PerfectMonthNote, ScheduledSkipsButton } from './SkipBadges' // PICTURE/VIDEO OFF: VideoMonthNote
import { ChunkyButton, Pill, Sheet, Stat } from './ui'

/** Someone in the group: their day, their skips, their month so far, and the way to their calendar. Read-only. */
export function FriendSheet({ profile: p, date, onClose, onHelp }: { profile: Profile; date: E.ISODate; onClose: () => void; /** Left out where they can't be helped. */ onHelp?: () => void }) {
  const { snapshot, me, today, isLive, isLoaded, openPersonCalendar } = useApp()
  const isMe = p.id === me.id
  const month = E.MONTH_SHORT[E.parseISODate(date).monthIndex]
  const log = findLogIn(snapshot, p.id, date)
  const badge = BADGE_META[badgeFor(snapshot, p, date, today)]
  const workouts = snapshot.logs.filter((l) => l.user_id === p.id && E.yearMonthOf(l.log_date) === E.yearMonthOf(date) && E.isWorkoutDone(l.status)).length
  const planned = scheduledSkips(snapshot, p.id, today).filter((x) => !isLive(x.date)).length
  const note = [log?.grace_note, log?.note].filter(Boolean).join(' · ')
  return (
    <Sheet open onClose={onClose} title={isMe ? 'You' : p.display_name}>
      <div className="space-y-4">
        <section aria-label={E.formatWeekdayDate(date)} className="-mt-2 flex flex-col items-center gap-2 text-center">
          <span aria-hidden="true">
            <Avatar profile={p} size="lg" className="size-20! text-5xl!" />
          </span>
          <div className="text-sm font-extrabold text-ink-soft">{E.formatWeekdayDate(date)}</div>
          <div className="flex flex-wrap justify-center gap-1.5">
            <Pill tone={badge.tone}>{badge.label}</Pill>
            <StatusPills person={p} brief />
          </div>
          {E.owesDays(p.status) && p.grace_deadline_date && <p className="text-sm font-bold text-sos-ink">Until {E.formatCutoff(p.grace_deadline_date)}</p>}
          {E.isOut(p.status) && p.eliminated_reason && <p className="text-sm font-bold text-sos-ink">{p.eliminated_reason}</p>}
          <div className="font-display text-lg font-semibold empty:hidden">
            <DayResult person={p} date={date} words />
          </div>
          {note && <p className="text-sm font-semibold text-ink-soft">{note}</p>}
          {log?.comment && <CommentText text={'💬 ' + log.comment} className="w-full rounded-2xl bg-cream px-3 py-2 text-sm font-semibold" />}
        </section>

        {onHelp && (
          <ChunkyButton className="w-full" onClick={onHelp}>
            <HeartHandshake className="size-5" /> Help {p.display_name}
          </ChunkyButton>
        )}

        <section aria-label="Skips and help" className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <Stat icon="🪙" value={reservedBreakdown(snapshot, p.id, today).free} label="reserved" />
            <Stat icon="⏳" value={`${monthSkips(snapshot, p.id, date, today).free}/${monthAllowance(snapshot, p.id, date)}`} label={`${month} skips`} />
            {/* Mine are in the header, where they can be cancelled. */}
            {isMe || planned === 0 ? (
              <Stat icon="😴" value={planned} label="planned" />
            ) : (
              <ScheduledSkipsButton person={p} className="btn-press grid">
                <Stat icon="😴" value={planned} label="planned ›" tone="sky" />
              </ScheduledSkipsButton>
            )}
            {isLoaded(date) && <Stat icon="✅" value={workouts} label={`${month} workouts`} />}
            {/* PICTURE/VIDEO OFF: <VideoStreak person={p} /> */}
            <SavesUsed person={p} date={date} />
          </div>
          <PerfectMonthNote userId={p.id} date={date} />
          {/* PICTURE/VIDEO OFF: <VideoMonthNote userId={p.id} date={date} /> */}
        </section>

        <ChunkyButton
          tone="sky"
          className="w-full"
          onClick={() => {
            onClose()
            openPersonCalendar(p.id)
          }}
        >
          <CalendarDays className="size-5" /> {isMe ? 'Your' : `${p.display_name}’s`} calendar
        </ChunkyButton>
      </div>
    </Sheet>
  )
}
