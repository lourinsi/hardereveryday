import { ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { findLogIn } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { DayLoading } from './DayView'
import { GroupSwitcher } from './GroupSwitcher'
import { MonthSkipsStrip } from './SkipBadges'
import { SectionTitle } from './ui'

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
  { label: 'Scheduled skip 😴', swatch: 'bg-sky-wash border-2 border-dashed border-sky-pop' },
  { label: 'Saved', swatch: 'bg-sky-pop' },
  { label: 'Missed', swatch: 'bg-sos' },
  { label: `Boss Day 🔒 (${E.BOSS_SKIP_COST} skips)`, swatch: 'bg-white ring-2 ring-amber-pop' },
  { label: 'Day 100/200/300 🌟', swatch: 'bg-violet-100 ring-2 ring-violet-300' },
  { label: 'May 1 unlock 🔓', swatch: 'bg-sky-wash ring-2 ring-sky-pop/40' },
  ...(E.ENABLE_SEPT_GIFT ? [{ label: 'Sept 1 +3 gift 🎁', swatch: 'bg-mint-wash' }] : []),
]

const isPlannedSkip = (log?: DailyLog) => log?.status === 'PENDING' && log.skip_planned

function cellIcon(info: E.DayInfo, log?: DailyLog) {
  if (isPlannedSkip(log) || log?.status === 'SKIPPED') return '😴'
  if (log?.status === 'SAVED') return '🤝'
  if (log?.status === 'MISSED') return '❌'
  if (log?.status === 'SPECIAL_CLEARED' || info.isSpecialEvent) return '🌟'
  if (info.isUnlockDay) return '🔓'
  if (info.isSeptGiftDay) return '🎁'
  return info.dayType === 'STRENGTH' ? '💪' : '🏃'
}

/** Under the icon: the day's target ("10" push-ups, "1km"), or what happened instead of a workout. */
function cellLabel(date: E.ISODate, log?: DailyLog) {
  if (isPlannedSkip(log) || log?.status === 'SKIPPED') return 'Skip'
  if (log?.status === 'SAVED') return 'Saved'
  if (log?.status === 'MISSED') return 'Missed'
  const { family, target } = E.missionFor(date, log?.mode ?? 'REGULAR')
  return family === 'STRENGTH' ? `${target}` : `${target / 10}km`
}

/** One tap opens the day's full-page Date View. Today (or the Preview Date) keeps a coral border and dot. */
function DayCell({ date, log, isToday, onOpen }: { date: E.ISODate; log?: DailyLog; isToday: boolean; onOpen: () => void }) {
  const info = E.getDayInfo(date)
  const planned = isPlannedSkip(log)
  const status = planned
    ? 'border-dashed border-sky-pop bg-sky-wash text-sky-ink'
    : log && log.status !== 'PENDING'
      ? STATUS_STYLE[log.status]
      : undefined
  const mission = E.missionFor(date, log?.mode ?? 'REGULAR')
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={isToday ? 'date' : undefined}
      aria-label={`${E.formatWeekdayDate(date)}, Day ${info.dayOfYear}${isToday ? ', today' : ''}${info.isBoss ? ', boss day' : ''}${info.isSpecialEvent ? ', special event' : ''}${planned ? ', skip scheduled' : `, ${E.targetText(mission.family, mission.target)}`}${planned ? '' : log ? `, ${STATUS_WORD[log.status]}` : ''}`}
      className={cx(
        // touch-manipulation: no tap delay or double-tap zoom on the grid; select-none: no highlighted numbers.
        'relative flex aspect-[4/5] touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl border-2 text-center transition-transform select-none hover:-translate-y-0.5 sm:aspect-square sm:rounded-2xl',
        status ??
          (info.isSpecialEvent
            ? 'border-violet-300 bg-violet-100'
            : info.isUnlockDay
              ? 'border-sky-pop/40 bg-sky-wash'
              : info.isSeptGiftDay
                ? 'border-mint-pop/40 bg-mint-wash'
                : 'border-line bg-white'),
        info.isBoss && 'ring-2 ring-amber-pop ring-offset-1 ring-offset-cream',
        isToday && 'border-coral! after:absolute after:-bottom-1 after:h-1.5 after:w-1.5 after:rounded-full after:bg-coral',
      )}
    >
      <span className="font-display text-sm leading-none font-semibold sm:text-lg">{info.dayOfMonth}</span>
      <span className="text-[10px] leading-none sm:text-xs" aria-hidden="true">
        {cellIcon(info, log)}
      </span>
      <span className="text-[8px] leading-none font-extrabold tracking-tight whitespace-nowrap min-[350px]:text-[9px] sm:text-xs" aria-hidden="true">
        {cellLabel(date, log)}
      </span>
      {info.isBoss && <Lock className="absolute top-0.5 right-0.5 size-2.5 text-amber-ink sm:size-3" />}
    </button>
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
  const { snapshot, me, today, previewDate, calendarMonth: month, calendarPersonId: personId, setCalendarView, openDateView, isLoaded, loadError } = useApp()
  const weeks = E.monthGrid(month)
  const first = E.toISODate(2027, month, 1)
  const last = E.toISODate(2027, month, E.daysInMonth(2027, month))
  const monthLogs = snapshot.logs.filter((l) => l.user_id === personId && l.log_date >= first && l.log_date <= last)
  const count = (s: E.LogStatus) => monthLogs.filter((l) => l.status === s).length
  const loading = !isLoaded(first)
  const friend = personId === me.id ? null : snapshot.profiles.find((p) => p.id === personId)

  return (
    <div className="space-y-5">
      <SectionTitle icon="📅">2027 calendar</SectionTitle>
      <GroupSwitcher />
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {snapshot.profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setCalendarView({ personId: p.id })}
            aria-pressed={personId === p.id}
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
        <div className="flex items-center justify-between">
          <button type="button" aria-label="Previous month" disabled={month === 0} onClick={() => setCalendarView({ month: month - 1 })} className="grid size-10 place-items-center rounded-full bg-cream-deep disabled:opacity-30">
            <ChevronLeft className="size-6" strokeWidth={3} />
          </button>
          <div className="font-display text-2xl font-semibold tracking-wide uppercase">{E.MONTH_NAMES[month]}</div>
          <button type="button" aria-label="Next month" disabled={month === 11} onClick={() => setCalendarView({ month: month + 1 })} className="grid size-10 place-items-center rounded-full bg-cream-deep disabled:opacity-30">
            <ChevronRight className="size-6" strokeWidth={3} />
          </button>
        </div>
        <MonthSkipsStrip userId={personId} month={month} ownerName={friend?.display_name} />
        <div className="mt-2 mb-3 text-center text-xs font-extrabold">
          <div className="text-ink-soft">Starts at {monthStarts(month)} · +1 / +0.1 km a day</div>
          <div className="text-amber-ink">
            🔒 Boss Days {E.formatShortDate(E.addDays(last, -1))}–{E.daysInMonth(2027, month)}: target = Day {E.dayOfYear(last)}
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
                log={findLogIn(snapshot, personId, date)}
                isToday={date === today}
                onOpen={() => openDateView(date)}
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
        <p className="mt-2 text-center text-[11px] font-bold text-ink-soft">💪 number = push-ups · 🏃 km = run/walk (or the same in other exercises)</p>
        <p className="mt-1 text-center text-xs font-extrabold text-sky-ink">
          👆 Tap a day to open it{friend ? ` · ${friend.display_name}'s days open read-only` : ' · plan ahead, log today, look back'}
        </p>
      </section>

      <div className="flex flex-wrap gap-x-3 gap-y-2">
        {[{ label: previewDate ? 'Preview date' : 'Today', swatch: 'bg-white border-2 border-coral' }, ...LEGEND].map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-soft">
            <span className={cx('inline-block size-3.5 rounded-md', l.swatch)} /> {l.label}
          </span>
        ))}
      </div>
    </div>
  )
}
