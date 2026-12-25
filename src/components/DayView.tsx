import { ArrowLeft, ChevronLeft, ChevronRight, FlaskConical, HeartHandshake } from 'lucide-react'
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { badgeFor, findLogIn, rescueForTarget, summaryOfLog } from '../lib/selectors'
import type { DailyLog, Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { DayPlanner } from './DayPlanner'
import { VideoReasonCard } from './DayStatus'
import { GroupSwitcher } from './GroupSwitcher'
import { DayBadges } from './Header'
import { RescueBoard } from './RescueBoard'
import { RescueSheet } from './RescueSheet'
import { MonthSkipsChip } from './SkipBadges'
import { OtherGroupsCard } from './OtherGroupsCard'
import { ChunkyButton, Notice, Pill } from './ui'

/** "Cleared ✅ · 12 push-ups · GC video ✓": what a day holds, at a glance. */
function statusLine(log: DailyLog | undefined, hasChat: boolean): string {
  if (!log) return 'Nothing logged.'
  const summary = summaryOfLog(log)
  const work = summary ? ` · ${summary}` : ''
  const video = !hasChat || !E.isSettledStatus(log.status)
    ? ''
    : log.video_posted
      ? ' · GC video ✓'
      : log.missed_video_reason
        ? ' · video excused'
        : ' · no GC video'
  switch (log.status) {
    case 'CLEARED':
      return `Cleared ✅${work}${video}`
    case 'SPECIAL_CLEARED':
      return `Special Event cleared 🌟 +3${work}${video}`
    case 'SKIPPED':
      return `Rest day 😴${video}`
    case 'SAVED':
      return `Saved by friends 🤝${video}`
    case 'MISSED':
      return 'Missed ❌'
    default:
      return log.skip_planned ? 'Rest day scheduled 😴' : summary ? `In progress: ${summary}` : 'Nothing logged yet.'
  }
}

/** Today (live) / Plan ahead / Past day for your own day, or a read-only label on a friend's. */
function ModeBanner({ date, person, liveBanner }: { date: E.ISODate; person: Profile; liveBanner: boolean }) {
  const { snapshot, me, today, previewDate, canLog, canPlan, activeGroup } = useApp()
  const log = findLogIn(snapshot, person.id, date)
  const day = E.formatWeekdayDate(date)
  const status = statusLine(log, !!activeGroup)
  if (person.id !== me.id) {
    const meta = BADGE_META[badgeFor(snapshot, person, date, today)]
    return (
      <Notice
        tone="sun"
        icon={<Avatar profile={person} size="sm" />}
        title={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {`Viewing ${person.display_name}'s ${E.formatShortDate(date)}`}
            <Pill tone={meta.tone}>{meta.label}</Pill>
          </span>
        }
      >
        Read-only: this is {person.display_name}&apos;s log, so nothing here can change it. {status}
      </Notice>
    )
  }
  // Eliminated: DayBanner below carries the message.
  if (me.status !== 'ACTIVE') return null
  if (date < today) {
    return (
      <Notice tone="slate" icon={<span className="text-xl">📜</span>} title={`Past day · ${day}`}>
        Read-only. {status}
      </Notice>
    )
  }
  if (canLog(date)) {
    if (!liveBanner) return null
    return (
      <Notice tone="mint" icon={<span className="text-xl">⏱️</span>} title={`Today · ${day} — this is live`}>
        Log it{activeGroup ? ', finish it and tick your GC video' : ' and finish it'} right here before midnight (Asia/Manila).
      </Notice>
    )
  }
  if (canPlan(date)) {
    return (
      <Notice tone="sky" icon={<span className="text-xl">🔭</span>} title={`Plan ahead · ${day}`}>
        Tick your exercises and tap Save Partial Progress, or schedule a rest day — its skips are set aside until you cancel or the day closes. Finishing and the GC video
        check-in open on the day itself.
        {today < E.CHALLENGE_START && !previewDate && (
          <>
            {' '}
            Want to test everything today? Tap <b>🧪 Preview date</b> (top right).
          </>
        )}
      </Notice>
    )
  }
  return (
    <Notice tone="slate" icon={<span className="text-xl">👀</span>} title={`Preview only · ${day}`}>
      This day can’t be logged or planned right now.
    </Notice>
  )
}

/** SAVE <NAME>, under the same rule as the friend cards: their SOS day, Save a Friend unlocked, and it's today. */
function FriendSaveAction({ person, date }: { person: Profile; date: E.ISODate }) {
  const { snapshot, today, canLog } = useApp()
  const [open, setOpen] = useState(false)
  const eligible = badgeFor(snapshot, person, date, today) === 'SOS' && E.unlocksActive(date) && canLog(date)
  // A live rescue shows on the board below, with its own Save / Join button.
  if (!eligible || rescueForTarget(snapshot, person.id, date)) return null
  return (
    <>
      <ChunkyButton tone="coral" size="lg" className="w-full uppercase" onClick={() => setOpen(true)}>
        <HeartHandshake className="size-5" /> Save {person.display_name}
      </ChunkyButton>
      {open && <RescueSheet target={person} date={date} onClose={() => setOpen(false)} />}
    </>
  )
}

/** A month opened for the first time: its days arrive a moment later. */
export function DayLoading() {
  const { loadError, reload } = useApp()
  if (!loadError) {
    return (
      <p role="status" className="card animate-pulse p-8 text-center font-display font-semibold text-ink-soft">
        Loading this day…
      </p>
    )
  }
  return (
    <Notice tone="sos" title="Couldn't load this month">
      <p className="mb-2 break-words">{loadError}</p>
      <ChunkyButton tone="white" size="sm" onClick={() => void reload()}>
        Try again
      </ChunkyButton>
    </Notice>
  )
}

/**
 * One day, full page, exactly as the Today tab lays it out: the mode banner, the mission card with
 * its star bar, the 3-checkbox auto-balancer and steppers, Finish / GC video / Save Partial Progress,
 * the rest-day card and any rescue riding on that day. Shared by the Today tab and the Calendar's
 * Date View; another member's day (`selectedUserId`) is strictly read-only.
 */
export function DayView({
  dateStr,
  selectedUserId,
  liveBanner = true,
}: {
  dateStr: E.ISODate
  selectedUserId: string
  /** The Today tab's header already says "today": it hides the live banner. */
  liveBanner?: boolean
}) {
  const { snapshot, me, today, activeGroup, isLoaded } = useApp()
  const person = snapshot.profiles.find((p) => p.id === selectedUserId) ?? me
  const isMe = person.id === me.id
  // On the day itself, a GC video you forgot yesterday still needs its reason.
  const yesterday = E.addDays(today, -1)
  const yLog = activeGroup && isMe && dateStr === today && E.isInChallenge(yesterday) ? findLogIn(snapshot, me.id, yesterday) : undefined
  const yNeedsReason =
    !!yLog && E.videoNeedsReason({ date: yesterday, today, status: yLog.status, videoPosted: yLog.video_posted, reason: yLog.missed_video_reason })

  if (!isLoaded(dateStr)) return <DayLoading />
  return (
    <div className="space-y-6">
      <ModeBanner date={dateStr} person={person} liveBanner={liveBanner} />
      {!isMe && <FriendSaveAction person={person} date={dateStr} />}
      {yNeedsReason && yLog && <VideoReasonCard log={yLog} />}
      {isMe && <OtherGroupsCard date={dateStr} />}
      <DayPlanner date={dateStr} userId={person.id} />
      <RescueBoard date={dateStr} involving={person.id} />
    </div>
  )
}

/** The Calendar's full-page Date View: ← Calendar, a day-by-day stepper, then the day itself. */
export function CalendarDateView({ date }: { date: E.ISODate }) {
  const { snapshot, me, today, calendarPersonId, stepDateView, closeDateView, setSelectedDate, setTab, setPreviewDate, notify } = useApp()
  const info = E.getDayInfo(date)
  const strength = info.dayType === 'STRENGTH'
  const person = snapshot.profiles.find((p) => p.id === calendarPersonId) ?? me
  const isMe = person.id === me.id
  return (
    <div className="space-y-4">
      <GroupSwitcher />
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={closeDateView}
          className="btn-press inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-white py-1.5 pr-4 pl-3 font-display text-[15px] font-semibold shadow-[0_3px_0_0_var(--color-line)]"
        >
          <ArrowLeft className="size-4" strokeWidth={3} /> Calendar
        </button>
        <span className="truncate text-right text-sm font-extrabold text-ink-soft">
          {isMe ? '' : `${person.display_name} · `}
          {E.formatWeekdayDate(date)}, {E.CHALLENGE_YEAR}
        </span>
      </div>

      <div className="flex items-stretch overflow-hidden rounded-full border-[3px] border-white bg-white shadow-[0_4px_0_0_rgba(146,108,30,0.25)]">
        <button
          type="button"
          aria-label="Previous day"
          disabled={date <= E.CHALLENGE_START}
          onClick={() => stepDateView(E.addDays(date, -1))}
          className="grid w-11 shrink-0 place-items-center bg-cream-deep text-ink disabled:opacity-30"
        >
          <ChevronLeft className="size-6" strokeWidth={3} />
        </button>
        <div className="min-w-0 flex-1 truncate px-2 py-2 text-center font-display text-[15px] font-semibold tracking-wide uppercase sm:text-lg">
          Day {info.dayOfYear} ·{' '}
          <span className={strength ? 'text-sky-ink' : 'text-mint-deep'}>{strength ? '💪 Strength Day' : '🏃 Cardio / Core Day'}</span>
        </div>
        <button
          type="button"
          aria-label="Next day"
          disabled={date >= E.CHALLENGE_END}
          onClick={() => stepDateView(E.addDays(date, 1))}
          className="grid w-11 shrink-0 place-items-center bg-cream-deep text-ink disabled:opacity-30"
        >
          <ChevronRight className="size-6" strokeWidth={3} />
        </button>
      </div>
      <div className="relative -mt-5.5 flex justify-center">
        <MonthSkipsChip userId={person.id} date={date} />
      </div>

      <DayBadges info={info} />

      {/* Keyed per day and person, so typed-in reasons and open sheets never leak into the next day. */}
      <div className="pt-2">
        <DayView key={`${snapshot.groupId}|${person.id}|${date}`} dateStr={date} selectedUserId={person.id} />
      </div>

      <div className="flex flex-wrap justify-center gap-2 pt-2">
        {isMe && (
          <ChunkyButton
            tone="sky"
            size="sm"
            onClick={() => {
              setSelectedDate(date)
              setTab('today')
            }}
          >
            Open in Today
          </ChunkyButton>
        )}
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
