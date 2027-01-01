import { ArrowLeft, FlaskConical, HeartHandshake } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { badgeFor, canHelp, findLogIn, firstDayOf, isBeforeStart, groupNames, isWaiting, lateDays, owedDays, playingIn, rescueForTarget, savableDay } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { DayBar } from './DayBar'
import { DayComment } from './DayComment'
import { DayLoading } from './DayLoading'
import { DayPlanner } from './DayPlanner'
import { GroupSwitcher } from './GroupSwitcher'
import { DayBadges } from './Header'
import { MissedDays } from './MissedDays'
import { RescueBoard } from './RescueBoard'
import { RescueSheet } from './RescueSheet'
import { SaveDayButton } from './SaveDay'
import { ScheduledSkipsButton } from './SkipBadges'
import { ChunkyButton, Notice, Pill } from './ui'

/** Whose day it is, when it isn't mine, and what there is to know about it that its cards don't show. */
function ModeBanner({ date, person }: { date: E.ISODate; person: Profile }) {
  const { snapshot, me, today, canLog } = useApp()
  const isMe = person.id === me.id
  const log = findLogIn(snapshot, person.id, date)
  const start = E.formatWeekdayDate(firstDayOf(person))
  /** Nothing was due from them that day, unless they worked out anyway. */
  const before = isBeforeStart(person, date) && !E.isSettledStatus(log?.status)
  if (!isMe) {
    const meta = BADGE_META[badgeFor(snapshot, person, date, today)]
    return (
      <div className="card flex items-center gap-3 px-3 py-2">
        <Avatar profile={person} size="sm" />
        <span className="min-w-0 flex-1 truncate font-display text-lg font-semibold">{person.display_name}</span>
        {before ? <span className="text-sm font-bold text-ink-soft">👋 Starts {start}</span> : <Pill tone={meta.tone}>{meta.label}</Pill>}
      </div>
    )
  }
  if (before) {
    return (
      <Notice tone="sky" icon={<span className="text-xl">👋</span>} title={`You start${firstDayOf(me) > today ? '' : 'ed'} on ${start}`}>
        {date < today ? 'This day doesn’t count for you.' : 'This one is optional.'}
      </Notice>
    )
  }
  // The day that opened at midnight, before the one of today has closed.
  if (date > today && canLog(date)) {
    return (
      <p className="text-center text-sm font-bold text-mint-deep">
        🌙 Open since midnight, until {E.formatCutoff(E.addDays(date, 1))}
      </p>
    )
  }
  return null
}

/** Out of the group on screen, and playing on in others. */
function OutHere({ date }: { date: E.ISODate }) {
  const { snapshot, me, activeGroup } = useApp()
  const here = snapshot.profiles.find((p) => p.id === me.id)
  if (!activeGroup || !here || !E.isOut(here.status) || E.isOut(me.status) || (here.eliminated_date ?? '') > date) return null
  return (
    <p className="rounded-2xl bg-sos-wash px-4 py-2 text-center text-sm font-extrabold text-sos-ink">
      🍕 Out of {activeGroup.name}, still in {groupNames(snapshot, playingIn(snapshot, me.id))}
    </p>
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
 * One day, full page, exactly as the Today tab lays it out: the mission card with its star bar, the exercises, Finish,
 * the ways to rest and any help on that day, then its comment. Shared by the Today tab and the Calendar's
 * Date View; another member's day (`selectedUserId`) is strictly read-only.
 */
export function DayView({ dateStr, selectedUserId }: { dateStr: E.ISODate; selectedUserId: string }) {
  const { snapshot, me, today, isLoaded } = useApp()
  // Me: as I am in all my groups together.
  const person = selectedUserId === me.id ? me : (snapshot.profiles.find((p) => p.id === selectedUserId) ?? me)
  const isMe = person.id === me.id

  if (!isLoaded(dateStr)) return <DayLoading />
  const help = <RescueBoard date={dateStr} involving={person.id} />
  const offer = isMe ? rescueForTarget(snapshot, me.id, dateStr) : undefined
  const toAnswer = !!offer && isWaiting(offer)
  // Days that closed without my workout: on today's page, and on those days themselves.
  const sortOut = isMe && [E.clampToChallenge(today), ...owedDays(snapshot, me.id), ...lateDays(snapshot, me.id, today)].includes(dateStr)
  return (
    <div className="space-y-5">
      {isMe && <OutHere date={dateStr} />}
      <ModeBanner date={dateStr} person={person} />
      {!isMe && (
        <div className="flex justify-center">
          <ScheduledSkipsButton person={person} className="px-4! py-1.5! text-sm!" />
        </div>
      )}
      {!isMe && <FriendHelpAction person={person} date={dateStr} />}
      {sortOut && <MissedDays />}
      {/* An offer that waits for my answer comes before the day itself. */}
      {toAnswer && help}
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
  const person = calendarPersonId === me.id ? me : (snapshot.profiles.find((p) => p.id === calendarPersonId) ?? me)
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
        <span
          className={cx(
            'rounded-full border-2 border-white px-4 py-1 font-display text-lg font-bold whitespace-nowrap shadow-[0_3px_0_0_var(--color-line-strong)]',
            info.isSpecialEvent ? 'bg-violet-400 text-white' : 'bg-sun text-ink',
          )}
        >
          DAY {info.dayOfYear}
        </span>
      </div>

      <DayBar date={date} person={person} onChange={stepDateView} />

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
