import { ChevronLeft, ChevronRight, Lock, VideoOff } from 'lucide-react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { findLogIn, firstDayOf, isInvolved, lacksVideo, missionIn, reservedBreakdown, scheduledSkips, summaryOfLog, unitsOfLog, valuesOfLog } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { dayMeta } from './badgeMeta'
import { DayLoading } from './DayLoading'
import { MonthSkipsStrip, PerfectMonthNote, ScheduledSkipsButton } from './SkipBadges'

const STATUS_STYLE: Partial<Record<E.LogStatus, string>> = {
  CLEARED: 'bg-mint-pop text-white border-mint-deep/30',
  SPECIAL_CLEARED: 'bg-violet-400 text-white border-violet-600/30',
  SKIPPED: 'bg-slate-300 text-slate-700 border-slate-400/40',
  SAVED: 'bg-sky-pop text-white border-sky-ink/30',
  MISSED: 'bg-sos text-white border-sos-ink/30',
}

const isPlannedSkip = (log?: DailyLog) => log?.status === 'PENDING' && log.skip_planned

/** Names that fit a phone's cell. Wider screens have room for the full ones. */
const SHORT_NAME: Partial<Record<E.ExerciseKey, string>> = { pushups: 'push', pullups: 'pull', squats: 'squat', jumps: 'jump' }

/** The exercises saved for a day, planned or done, its own kind first. */
function savedExercises(mission: E.Mission, log?: DailyLog) {
  const values = valuesOfLog(log)
  return mission.exercises.filter((d) => values[d.key] > 0).map((def) => ({ def, n: values[def.key] }))
}

/** What a day still open needs on top of what is saved: "5" push-ups' worth, "0.5km". */
function stillToAdd(mission: E.Mission, log?: DailyLog): string | null {
  if (log?.status !== 'PENDING') return null
  const units = E.finishNeed(mission, log.rescue_carry_units) - unitsOfLog(log)
  if (units <= 0) return null
  return mission.family === 'STRENGTH' ? E.formatPoints(units) : `${E.formatKmUnits(units)}km`
}

function cellIcon(info: E.DayInfo, mission: E.Mission, log?: DailyLog) {
  const meta = dayMeta(log)
  if (meta?.caption) return meta.icon
  if (log?.status === 'SPECIAL_CLEARED' || info.isSpecialEvent) return '🌟'
  if (info.isSeptGiftDay) return '🎁'
  const saved = savedExercises(mission, log).map((x) => x.def.family)
  const families = saved.length > 0 ? [...new Set(saved)] : [mission.family]
  return families.map((f) => (f === 'STRENGTH' ? '💪' : '🏃')).join('')
}

/** "10 squats", "1.5km", "1min plank", each on its own line. Push-ups on their own are just the number, like a day's target. */
function ExerciseLine({ def, n, alone }: { def: E.ExerciseDef; n: number; alone: boolean }) {
  if (def.key === 'distanceTenths') return <span>{n / 10}km</span>
  if (def.key === 'plankSeconds') return <span>{n % 60 === 0 ? `${n / 60}min` : E.formatPlank(n)} plank</span>
  if (def.key === 'pushups' && alone) return <span>{E.formatCount(n)}</span>
  return (
    <span>
      {E.formatCount(n)} <span className="sm:hidden">{SHORT_NAME[def.key]}</span>
      <span className="whitespace-nowrap max-sm:hidden">{n === 1 ? def.singular : def.plural}</span>
    </span>
  )
}

/** Under the icon: what happened instead of a workout, the workout saved for the day, or else its target ("10" push-ups, "1km"). */
function CellLabel({ mission, log }: { mission: E.Mission; log?: DailyLog }) {
  const caption = dayMeta(log)?.caption
  if (caption) return caption
  const saved = savedExercises(mission, log)
  if (saved.length === 0) return mission.family === 'STRENGTH' ? `${mission.target}` : `${mission.target / 10}km`
  const more = stillToAdd(mission, log)
  return (
    <>
      {saved.map(({ def, n }) => (
        <ExerciseLine key={def.key} def={def} n={n} alone={saved.length === 1} />
      ))}
      {more && <span className="opacity-60">+{more} left</span>}
    </>
  )
}

const CORNER = 'absolute top-0.5 flex flex-col items-center gap-0.5 text-[8px] leading-none sm:text-[10px]'

/** One tap opens the day. Today (or the Preview Date) keeps a coral border and dot. */
function DayCell({
  date,
  mission,
  log,
  isToday,
  isLive,
  isSelected,
  helpPlanned,
  hasChat,
  before,
  disabled,
  onOpen,
}: {
  date: E.ISODate
  /** The day as strength or cardio, whichever it is for them. */
  mission: E.Mission
  log?: DailyLog
  isToday: boolean
  /** The day has come: a skip on it isn't "scheduled" any more. */
  isLive: boolean
  isSelected: boolean
  helpPlanned: boolean
  /** Settled days need a group chat video. */
  hasChat: boolean
  /** From before they joined, with no workout on it: it doesn't count. */
  before: boolean
  disabled: boolean
  onOpen: () => void
}) {
  const info = E.getDayInfo(date)
  const planned = isPlannedSkip(log)
  const status = planned
    ? isLive
      ? STATUS_STYLE.SKIPPED
      : 'border-dashed border-sky-pop bg-sky-wash text-sky-ink'
    : log && log.status !== 'PENDING'
      ? STATUS_STYLE[log.status]
      : undefined
  const noVideo = hasChat && !!log && lacksVideo(log)
  /** The skip that was scheduled here had to pay for a missed day. */
  const pulled = log?.status === 'PENDING' && !log.skip_planned && log.pulled_for
  const summary = summaryOfLog(log)
  const more = summary && stillToAdd(mission, log)
  const words = [
    `${E.formatWeekdayDate(date)}, Day ${info.dayOfYear}`,
    isToday && 'today',
    isSelected && 'on screen',
    info.isBoss && 'boss day',
    info.isSpecialEvent && 'special event',
    before ? 'before joining' : !planned && ((!dayMeta(log)?.caption && summary) || E.targetText(mission.family, mission.target)),
    !before && !planned && more && `${more} left to add`,
    !before && log && (dayMeta(log, isLive)?.words ?? 'pending'),
    pulled && `its skip paid for ${E.formatShortDate(pulled)}`,
    noVideo && 'no video yet',
    helpPlanned && 'help planned',
    log?.comment && 'has a comment',
  ]
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onOpen}
      aria-current={isToday ? 'date' : undefined}
      aria-label={words.filter(Boolean).join(', ')}
      className={cx(
        // touch-manipulation: no tap delay or double-tap zoom on the grid; select-none: no highlighted numbers.
        'relative flex aspect-[4/5] w-full touch-manipulation self-stretch flex-col items-center justify-center gap-0.5 rounded-xl border-2 py-0.5 text-center transition-transform select-none enabled:hover:-translate-y-0.5 disabled:opacity-40 sm:aspect-square sm:rounded-2xl',
        status ??
          (info.isSpecialEvent
            ? 'border-violet-300 bg-violet-100'
            : info.isSeptGiftDay
              ? 'border-mint-pop/40 bg-mint-wash'
              : 'border-line bg-white'),
        before && 'border-dashed bg-transparent! opacity-45',
        pulled && 'border-dashed border-amber-pop bg-amber-wash',
        info.isBoss && 'ring-2 ring-amber-pop ring-offset-1 ring-offset-cream',
        isSelected && 'outline-3 outline-offset-1 outline-sky-pop',
        isToday && 'border-coral! after:absolute after:-bottom-1 after:h-1.5 after:w-1.5 after:rounded-full after:bg-coral',
      )}
    >
      <span className="font-display text-sm leading-none font-semibold sm:text-lg">{info.dayOfMonth}</span>
      <span className="text-[10px] leading-none sm:text-xs" aria-hidden="true">
        {before ? '·' : cellIcon(info, mission, log)}
      </span>
      <span className="flex flex-col items-center gap-px text-[8px] leading-none font-extrabold tracking-tight min-[350px]:text-[9px] sm:text-xs" aria-hidden="true">
        {before ? '–' : <CellLabel mission={mission} log={log} />}
      </span>
      {/* Down the sides, clear of the words at the bottom. */}
      <span className={cx(CORNER, 'left-0.5')} aria-hidden="true">
        {log?.comment && <span>💬</span>}
        {pulled && <span>🪝</span>}
        {noVideo && <VideoOff className="size-2.5 opacity-80 sm:size-3" strokeWidth={2.75} />}
      </span>
      <span className={cx(CORNER, 'right-0.5')} aria-hidden="true">
        {info.isBoss && <Lock className="size-2.5 text-amber-ink sm:size-3" />}
        {helpPlanned && <span>🤝</span>}
      </span>
    </button>
  )
}

/** One person's month: its skips, then every day's workout, rest or result. Shared by the Calendar tab and the day bar's popup. */
export function MonthCalendar({
  personId,
  month,
  selected,
  pickFrom,
  onMonth,
  onOpenDay,
}: {
  personId: string
  month: number
  /** The day already on screen behind the popup, outlined. */
  selected?: E.ISODate
  /** In a form that asks for a day: the earliest one to pick. */
  pickFrom?: E.ISODate
  onMonth: (month: number) => void
  onOpenDay: (date: E.ISODate) => void
}) {
  const { snapshot, me, today, activeGroup, isLive, isLoaded, loadError } = useApp()
  const weeks = E.monthGrid(month)
  const first = E.toISODate(2027, month, 1)
  const last = E.toISODate(2027, month, E.daysInMonth(2027, month))
  const monthLogs = snapshot.logs.filter((l) => l.user_id === personId && l.log_date >= first && l.log_date <= last)
  const count = (s: E.LogStatus) => monthLogs.filter((l) => l.status === s).length
  const loading = !isLoaded(first)
  const friend = personId === me.id ? null : snapshot.profiles.find((p) => p.id === personId)
  /** Later than the 1st only for whoever joined after Day 1. */
  const start = firstDayOf(friend ?? me)
  const helpDays = new Set(snapshot.rescues.filter((r) => r.status === 'OPEN' && r.accepted_at && isInvolved(r, personId)).map((r) => r.request_date))

  return (
    <>
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Previous month" disabled={month === 0} onClick={() => onMonth(month - 1)} className="grid size-10 place-items-center rounded-full bg-cream-deep disabled:opacity-30">
          <ChevronLeft className="size-6" strokeWidth={3} />
        </button>
        <div className="font-display text-2xl font-semibold tracking-wide uppercase">{E.MONTH_NAMES[month]}</div>
        <button type="button" aria-label="Next month" disabled={month === 11} onClick={() => onMonth(month + 1)} className="grid size-10 place-items-center rounded-full bg-cream-deep disabled:opacity-30">
          <ChevronRight className="size-6" strokeWidth={3} />
        </button>
      </div>
      {start > first && (
        <p className="mb-2 text-center text-xs font-extrabold text-sky-ink">
          👋 {friend ? `${friend.display_name}'s` : 'Your'} first day: {E.formatShortDate(start)}. The days before don&apos;t count
        </p>
      )}
      {start <= last && <MonthSkipsStrip userId={personId} month={month} ownerName={friend?.display_name} />}
      {/* My own are in the header, which the popup covers. */}
      {!friend && selected && (
        <p className="mt-2 text-center text-xs font-extrabold text-amber-ink">
          🪙 You have {reservedBreakdown(snapshot, me.id, today).free} reserved · 😴 {scheduledSkips(snapshot, me.id, today).filter((x) => !isLive(x.date)).length} scheduled
        </p>
      )}
      {friend && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs font-extrabold text-amber-ink">
          🪙 {friend.display_name} has {reservedBreakdown(snapshot, friend.id, today).free} reserved
          <ScheduledSkipsButton person={friend} />
        </div>
      )}
      <div className="mt-1.5">
        <PerfectMonthNote userId={personId} date={first} />
      </div>
      <div className="mt-2 mb-3 text-center text-xs font-extrabold">
        <div className="text-ink-soft">
          Starts at {E.targetText('STRENGTH', E.dayNumber(first))} or {E.targetText('CARDIO_CORE', E.dayNumber(first))} · +1 / +0.1 km a day
        </div>
        <div className="text-amber-ink">
          🔒 Boss Day {E.formatShortDate(last)}: target = Day {E.dayOfYear(last)}
        </div>
      </div>
      {loading && loadError && (
        <div className="mb-3">
          <DayLoading />
        </div>
      )}
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-extrabold tracking-wide text-ink-soft uppercase sm:gap-2">
        {E.WEEKDAY_SHORT.map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>
      <div aria-busy={loading} className={cx('mt-1 grid grid-cols-7 gap-1 sm:gap-2', loading && 'animate-pulse opacity-50')}>
        {weeks.flat().map((date, i) =>
          date ? (
            <DayCell
              key={date}
              date={date}
              mission={missionIn(snapshot, personId, date)}
              log={findLogIn(snapshot, personId, date)}
              isToday={date === today}
              isLive={isLive(date)}
              isSelected={date === selected}
              helpPlanned={helpDays.has(date)}
              hasChat={!!activeGroup}
              before={date < start && !E.isSettledStatus(findLogIn(snapshot, personId, date)?.status)}
              disabled={!!pickFrom && date < pickFrom}
              onOpen={() => onOpenDay(date)}
            />
          ) : (
            <div key={`pad-${i}`} />
          ),
        )}
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[11px] font-bold text-ink-soft">
        <span>✅ {count('CLEARED')}</span>
        <span>🌟 {count('SPECIAL_CLEARED')}</span>
        <span>😴 {count('SKIPPED')}</span>
        <span>🤝 {count('SAVED')}</span>
        <span>❌ {count('MISSED')}</span>
      </div>
      <p className="mt-2 text-center text-[11px] font-bold text-ink-soft">
        Each day shows the workout saved for it, or else its target: 💪 number = push-ups · 🏃 km = run/walk (or the same in other exercises) · 💬 comment · 🤝 help planned · ⏰ auto-skipped · 🪙 missed, paid for with a skip
        · 🪝 its skip went to a missed day, or the missed day it paid for{activeGroup && <> · <VideoOff className="inline size-3 align-[-2px]" strokeWidth={2.75} aria-hidden="true" /> no video yet</>}
      </p>
      <p className="mt-1 text-center text-xs font-extrabold text-sky-ink">
        👆 {pickFrom ? 'Tap the day you want' : 'Tap a day to open it'}
        {pickFrom ? '' : friend ? ` · ${friend.display_name}'s days open read-only` : ' · switch it between 💪 and 🏃, plan ahead, look back'}
      </p>
    </>
  )
}
