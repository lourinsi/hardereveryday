import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { PersonPill } from './Avatar'
import { DayPlanButton } from './DayPlanSetting'
import { ExerciseEmoji } from './ExerciseEmoji'
import { GroupSwitcher } from './GroupSwitcher'
import { MonthCalendar } from './MonthCalendar'
import { Sheet } from './ui'

const COLORS: { label: string; swatch: string }[] = [
  { label: 'Today', swatch: 'bg-white border-2 border-coral' },
  { label: 'Cleared', swatch: 'bg-mint-pop' },
  { label: 'Skipped', swatch: 'bg-slate-300' },
  { label: 'Skip planned', swatch: 'bg-sky-wash border-2 border-dashed border-sky-pop' },
  { label: 'Helped by a friend', swatch: 'bg-sky-pop' },
  { label: 'Missed', swatch: 'bg-sos' },
  { label: `Boss Day, ${E.BOSS_SKIP_COST} skips`, swatch: 'bg-sun/65 border-2 border-amber-pop' },
  { label: `Special Event, +${E.SPECIAL_EVENT_BONUS} 🪙`, swatch: 'bg-violet-400' },
]

const MARKS: [icon: string, words: string][] = [
  ['💬', 'Comment'],
  ['🤝', 'Help planned'],
  ['⏰', 'Auto-skipped'],
  ['🪙', 'Missed, paid with a skip'],
  ['🪝', 'Skip moved to a missed day'],
]

/** What the days show, in words: a phone has nothing to hover with. */
function KeyButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="btn-press inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-white px-3 py-1.5 text-sm font-extrabold text-ink shadow-[0_3px_0_0_var(--color-line)]"
      >
        🎨 What’s what
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="🎨 What’s what">
        <div className="space-y-5">
          <ul className="grid grid-cols-3 gap-2 text-center text-xs leading-tight font-bold">
            {E.ALL_EXERCISES.map((d) => (
              <li key={d.key} className="flex flex-col items-center gap-1 rounded-2xl bg-cream px-1 py-2">
                <span aria-hidden="true">
                  <ExerciseEmoji kind={d.key} className="text-2xl" />
                </span>
                {d.label}
                {(d.key === 'distanceTenths' || d.key === 'plankSeconds') && <span className="text-ink-soft">{d.key === 'distanceTenths' ? 'km' : 'min:sec'}</span>}
              </li>
            ))}
          </ul>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm font-bold">
            {COLORS.map((c) => (
              <li key={c.label} className="flex items-center gap-2">
                <span className={cx('size-5 shrink-0 rounded-lg', c.swatch)} /> {c.label}
              </li>
            ))}
          </ul>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm font-bold">
            {MARKS.map(([icon, words]) => (
              <li key={icon} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-center">{icon}</span> {words}
              </li>
            ))}
          </ul>
        </div>
      </Sheet>
    </>
  )
}

export function CalendarTab() {
  const { snapshot, me, calendarMonth: month, calendarPersonId: personId, setCalendarView, openDateView } = useApp()
  return (
    <div className="space-y-4">
      <h2 className="sr-only">{E.CHALLENGE_YEAR} calendar</h2>
      <GroupSwitcher />
      {snapshot.profiles.length > 1 && (
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {snapshot.profiles.map((p) => (
            <PersonPill key={p.id} person={p} label={p.id === me.id ? 'You' : undefined} active={personId === p.id} onClick={() => setCalendarView({ personId: p.id })} />
          ))}
        </div>
      )}
      <section data-tour="calendar" className="card p-3 sm:p-4">
        <MonthCalendar quick personId={personId} month={month} onMonth={(m) => setCalendarView({ month: m })} onOpenDay={openDateView} />
      </section>
      <div className="flex flex-wrap justify-center gap-2">
        {personId === me.id && <DayPlanButton />}
        <KeyButton />
      </div>
    </div>
  )
}
