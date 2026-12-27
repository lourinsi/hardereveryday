import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { PersonPill } from './Avatar'
import { DayPlanButton } from './DayPlanSetting'
import { GroupSwitcher } from './GroupSwitcher'
import { MonthCalendar } from './MonthCalendar'
import { SectionTitle } from './ui'

const LEGEND: { label: string; swatch: string }[] = [
  { label: 'Cleared', swatch: 'bg-mint-pop' },
  { label: 'Special +3', swatch: 'bg-violet-400' },
  { label: 'Skipped', swatch: 'bg-slate-300' },
  { label: 'Scheduled skip 😴', swatch: 'bg-sky-wash border-2 border-dashed border-sky-pop' },
  { label: 'Its skip was pulled 🪝', swatch: 'bg-amber-wash border-2 border-dashed border-amber-pop' },
  { label: 'Helped', swatch: 'bg-sky-pop' },
  { label: 'Missed', swatch: 'bg-sos' },
  { label: `Boss Day 🔒 (${E.BOSS_SKIP_COST} skips)`, swatch: 'bg-white ring-2 ring-amber-pop' },
  { label: 'Day 100/200/300 🌟', swatch: 'bg-violet-100 ring-2 ring-violet-300' },
  ...(E.ENABLE_SEPT_GIFT ? [{ label: 'Sept 1 +3 gift 🎁', swatch: 'bg-mint-wash' }] : []),
]

export function CalendarTab() {
  const { snapshot, me, previewDate, calendarMonth: month, calendarPersonId: personId, setCalendarView, openDateView } = useApp()

  return (
    <div className="space-y-5">
      <SectionTitle icon="📅">2027 calendar</SectionTitle>
      <GroupSwitcher />
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {snapshot.profiles.map((p) => (
          <PersonPill key={p.id} person={p} label={p.id === me.id ? 'You' : undefined} active={personId === p.id} onClick={() => setCalendarView({ personId: p.id })} />
        ))}
      </div>

      {personId === me.id && (
        <div className="flex justify-center">
          <DayPlanButton />
        </div>
      )}

      <section className="card p-3 sm:p-4">
        <MonthCalendar personId={personId} month={month} onMonth={(m) => setCalendarView({ month: m })} onOpenDay={openDateView} />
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
