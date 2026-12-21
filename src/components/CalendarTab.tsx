import { ChevronLeft, ChevronRight, FlaskConical, Lock } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { findLogIn, myOpenClaims, nameOf, reservedUnitsOf, valuesOfLog } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { SkipCard } from './DayStatus'
import { WorkoutLogger } from './WorkoutLogger'
import { ChunkyButton, SectionTitle } from './ui'

const STATUS_STYLE: Partial<Record<E.LogStatus, string>> = {
  CLEARED: 'bg-mint-pop text-white border-mint-deep/30',
  FARMED_2X: 'bg-amber-pop text-amber-ink border-amber-ink/20',
  SKIPPED: 'bg-slate-300 text-slate-700 border-slate-400/40',
  SAVED: 'bg-violet-400 text-white border-violet-600/30',
  MISSED: 'bg-sos text-white border-sos-ink/30',
}

const LEGEND: { label: string; swatch: string }[] = [
  { label: 'Cleared', swatch: 'bg-mint-pop' },
  { label: '2× Farmed', swatch: 'bg-amber-pop' },
  { label: 'Skipped', swatch: 'bg-slate-300' },
  { label: 'Saved', swatch: 'bg-violet-400' },
  { label: 'Missed', swatch: 'bg-sos' },
  { label: 'Locked month-end', swatch: 'bg-white ring-2 ring-amber-pop' },
  { label: 'May 1 unlock 🔓', swatch: 'bg-sky-soft' },
  { label: 'Sept 1 +3 gift 🎁', swatch: 'bg-mint-wash' },
]

function DayCell({ date, log, selected, isToday, onPick }: { date: E.ISODate; log?: DailyLog; selected: boolean; isToday: boolean; onPick: () => void }) {
  const info = E.getDayInfo(date)
  const status = log && log.status !== 'PENDING' ? STATUS_STYLE[log.status] : undefined
  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={`${E.formatWeekdayDate(date)}${log?.skip_planned ? ', skip planned' : log ? `, ${log.status.toLowerCase()}` : ''}`}
      className={cx(
        'relative flex aspect-square flex-col items-center justify-center rounded-xl border-2 text-center transition-transform hover:-translate-y-0.5 sm:rounded-2xl',
        status ?? (info.isUnlockDay ? 'border-sky-pop/40 bg-sky-soft' : info.isSeptGiftDay ? 'border-mint-pop/40 bg-mint-wash' : 'border-line bg-white'),
        info.isLocked && 'ring-2 ring-amber-pop ring-offset-1 ring-offset-cream',
        selected && 'z-10 scale-105 shadow-[0_4px_0_0_var(--color-line-strong)] outline-3 outline-sky-pop',
        isToday && 'after:absolute after:-bottom-1 after:h-1.5 after:w-1.5 after:rounded-full after:bg-coral',
      )}
    >
      <span className="font-display text-sm leading-none font-semibold sm:text-lg">{info.dayOfMonth}</span>
      <span className="text-[10px] leading-none sm:text-xs" aria-hidden="true">
        {info.isUnlockDay ? '🔓' : info.isSeptGiftDay ? '🎁' : log?.skip_planned ? '😴' : log?.status === 'FARMED_2X' ? '⭐' : info.dayType === 'STRENGTH' ? '💪' : '🏃'}
      </span>
      {info.isLocked && <Lock className="absolute top-0.5 right-0.5 size-2.5 text-amber-ink sm:size-3" />}
    </button>
  )
}

function DayDetail({ date, personId }: { date: E.ISODate; personId: string }) {
  const { snapshot, me, setSelectedDate, setTab, setPreviewDate, today, realToday, canLog } = useApp()
  const info = E.getDayInfo(date)
  const log = findLogIn(snapshot, personId, date)
  const person = snapshot.profiles.find((p) => p.id === personId)
  const isMine = personId === me.id
  const canPlan = isMine && me.status === 'ACTIVE' && E.isInChallenge(date) && date >= today && date >= realToday
  const canEditWorkout = canPlan && (!log || log.status === 'PENDING' || E.isWorkoutDone(log.status))
  const claims = myOpenClaims(snapshot, me.id, date)
  const strength = info.dayType === 'STRENGTH'
  const targets = (m: number) =>
    strength
      ? [`${E.singleExerciseTarget(date, 'pushups', m)} push-ups`, `${E.singleExerciseTarget(date, 'pullups', m)} pull-ups`, `${E.singleExerciseTarget(date, 'squats', m)} squats`]
      : [E.formatKm(info.cardioTargetTenths * m), `${E.formatPlank(info.cardioTargetTenths * 6 * m)} plank`]
  return (
    <section className="card space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-display text-xl font-semibold">{E.formatWeekdayDate(date)}, 2027</div>
          <div className="text-sm font-bold text-ink-soft">
            Day {info.dayOfYear} · {strength ? '💪 Strength' : '🏃 Cardio / Core'} · month start {info.monthStart}
          </div>
        </div>
        {info.isLocked && (
          <span className="inline-flex items-center gap-1 rounded-xl border-2 border-amber-pop bg-amber-wash px-2 py-1 text-xs font-extrabold text-amber-ink">
            <Lock className="size-3.5" /> 2-skip lock
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-2xl bg-sky-wash p-3">
          <div className="text-xs font-extrabold tracking-wide text-sky-ink uppercase">1× target (any one)</div>
          <div className="font-display text-lg font-semibold">{targets(1).join(' · ')}</div>
        </div>
        <div className={cx('rounded-2xl p-3', info.unlocksActive ? 'bg-amber-wash' : 'bg-cream-deep opacity-70')}>
          <div className="text-xs font-extrabold tracking-wide text-amber-ink uppercase">2× farm {info.unlocksActive ? '' : '(from May 1)'}</div>
          <div className="font-display text-lg font-semibold">{targets(2).join(' · ')}</div>
        </div>
      </div>
      {info.isUnlockDay && <p className="text-sm font-bold text-sky-ink">🔓 Double-Load farming and Save a Friend unlock today.</p>}
      {info.isSeptGiftDay && <p className="text-sm font-bold text-mint-deep">🎁 Every active member gets +3 banked skips today.</p>}
      {person && (
        <div className="flex items-center gap-2 rounded-2xl border-2 border-line bg-cream p-2.5 text-sm font-bold">
          <Avatar profile={person} size="sm" />
          {log && log.status !== 'PENDING'
            ? `${log.status.replace('_2X', ' 2×').toLowerCase()} ${log.status === 'SKIPPED' ? '' : `· ${E.summarizeWorkout(log.day_type, valuesOfLog(log))}`}`
            : log?.skip_planned
              ? 'Skip planned · untick to cancel'
              : date > today
                ? 'Upcoming'
                : 'No final status'}
        </div>
      )}
      {canEditWorkout && (
        <div className="space-y-3">
          {date > realToday && (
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
            editable={canPlan}
            canFinish={canLog(date)}
          />
          {canPlan && (!log || log.status === 'PENDING') && <SkipCard date={date} />}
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

export function CalendarTab() {
  const { snapshot, me, selectedDate, today } = useApp()
  const [month, setMonth] = useState(() => E.parseISODate(selectedDate).monthIndex)
  const [picked, setPicked] = useState<E.ISODate>(selectedDate)
  const [personId, setPersonId] = useState(me.id)
  const weeks = E.monthGrid(month)
  const first = E.toISODate(2027, month, 1)
  const last = E.toISODate(2027, month, E.daysInMonth(2027, month))
  const monthLogs = snapshot.logs.filter((l) => l.user_id === personId && l.log_date >= first && l.log_date <= last)
  const count = (s: E.LogStatus) => monthLogs.filter((l) => l.status === s).length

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
              Starts at {15 + month * 5} · +1 a day · last 2 days locked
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
                onPick={() => setPicked(date)}
              />
            ) : (
              <div key={`pad-${i}`} />
            ),
          )}
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[11px] font-bold text-ink-soft">
          <span>✅ {count('CLEARED')}</span>
          <span>⭐ {count('FARMED_2X')}</span>
          <span>😴 {count('SKIPPED')}</span>
          <span>🤝 {count('SAVED')}</span>
          <span>❌ {count('MISSED')}</span>
        </div>
      </section>

      <div className="flex flex-wrap gap-x-3 gap-y-2">
        {LEGEND.map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-soft">
            <span className={cx('inline-block size-3.5 rounded-md', l.swatch)} /> {l.label}
          </span>
        ))}
      </div>

      <DayDetail date={picked} personId={personId} />
    </div>
  )
}
