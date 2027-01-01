import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { dayTypeIn, findLogIn } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { MonthCalendar } from './MonthCalendar'
import { MonthSkipsChip } from './SkipBadges'
import { Sheet } from './ui'

/** The month around the day on screen, over the page. Picking a day shows it and closes this. */
function CalendarPopup({ date, person, pickFrom, onPick, onClose }: { date: E.ISODate; person: Profile; pickFrom?: E.ISODate; onPick: (date: E.ISODate) => void; onClose: () => void }) {
  const { me, setPopupMonth } = useApp()
  const [month, setMonth] = useState(E.parseISODate(date).monthIndex)
  useEffect(() => {
    setPopupMonth(month)
    return () => setPopupMonth(null)
  }, [month, setPopupMonth])
  return (
    <Sheet open onClose={onClose} title={`📅 ${person.id === me.id ? 'Your' : `${person.display_name}'s`} calendar`}>
      <MonthCalendar
        personId={person.id}
        month={month}
        selected={date}
        pickFrom={pickFrom}
        onMonth={setMonth}
        onOpenDay={(d) => {
          onClose()
          onPick(d)
        }}
      />
    </Sheet>
  )
}

/** ‹ the day on screen ›, with its month's skips on the lower edge. Tapping either opens the calendar popup. */
export function DayBar({
  date,
  person,
  onChange,
  children,
  className,
  pickFrom,
}: {
  date: E.ISODate
  person: Profile
  onChange: (date: E.ISODate) => void
  /** In place of the date. */
  children?: ReactNode
  className?: string
  /** In a form that asks for a day: the earliest one to pick. */
  pickFrom?: E.ISODate
}) {
  const { snapshot } = useApp()
  const [open, setOpen] = useState(false)
  const log = findLogIn(snapshot, person.id, date)
  const kind =
    log?.status === 'SKIPPED' || (log?.status === 'PENDING' && log.skip_planned)
      ? { icon: '😴', words: 'rest' }
      : dayTypeIn(snapshot, person.id, date) === 'STRENGTH'
        ? { icon: '💪', words: 'strength' }
        : { icon: '🏃', words: 'cardio' }
  const arrow = 'grid w-11 shrink-0 place-items-center bg-cream-deep text-ink disabled:opacity-30'
  return (
    <div className={cx('w-full', className)}>
      <div className="flex items-stretch overflow-hidden rounded-full border-[3px] border-white bg-white shadow-[0_4px_0_0_rgba(146,108,30,0.25)]">
        <button type="button" aria-label="Previous day" disabled={date <= (pickFrom ?? E.CHALLENGE_START)} onClick={() => onChange(E.addDays(date, -1))} className={arrow}>
          <ChevronLeft className="size-6" strokeWidth={3} />
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          title="Open the calendar"
          onClick={() => setOpen(true)}
          className="min-w-0 flex-1 truncate px-2 py-2 text-center font-display text-lg font-semibold tracking-wide"
        >
          {children ?? E.formatWeekdayDate(date)}{' '}
          <span role="img" aria-label={kind.words}>
            {kind.icon}
          </span>
        </button>
        <button type="button" aria-label="Next day" disabled={date >= E.CHALLENGE_END} onClick={() => onChange(E.addDays(date, 1))} className={arrow}>
          <ChevronRight className="size-6" strokeWidth={3} />
        </button>
      </div>
      <div className="relative -mt-1.5 flex justify-center">
        <button type="button" data-tour="month-skips" aria-haspopup="dialog" onClick={() => setOpen(true)} className="btn-press flex rounded-full">
          <MonthSkipsChip userId={person.id} date={date} opensCalendar />
        </button>
      </div>
      {open && <CalendarPopup date={date} person={person} pickFrom={pickFrom} onPick={onChange} onClose={() => setOpen(false)} />}
    </div>
  )
}
