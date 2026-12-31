import { ChevronLeft, ChevronRight, Lock } from 'lucide-react' // PICTURE/VIDEO OFF: VideoOff
import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { capital } from '../lib/notifications'
import { findLogIn, firstDayOf, isInvolved, missionIn, reservedBreakdown, scheduledSkips, summaryOfLog, unitsOfLog, valuesOfLog } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { dayMeta } from './badgeMeta'
import { DayLoading } from './DayLoading'
import { ExerciseEmoji } from './ExerciseEmoji'
import { MonthSkipsStrip, PerfectMonthNote, ScheduledSkipsButton } from './SkipBadges' // PICTURE/VIDEO OFF: VideoMonthNote
import { Hint } from './ui'

const STATUS_STYLE: Partial<Record<E.LogStatus, string>> = {
  CLEARED: 'bg-mint-pop text-white border-mint-deep/30',
  SPECIAL_CLEARED: 'bg-violet-400 text-white border-violet-600/30',
  SKIPPED: 'bg-slate-300 text-slate-700 border-slate-400/40',
  SAVED: 'bg-sky-pop text-white border-sky-ink/30',
  MISSED: 'bg-sos text-white border-sos-ink/30',
}

/** The month's totals, under its days. */
const TOTALS: readonly { status: E.LogStatus; icon: string; words: string }[] = [
  { status: 'CLEARED', icon: '✅', words: 'Cleared' },
  { status: 'SPECIAL_CLEARED', icon: '🌟', words: 'Special Event cleared' },
  { status: 'SKIPPED', icon: '😴', words: 'Skipped' },
  { status: 'SAVED', icon: '🤝', words: 'Helped by a friend' },
  { status: 'MISSED', icon: '❌', words: 'Missed' },
]

const isPlannedSkip = (log?: DailyLog) => log?.status === 'PENDING' && log.skip_planned

/** The exercises saved for a day, planned or done, its own kind first. */
function savedExercises(mission: E.Mission, log?: DailyLog) {
  const values = valuesOfLog(log)
  return mission.exercises.filter((d) => values[d.key] > 0).map((def) => ({ def, n: values[def.key] }))
}

/** The units a day still open needs on top of what is saved. */
const unitsToAdd = (mission: E.Mission, log?: DailyLog) =>
  log?.status === 'PENDING' ? Math.max(0, E.finishNeed(mission, log.rescue_carry_units) - unitsOfLog(log)) : 0

/**
 * Under the date: a big emoji with its number, or a small one for each exercise of a mix. It's the workout saved for the
 * day, or else its target, or what happened instead. Hovering says it in words.
 */
function CellBody({ mission, log, live }: { mission: E.Mission; log?: DailyLog; live: boolean }) {
  const meta = dayMeta(log, live)
  if (meta?.caption) return <BigEmoji icon={meta.icon} text={meta.caption} hint={capital(meta.words)} />
  const saved = savedExercises(mission, log)
  const more = saved.length > 0 ? unitsToAdd(mission, log) : 0
  if (saved.length > 1 || more > 0) {
    return (
      <span className="flex flex-col gap-px text-[9px] leading-none @2xs:text-[10px] @lg:text-xs">
        {saved.map(({ def, n }) => (
          <Hint key={def.key} text={E.exerciseText(def, n)} className="flex items-center gap-px @lg:gap-0.5">
            <ExerciseEmoji kind={def.key} className="w-[1.3em] text-center text-[9px] @2xs:text-[11px] @lg:w-[1.4em] @lg:text-sm" />
            {E.formatExerciseValue(def.key, n)}
          </Hint>
        ))}
        {more > 0 && (
          <Hint text={`${E.formatUnits(mission.family, more)} left to add`} className="text-center text-[8px] opacity-70 @2xs:text-[9px] @lg:text-[10px]">
            +{mission.family === 'STRENGTH' ? E.formatPoints(more) : `${E.formatKmUnits(more)}km`} left
          </Hint>
        )}
      </span>
    )
  }
  const { def, n } = saved[0] ?? { def: mission.exercises[0], n: mission.target }
  return <BigEmoji icon={<ExerciseEmoji kind={def.key} />} text={E.formatExerciseValue(def.key, n)} hint={E.exerciseText(def, n)} />
}

function BigEmoji({ icon, text, hint }: { icon: ReactNode; text: string; hint: string }) {
  return (
    <Hint text={hint} className="flex flex-col items-center gap-0.5 text-[10px] leading-none @2xs:text-[11px] @lg:gap-1 @lg:text-[13px]">
      <span className="text-base leading-[1.15] @2xs:text-lg @lg:text-2xl">{icon}</span>
      {text}
    </Hint>
  )
}

/** A small icon in a corner of the day, and what it says. */
interface Mark {
  icon: ReactNode
  words: string
}

/** Marks go down the side, clear of the numbers at the bottom. */
function Corner({ marks, className }: { marks: readonly Mark[]; className: string }) {
  return (
    <span className={cx('absolute top-0.5 flex flex-col items-center gap-0.5 text-[8px] leading-none @lg:top-1 @lg:text-[11px]', className)} aria-hidden="true">
      {marks.map((m) => (
        <Hint key={m.words} text={capital(m.words)}>
          {m.icon}
        </Hint>
      ))}
    </span>
  )
}

/** One tap opens the day. Today (or the Preview Date) keeps a coral border and dot. */
function DayCell({
  date,
  mission,
  log,
  isToday,
  isLive,
  isSelected,
  helpPlanned,
  // PICTURE/VIDEO OFF: hasChat,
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
  // PICTURE/VIDEO OFF: settled days show whether they have their group chat picture/video.
  // hasChat: boolean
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
  // PICTURE/VIDEO OFF: const noVideo = hasChat && !!log && lacksVideo(log)
  /** The skip that was scheduled here had to pay for a missed day. */
  const pulled = log?.status === 'PENDING' && !log.skip_planned && log.pulled_for
  const left: Mark[] = []
  if (log?.comment) left.push({ icon: '💬', words: 'has a comment' })
  if (pulled) left.push({ icon: '🪝', words: `its skip paid for ${E.formatShortDate(pulled)}` })
  // PICTURE/VIDEO OFF: if (noVideo) left.push({ icon: <VideoOff className="size-2 opacity-80 @lg:size-3" strokeWidth={2.75} />, words: 'no picture/video yet' })
  const right: Mark[] = []
  if (info.isBoss) right.push({ icon: <Lock className="size-2 text-amber-ink @lg:size-3.5" strokeWidth={2.5} />, words: 'Boss Day' })
  if (info.isSpecialEvent) right.push({ icon: '🌟', words: 'Special Event' })
  if (info.isSeptGiftDay) right.push({ icon: '🎁', words: 'Sept 1 gift' })
  if (helpPlanned) right.push({ icon: '🤝', words: 'help planned' })
  const summary = summaryOfLog(log)
  const more = summary ? unitsToAdd(mission, log) : 0
  const words = [
    `${E.formatWeekdayDate(date)}, Day ${info.dayOfYear}`,
    isToday && 'today',
    isSelected && 'on screen',
    before ? 'before joining' : !planned && ((!dayMeta(log)?.caption && summary) || E.targetText(mission.family, mission.target)),
    !before && !planned && more > 0 && `${E.formatUnits(mission.family, more)} left to add`,
    !before && log && (dayMeta(log, isLive)?.words ?? 'pending'),
    ...[...right, ...left].map((m) => m.words),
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
        'relative flex aspect-[4/5] w-full touch-manipulation self-stretch flex-col items-center gap-0.5 rounded-xl border-2 py-0.5 text-center transition-transform select-none enabled:hover:-translate-y-0.5 disabled:opacity-40 sm:aspect-square sm:rounded-2xl @lg:pt-1',
        status ??
          (pulled
            ? 'border-dashed border-amber-pop bg-amber-wash text-ink-soft'
            : info.isBoss
              ? 'border-amber-pop bg-sun/65 text-amber-ink'
              : info.isSpecialEvent
                ? 'border-violet-300 bg-violet-100 text-ink-soft'
                : info.isSeptGiftDay
                  ? 'border-mint-pop/40 bg-mint-wash text-ink-soft'
                  : 'border-line bg-white text-ink-soft'),
        before && 'border-dashed bg-transparent! opacity-45',
        info.isBoss && status && 'ring-2 ring-amber-pop ring-offset-1 ring-offset-cream',
        isSelected && 'outline-3 outline-offset-1 outline-sky-pop',
        isToday && 'border-coral! after:absolute after:-bottom-1 after:h-1.5 after:w-1.5 after:rounded-full after:bg-coral',
      )}
    >
      <span className={cx('font-display text-xs leading-none font-semibold @2xs:text-sm @lg:text-lg', !status && 'text-ink')}>{info.dayOfMonth}</span>
      <span className="flex flex-1 items-center font-bold tracking-tight" aria-hidden="true">
        {before ? '–' : <CellBody mission={mission} log={log} live={isLive} />}
      </span>
      <Corner marks={left} className="left-0 @2xs:left-px @lg:left-1" />
      <Corner marks={right} className="right-0 @2xs:right-px @lg:right-1" />
    </button>
  )
}

/** "1 💪" in a line of text. */
function Amount({ kind, n }: { kind: E.ExerciseKey; n: number }) {
  return (
    <Hint text={E.exerciseText(E.exerciseDef(kind), n)} className="whitespace-nowrap">
      {E.formatExerciseValue(kind, n)} <ExerciseEmoji kind={kind} />
    </Hint>
  )
}

/** The exercises' emojis by name: a phone has nothing to hover with. */
function EmojiLegend() {
  return (
    <div className="mt-3 grid grid-cols-3 gap-x-2 gap-y-2 text-center text-[11px] leading-tight font-bold text-ink-soft @lg:grid-cols-6" aria-hidden="true">
      {E.ALL_EXERCISES.map((d) => (
        <span key={d.key} className="flex flex-col items-center gap-0.5">
          <ExerciseEmoji kind={d.key} className="text-lg" />
          {d.label}
          {(d.key === 'distanceTenths' || d.key === 'plankSeconds') && ` (${d.unitHint})`}
        </span>
      ))}
    </div>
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
  const { snapshot, me, today, isLive, isLoaded, loadError } = useApp()
  const weeks = E.monthGrid(month)
  const first = E.toISODate(2027, month, 1)
  const last = E.toISODate(2027, month, E.daysInMonth(2027, month))
  const monthLogs = snapshot.logs.filter((l) => l.user_id === personId && l.log_date >= first && l.log_date <= last)
  const count = (s: E.LogStatus) => monthLogs.filter((l) => l.status === s).length
  const loading = !isLoaded(first)
  const friend = personId === me.id ? null : snapshot.profiles.find((p) => p.id === personId)
  /** Later than the 1st only for whoever joined after Day 1. */
  const start = firstDayOf(friend ?? me)
  // PICTURE/VIDEO OFF (with activeGroup from useApp): the tip, on my own Calendar tab only: the popup is small. "Just me" has no group chat.
  // const videoTip = !friend && !selected && !!activeGroup
  const helpDays = new Set(snapshot.rescues.filter((r) => r.status === 'OPEN' && r.accepted_at && isInvolved(r, personId)).map((r) => r.request_date))

  return (
    // Its days are sized by the calendar's own width: in the popup they are smaller than in the tab, on the same screen.
    <div className="@container">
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
        {/* PICTURE/VIDEO OFF: <VideoMonthNote userId={personId} date={first} brief={videoTip} /> */}
      </div>
      {/* PICTURE/VIDEO OFF
      {videoTip && (
        <p className="mx-auto mt-2 w-fit rounded-2xl border-2 border-mint-pop/40 bg-mint-wash px-3 py-1.5 text-center text-xs font-extrabold text-balance text-mint-deep">
          💡 Send a picture/video to the group chat every day for a month, and get {E.VIDEO_MONTH_BONUS} free 🪙 reserved skip!
        </p>
      )}
      */}
      <div className="mt-2 mb-3 text-center text-xs font-extrabold">
        <div className="text-ink-soft">
          Starts at <Amount kind="pushups" n={E.dayNumber(first)} /> or <Amount kind="distanceTenths" n={E.dayNumber(first)} /> · +1 / +0.1 km a day
        </div>
        <div className="text-amber-ink">
          🔒 Boss Day {E.formatShortDate(last)}: target = {E.dayOfYear(last)}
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
              // PICTURE/VIDEO OFF: hasChat={!!activeGroup}
              before={date < start && !E.isSettledStatus(findLogIn(snapshot, personId, date)?.status)}
              disabled={!!pickFrom && date < pickFrom}
              onOpen={() => onOpenDay(date)}
            />
          ) : (
            <div key={`pad-${i}`} />
          ),
        )}
      </div>
      <EmojiLegend />
      <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[11px] font-bold text-ink-soft">
        {TOTALS.map((t) => (
          <Hint key={t.status} text={t.words}>
            {t.icon} {count(t.status)}
          </Hint>
        ))}
      </div>
      <p className="mt-2 text-center text-[11px] font-bold text-ink-soft">
        Each day shows the workout saved for it, or else its target · 💬 comment · 🤝 help planned · ⏰ auto-skipped · 🪙 missed, paid for with a skip · 🪝 its skip went to a missed day, or the missed day it paid for
        {/* PICTURE/VIDEO OFF: {activeGroup && <> · <VideoOff className="inline size-3 align-[-2px]" strokeWidth={2.75} aria-hidden="true" /> no picture/video yet</>} */}
      </p>
      <p className="mt-1 text-center text-xs font-extrabold text-sky-ink">
        👆 {pickFrom ? 'Tap the day you want' : 'Tap a day to open it'}
        {pickFrom ? '' : friend ? ` · ${friend.display_name}'s days open read-only` : ' · switch it between 💪 and 🏃, plan ahead, look back'}
      </p>
    </div>
  )
}
