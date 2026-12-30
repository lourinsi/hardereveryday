import { ArrowLeft, FlaskConical, HeartHandshake } from 'lucide-react'
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { badgeFor, canHelp, findLogIn, firstDayOf, isBeforeStart, isOpenLate, isWaiting, lateDays, owedDays, rescueForTarget, savableDay, summaryOfLog } from '../lib/selectors'
import type { DailyLog, Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META, dayMeta, dayWords } from './badgeMeta'
import { DayBar } from './DayBar'
import { DayComment } from './DayComment'
import { DayLoading } from './DayLoading'
import { DayPlanner } from './DayPlanner'
import { GroupSwitcher } from './GroupSwitcher'
import { DayBadges } from './Header'
import { MissedDays } from './MissedDays'
import { OtherGroupsCard } from './OtherGroupsCard'
import { RescueBoard } from './RescueBoard'
import { RescueSheet } from './RescueSheet'
import { SaveDayButton } from './SaveDay'
import { ScheduledSkipsButton } from './SkipBadges'
import { ChunkyButton, Notice, Pill } from './ui'

/** "Cleared ✅ · 12 push-ups · GC video ✓": what a day holds, at a glance. */
function statusLine(log: DailyLog | undefined, hasChat: boolean, today: E.ISODate, live: boolean): string {
  const meta = dayMeta(log)
  const summary = summaryOfLog(log)
  if (!log || !meta) return summary ? `In progress: ${summary}` : 'Nothing logged yet.'
  const video = hasChat && E.isSettledStatus(log.status) && !isOpenLate(log, today) && (log.video_posted ? 'GC video ✓' : 'no GC video')
  return [`${dayWords(log, live)} ${meta.icon}`, E.isWorkoutDone(log.status) && summary, video].filter(Boolean).join(' · ')
}

/** Today (live) / Plan ahead / Past day for your own day, or a read-only label on a friend's. */
function ModeBanner({ date, person, liveBanner }: { date: E.ISODate; person: Profile; liveBanner: boolean }) {
  const { snapshot, me, today, canLog, isLive, activeGroup } = useApp()
  const log = findLogIn(snapshot, person.id, date)
  const day = E.formatWeekdayDate(date)
  /** Nothing was due from them that day, unless they worked out anyway. */
  const before = isBeforeStart(person, date) && !E.isSettledStatus(log?.status)
  const start = E.formatWeekdayDate(firstDayOf(person))
  const status = before ? `Their first day in this group is ${start}.` : statusLine(log, !!activeGroup, today, isLive(date))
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
  if (before) {
    return date < today ? (
      <Notice tone="slate" icon={<span className="text-xl">👋</span>} title={`Before you joined · ${day}`}>
        You start{firstDayOf(me) > today ? '' : 'ed'} on {start}. The days before that don&apos;t count for you, so there is nothing to catch up on.
      </Notice>
    ) : (
      <Notice tone="sky" icon={<span className="text-xl">👋</span>} title={`Your first day is ${start}`}>
        Whoever joins from 9:00 PM on starts with the next day, which opens at midnight. This one is optional: leaving it costs you nothing.
      </Notice>
    )
  }
  if (date < today) {
    return (
      <Notice tone="slate" icon={<span className="text-xl">📜</span>} title={`Past day · ${day}`}>
        {owedDays(snapshot, me.id).includes(date)
          ? "It isn't lost yet, see below."
          : lateDays(snapshot, me.id, today).includes(date)
            ? 'You can still log it, see below.'
            : 'Read-only.'}{' '}
        {status}
      </Notice>
    )
  }
  // Eliminated: DayBanner below carries the message.
  if (E.isOut(me.status)) return null
  if (canLog(date)) {
    // The day that opened at midnight says so on the Today tab too.
    const early = date > today
    if (!liveBanner && !early) return null
    return (
      <Notice tone="mint" icon={<span className="text-xl">⏱️</span>} title={early ? `Open since midnight · ${day}` : `Today · ${day} — this is live`}>
        Log it{activeGroup ? ', finish it and tick your GC video' : ' and finish it'} right here before the day closes at{' '}
        {early ? E.formatCutoff(E.addDays(date, 1)) : E.CUTOFF} (Asia/Manila).
      </Notice>
    )
  }
  return (
    <Notice tone="sky" icon={<span className="text-xl">🔭</span>} title={`Plan ahead · ${day}`}>
      Tick your exercises, which are saved as you go, or schedule a rest day — its skips are set aside until you cancel or the day closes. Finishing and the GC video
      check-in open on the day itself.
    </Notice>
  )
}

/** HELP <NAME>, under the same rule as the friend cards: their day isn't done yet, today or later. Or save it, on the day after they missed it. */
function FriendHelpAction({ person, date }: { person: Profile; date: E.ISODate }) {
  const { snapshot, today, canPlan } = useApp()
  const [open, setOpen] = useState(false)
  if (savableDay(snapshot, person, today) === date && !rescueForTarget(snapshot, person.id, date)) {
    return (
      <div className="flex justify-center">
        <SaveDayButton person={person} />
      </div>
    )
  }
  const eligible = canHelp(snapshot, person, date, today) && canPlan(date)
  // A live request shows on the board below, with its own Help / Join button.
  if (!eligible || rescueForTarget(snapshot, person.id, date)) return null
  return (
    <>
      <ChunkyButton tone="coral" size="lg" className="w-full uppercase" onClick={() => setOpen(true)}>
        <HeartHandshake className="size-5" /> Help {person.display_name}
      </ChunkyButton>
      {open && <RescueSheet friend={person} date={date} onClose={() => setOpen(false)} />}
    </>
  )
}

/**
 * One day, full page, exactly as the Today tab lays it out: the mode banner, the mission card with
 * its star bar, the checkbox auto-balancer and steppers, Finish / GC video,
 * the rest-day card and any help on that day, then its comment. Shared by the Today tab and the Calendar's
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
  const { snapshot, me, today, isLoaded } = useApp()
  const person = snapshot.profiles.find((p) => p.id === selectedUserId) ?? me
  const isMe = person.id === me.id

  if (!isLoaded(dateStr)) return <DayLoading />
  const help = <RescueBoard date={dateStr} involving={person.id} />
  const offer = isMe ? rescueForTarget(snapshot, me.id, dateStr) : undefined
  const toAnswer = !!offer && isWaiting(offer)
  // Days that closed without my workout: on today's page, and on those days themselves.
  const sortOut = isMe && [E.clampToChallenge(today), ...owedDays(snapshot, me.id), ...lateDays(snapshot, me.id, today)].includes(dateStr)
  return (
    <div className="space-y-6">
      <ModeBanner date={dateStr} person={person} liveBanner={liveBanner} />
      {!isMe && (
        <div className="flex justify-center">
          <ScheduledSkipsButton person={person} className="px-4! py-1.5! text-sm!" />
        </div>
      )}
      {!isMe && <FriendHelpAction person={person} date={dateStr} />}
      {sortOut && <MissedDays />}
      {/* An offer that waits for my answer comes before the day itself. */}
      {toAnswer && help}
      {isMe && <OtherGroupsCard date={dateStr} />}
      <DayPlanner date={dateStr} userId={person.id} />
      <DayComment key={snapshot.groupId + person.id + dateStr} date={dateStr} person={person} />
      {!toAnswer && help}
    </div>
  )
}

/** The Calendar's full-page Date View: ← Calendar, a day-by-day stepper, then the day itself. */
export function CalendarDateView({ date }: { date: E.ISODate }) {
  const { snapshot, me, today, calendarPersonId, stepDateView, closeDateView, setSelectedDate, setTab, demo, notify } = useApp()
  const info = E.getDayInfo(date)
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

      <DayBar date={date} person={person} onChange={stepDateView}>
        Day {info.dayOfYear} ·
      </DayBar>

      <DayBadges info={info} />

      {/* Keyed per day and person, so typed-in notes and open sheets never leak into the next day. */}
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
        {demo && date !== today && (
          <ChunkyButton
            tone="white"
            size="sm"
            onClick={() => {
              demo.setToday(date)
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
