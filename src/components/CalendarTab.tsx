import { ChevronLeft, ChevronRight, FlaskConical, Lock, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { findLogIn, myOpenClaims, nameOf, reservedUnitsOf, summaryOfLog } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { DayPreviewSheet } from './DayPreviewSheet'
import { SkipCard } from './DayStatus'
import { WorkoutLogger } from './WorkoutLogger'
import { ChunkyButton, SectionTitle } from './ui'

const STATUS_STYLE: Partial<Record<E.LogStatus, string>> = {
  CLEARED: 'bg-mint-pop text-white border-mint-deep/30',
  SPECIAL_CLEARED: 'bg-violet-400 text-white border-violet-600/30',
  SKIPPED: 'bg-slate-300 text-slate-700 border-slate-400/40',
  SAVED: 'bg-sky-pop text-white border-sky-ink/30',
  MISSED: 'bg-sos text-white border-sos-ink/30',
}

const STATUS_WORD: Record<E.LogStatus, string> = {
  PENDING: 'pending',
  CLEARED: 'cleared',
  SPECIAL_CLEARED: 'Special Event cleared (+3)',
  SKIPPED: 'rest day',
  SAVED: 'saved by friends',
  MISSED: 'missed',
}

const LEGEND: { label: string; swatch: string }[] = [
  { label: 'Cleared', swatch: 'bg-mint-pop' },
  { label: 'Special +3', swatch: 'bg-violet-400' },
  { label: 'Skipped', swatch: 'bg-slate-300' },
  { label: 'Saved', swatch: 'bg-sky-pop' },
  { label: 'Missed', swatch: 'bg-sos' },
  { label: `Boss Day 🔒 (${E.BOSS_SKIP_COST} skips)`, swatch: 'bg-white ring-2 ring-amber-pop' },
  { label: 'Day 100/200/300 🌟', swatch: 'bg-violet-100 ring-2 ring-violet-300' },
  { label: 'May 1 unlock 🔓', swatch: 'bg-sky-wash ring-2 ring-sky-pop/40' },
  ...(E.ENABLE_SEPT_GIFT ? [{ label: 'Sept 1 +3 gift 🎁', swatch: 'bg-mint-wash' }] : []),
]

function cellIcon(info: E.DayInfo, log?: DailyLog) {
  if (log?.status === 'SPECIAL_CLEARED' || info.isSpecialEvent) return '🌟'
  if (info.isUnlockDay) return '🔓'
  if (info.isSeptGiftDay) return '🎁'
  if (log?.skip_planned) return '😴'
  return info.dayType === 'STRENGTH' ? '💪' : '🏃'
}

/** Two taps on the same day within this window open its preview — touch browsers don't reliably fire dblclick. */
const DOUBLE_TAP_MS = 450

function DayCell({
  date,
  log,
  selected,
  isToday,
  onTap,
  onOpen,
}: {
  date: E.ISODate
  log?: DailyLog
  selected: boolean
  isToday: boolean
  onTap: (at: number) => void
  onOpen: () => void
}) {
  const info = E.getDayInfo(date)
  const status = log && log.status !== 'PENDING' ? STATUS_STYLE[log.status] : undefined
  return (
    <button
      type="button"
      onClick={(e) => onTap(e.timeStamp)}
      // Mouse double-clicks slower than DOUBLE_TAP_MS (OS setting) still open it.
      onDoubleClick={onOpen}
      aria-label={`${E.formatWeekdayDate(date)}, Day ${info.dayOfYear}${info.isBoss ? ', boss day' : ''}${info.isSpecialEvent ? ', special event' : ''}${log?.skip_planned ? ', skip planned' : log ? `, ${STATUS_WORD[log.status]}` : ''}`}
      className={cx(
        // touch-manipulation: a double-tap must not zoom the page; select-none: nor highlight the number.
        'relative flex aspect-square touch-manipulation flex-col items-center justify-center rounded-xl border-2 text-center transition-transform select-none hover:-translate-y-0.5 sm:rounded-2xl',
        status ??
          (info.isSpecialEvent
            ? 'border-violet-300 bg-violet-100'
            : info.isUnlockDay
              ? 'border-sky-pop/40 bg-sky-wash'
              : info.isSeptGiftDay
                ? 'border-mint-pop/40 bg-mint-wash'
                : 'border-line bg-white'),
        info.isBoss && 'ring-2 ring-amber-pop ring-offset-1 ring-offset-cream',
        selected && 'z-10 scale-105 shadow-[0_4px_0_0_var(--color-line-strong)] outline-3 outline-sky-pop',
        isToday && 'after:absolute after:-bottom-1 after:h-1.5 after:w-1.5 after:rounded-full after:bg-coral',
      )}
    >
      <span className="font-display text-sm leading-none font-semibold sm:text-lg">{info.dayOfMonth}</span>
      <span className="text-[10px] leading-none sm:text-xs" aria-hidden="true">
        {cellIcon(info, log)}
      </span>
      {info.isBoss && <Lock className="absolute top-0.5 right-0.5 size-2.5 text-amber-ink sm:size-3" />}
    </button>
  )
}

function TargetBox({ title, tone, lines }: { title: string; tone: string; lines: string[] }) {
  return (
    <div className={cx('rounded-2xl p-3', tone)}>
      <div className="text-xs font-extrabold tracking-wide uppercase">{title}</div>
      <div className="font-display text-lg leading-snug font-semibold text-ink">{lines.join(' · ')}</div>
    </div>
  )
}

function DayDetail({ date, personId }: { date: E.ISODate; personId: string }) {
  const { snapshot, me, setSelectedDate, setTab, setPreviewDate, canLog, canPlan } = useApp()
  const info = E.getDayInfo(date)
  const regular = E.missionFor(date)
  const log = findLogIn(snapshot, personId, date)
  const person = snapshot.profiles.find((p) => p.id === personId)
  const isMine = personId === me.id
  const plannable = isMine && canPlan(date)
  const canEditWorkout = plannable && (!log || log.status === 'PENDING' || E.isWorkoutDone(log.status))
  const claims = myOpenClaims(snapshot, me.id, date)
  const strength = info.dayType === 'STRENGTH'
  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-display text-xl font-semibold">{E.formatWeekdayDate(date)}, 2027</div>
          <div className="text-sm font-bold text-ink-soft">
            Day {info.dayOfYear} · {strength ? '💪 Strength (odd day)' : '🏃 Cardio / Core (even day)'}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {info.isBoss && (
            <span className="inline-flex items-center gap-1 rounded-xl border-2 border-amber-pop bg-amber-wash px-2 py-1 text-xs font-extrabold text-amber-ink">
              <Lock className="size-3.5" /> Boss Day · {E.BOSS_SKIP_COST} skips
            </span>
          )}
          {info.isSpecialEvent && (
            <span className="inline-flex items-center gap-1 rounded-xl border-2 border-violet-300 bg-violet-50 px-2 py-1 text-xs font-extrabold text-violet-700">
              <Sparkles className="size-3.5" /> Special Event · +3
            </span>
          )}
        </div>
      </div>
      <div className="grid gap-2">
        <TargetBox
          title={info.isBoss ? `🔒 Boss target = Day ${info.doyOfMonthEnd} (any one)` : 'Target (any one)'}
          tone="bg-sky-wash text-sky-ink"
          lines={E.missionEquivalents(regular)}
        />
        {info.isSpecialEvent && (
          <TargetBox
            title="⭐ Special Event option · +3 reserved skips (any strength mix)"
            tone="bg-violet-50 text-violet-700 ring-2 ring-violet-200"
            lines={E.missionEquivalents(E.missionFor(date, 'SPECIAL_EVENT'))}
          />
        )}
      </div>
      {info.isUnlockDay && <p className="text-sm font-bold text-sky-ink">🔓 Save a Friend unlocks today.</p>}
      {info.isSeptGiftDay && <p className="text-sm font-bold text-mint-deep">🎁 Every active member gets +3 reserved skips today.</p>}
      {person && (
        <div className="flex items-center gap-2 rounded-2xl border-2 border-line bg-cream p-2.5 text-sm font-bold">
          <Avatar profile={person} size="sm" />
          <span className="min-w-0">
            {log && log.status !== 'PENDING'
              ? `${STATUS_WORD[log.status]}${E.isWorkoutDone(log.status) ? ` · ${summaryOfLog(log)}` : ''}`
              : log?.skip_planned
                ? 'Skip planned · untick to cancel'
                : log && summaryOfLog(log)
                  ? `In progress${log.mode === 'SPECIAL_EVENT' ? ' (Special Event)' : ''}: ${summaryOfLog(log)}`
                  : 'Nothing logged'}
          </span>
        </div>
      )}
      {canEditWorkout && (
        <div className="space-y-3">
          {!canLog(date) && (
            <p className="rounded-xl bg-sky-wash px-3 py-2 text-sm font-bold text-sky-ink">
              Plan your workout now. Saved progress stays unfinished until the day itself; finishing and video check-in are only available that day.
            </p>
          )}
          <WorkoutLogger
            key={`${date}|${canLog(date)}`}
            info={info}
            log={log}
            reservedUnits={reservedUnitsOf(snapshot, me.id, date)}
            carryNames={claims.map((claim) => nameOf(snapshot, claim.target_user_id))}
            editable={plannable}
            canFinish={canLog(date)}
          />
          {(!log || log.status === 'PENDING') && <SkipCard date={date} />}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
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
        <ChunkyButton tone="white" size="sm" onClick={() => setPreviewDate(date)}>
          <FlaskConical className="size-4" /> Preview as today
        </ChunkyButton>
      </div>
    </section>
  )
}

/** "Starts at 12 push-ups & 1.0 km" — the month's first strength and cardio targets. */
function monthStarts(month: number) {
  const first = E.toISODate(2027, month, 1)
  const second = E.addDays(first, 1)
  const [s, c] = E.dayTypeOf(first) === 'STRENGTH' ? [first, second] : [second, first]
  return `${E.targetText('STRENGTH', E.regularTarget(s))} & ${E.formatKm(E.regularTarget(c))}`
}

export function CalendarTab() {
  const { snapshot, me, selectedDate, today } = useApp()
  const [month, setMonth] = useState(() => E.parseISODate(selectedDate).monthIndex)
  const [picked, setPicked] = useState<E.ISODate>(selectedDate)
  const [personId, setPersonId] = useState(me.id)
  const [previewing, setPreviewing] = useState<E.ISODate | null>(null)
  const lastTap = useRef<{ date: E.ISODate; at: number } | null>(null)
  const weeks = E.monthGrid(month)
  const first = E.toISODate(2027, month, 1)
  const last = E.toISODate(2027, month, E.daysInMonth(2027, month))
  const monthLogs = snapshot.logs.filter((l) => l.user_id === personId && l.log_date >= first && l.log_date <= last)
  const count = (s: E.LogStatus) => monthLogs.filter((l) => l.status === s).length

  /** Open (or step) the day preview; the grid behind follows it, even across months. */
  const openPreview = (date: E.ISODate) => {
    lastTap.current = null
    setPicked(date)
    setMonth(E.parseISODate(date).monthIndex)
    setPreviewing(date)
  }
  const tapDay = (date: E.ISODate, at: number) => {
    const last = lastTap.current
    if (last?.date === date && at - last.at <= DOUBLE_TAP_MS) {
      openPreview(date)
    } else {
      lastTap.current = { date, at }
      setPicked(date)
    }
  }

  return (
    <div className="space-y-5">
      <SectionTitle icon="📅">2027 calendar</SectionTitle>
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {snapshot.profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPersonId(p.id)}
            className={cx(
              'btn-press flex shrink-0 items-center gap-1.5 rounded-full border-2 py-1 pr-3 pl-1 text-sm font-extrabold shadow-[0_3px_0_0_var(--color-line)]',
              personId === p.id ? 'border-sky-pop bg-sky-wash text-sky-ink' : 'border-line bg-white',
            )}
          >
            <Avatar profile={p} size="sm" className="size-7! text-sm!" />
            {p.id === me.id ? 'You' : p.display_name}
          </button>
        ))}
      </div>

      <section className="card p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between">
          <button type="button" aria-label="Previous month" disabled={month === 0} onClick={() => setMonth(month - 1)} className="grid size-10 place-items-center rounded-full bg-cream-deep disabled:opacity-30">
            <ChevronLeft className="size-6" strokeWidth={3} />
          </button>
          <div className="text-center">
            <div className="font-display text-2xl font-semibold tracking-wide uppercase">{E.MONTH_NAMES[month]}</div>
            <div className="text-xs font-extrabold text-ink-soft">
              Starts at {monthStarts(month)} · +1 / +0.1 km a day
            </div>
            <div className="text-xs font-extrabold text-amber-ink">
              🔒 Boss Days {E.formatShortDate(E.addDays(last, -1))}–{E.daysInMonth(2027, month)}: target = Day {E.dayOfYear(last)}
            </div>
          </div>
          <button type="button" aria-label="Next month" disabled={month === 11} onClick={() => setMonth(month + 1)} className="grid size-10 place-items-center rounded-full bg-cream-deep disabled:opacity-30">
            <ChevronRight className="size-6" strokeWidth={3} />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-extrabold tracking-wide text-ink-soft uppercase sm:gap-2">
          {E.WEEKDAY_SHORT.map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-2">
          {weeks.flat().map((date, i) =>
            date ? (
              <DayCell
                key={date}
                date={date}
                log={findLogIn(snapshot, personId, date)}
                selected={date === picked}
                isToday={date === today}
                onTap={(at) => tapDay(date, at)}
                onOpen={() => openPreview(date)}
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
        <p className="mt-2 text-center text-xs font-extrabold text-sky-ink">
          👆 <span className="pointer-fine:hidden">Double-tap</span>
          <span className="hidden pointer-fine:inline">Double-click</span> a day to preview &amp; plan it
        </p>
      </section>

      <div className="flex flex-wrap gap-x-3 gap-y-2">
        {LEGEND.map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-soft">
            <span className={cx('inline-block size-3.5 rounded-md', l.swatch)} /> {l.label}
          </span>
        ))}
      </div>

      <DayDetail date={picked} personId={personId} />

      <DayPreviewSheet
        date={previewing}
        friendId={personId === me.id ? undefined : personId}
        onNavigate={openPreview}
        onClose={() => setPreviewing(null)}
      />
    </div>
  )
}
