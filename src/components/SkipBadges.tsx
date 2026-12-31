import { ChevronDown, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { monthAllowance, monthSkips, perfectMonth, reservedBreakdown, scheduledSkips, skipSpendText } from '../lib/selectors' // PICTURE/VIDEO OFF: videoMonth
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { ChunkyButton, Popover, Sheet } from './ui'

const HEADER_CHIP =
  'btn-press inline-flex items-center gap-1 rounded-full border-2 border-white bg-gradient-to-b from-white px-1.5 py-1 font-display text-xs min-[400px]:px-2 min-[400px]:text-[13px] font-semibold whitespace-nowrap shadow-[0_3px_0_0_rgba(146,108,30,0.25)] sm:px-3'
/** Small phones need the room for the bell. */
const HEADER_CHIP_ICON = 'max-[379px]:hidden'

/** A chip's number: pops when it changes. */
function Count({ n }: { n: number }) {
  return (
    <span key={n} className="inline-block animate-pop tabular-nums">
      {n}
    </span>
  )
}

/** Header chip: my reserved skips in the group on screen, the same on every tab and in every month. */
export function ReservedSkipsChip() {
  const { snapshot, me, today, setTab, activeGroup } = useApp()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const { owned, held, free } = reservedBreakdown(snapshot, me.id, today)
  const openLedger = () => {
    setOpen(false)
    setTab('rules')
    // After the Rules tab has rendered (and in place of setTab's scroll to the top).
    setTimeout(() => document.getElementById('skip-ledger')?.scrollIntoView({ behavior: 'smooth' }), 60)
  }
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={cx(HEADER_CHIP, 'to-amber-wash text-amber-ink')}
      >
        <span aria-hidden="true" className={HEADER_CHIP_ICON}>
          🪙
        </span>{' '}
        <Count n={free} /> Reserved
      </button>
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} label="Reserved skips">
          <div className="space-y-2 p-2">
            <div className="font-display text-base font-semibold">
              🪙 {free} reserved skip{free === 1 ? '' : 's'} free
            </div>
            <p className="text-sm font-bold text-ink-soft">Non-expiring · rolls over every month{activeGroup && ` · only for ${activeGroup.name}`}</p>
            {held > 0 && (
              <p className="text-sm font-bold text-ink-soft">
                You have {owned}, and your rest days will use {held}.
                {held > owned && ` The ${E.BANKED_SKIPS_PER_MONTH} you get each month covers the rest.`}
              </p>
            )}
            <ChunkyButton tone="amber" size="sm" className="w-full" onClick={openLedger}>
              Open Skip Ledger →
            </ChunkyButton>
          </div>
        </Popover>
      )}
    </>
  )
}

/** Header chip next to Reserved: every rest day I've scheduled for a day still ahead, what it uses, and a way to cancel it. */
export function ScheduledSkipsChip() {
  const { snapshot, me, today, busy, canPlan, isLive, setSkipPlanned, setSelectedDate, setTab } = useApp()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const items = scheduledSkips(snapshot, me.id, today).filter((x) => !isLive(x.date))
  const short = items.some((x) => !x.affordable)
  const cost = items.reduce((n, x) => n + x.cost, 0)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${items.length} scheduled skip${items.length === 1 ? '' : 's'}${short ? ', not enough skips for all of them' : ''}`}
        onClick={() => setOpen(true)}
        className={cx(HEADER_CHIP, short ? 'to-sos-wash text-sos-ink' : 'to-sky-wash text-sky-ink')}
      >
        <span aria-hidden="true" className={HEADER_CHIP_ICON}>
          {short ? '⚠️' : '😴'}
        </span>{' '}
        <Count n={items.length} /> Scheduled
      </button>
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} label="Scheduled skips" width={320}>
          <div className="space-y-2 p-2">
            <div className="font-display text-base font-semibold">😴 Scheduled skips</div>
            {items.length === 0 ? (
              <p className="text-sm font-bold text-ink-soft">None yet. Open an upcoming day in the Calendar and tick “Schedule skip”.</p>
            ) : (
              <>
                <p className="text-xs font-bold text-ink-soft">
                  {items.length} rest day{items.length === 1 ? '' : 's'} · {cost} skip{cost === 1 ? '' : 's'} · each month&apos;s expiring skips go first, then reserved
                </p>
                <ul className="max-h-80 space-y-1.5 overflow-y-auto">
                  {items.map((x) => (
                    <li key={x.date} className={cx('flex items-center rounded-xl', x.affordable ? 'bg-cream' : 'bg-sos-wash')}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false)
                          setSelectedDate(x.date)
                          setTab('today')
                        }}
                        className="min-w-0 flex-1 px-3 py-2 text-left"
                      >
                        <span className="block font-display text-sm font-semibold">
                          {E.formatWeekdayDate(x.date)}
                          {E.isBossDay(x.date) && ' · 🔒 Boss Day'}
                        </span>
                        <span className={cx('block text-xs font-bold', x.affordable ? 'text-ink-soft' : 'text-sos-ink')}>
                          {x.affordable ? `Uses ${skipSpendText(x)}` : `${x.short} skip${x.short === 1 ? '' : 's'} short, so you can't rest yet`}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Cancel the skip on ${E.formatWeekdayDate(x.date)}`}
                        disabled={busy || !canPlan(x.date)}
                        onClick={() => setSkipPlanned(x.date, false)}
                        className="grid size-10 shrink-0 place-items-center rounded-xl text-ink-soft hover:text-sos-ink disabled:opacity-30"
                      >
                        <X className="size-4" strokeWidth={3} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </Popover>
      )}
    </>
  )
}

/**
 * Someone else's scheduled rest days still ahead, in every month: a button with the count, opening the list.
 * Picking a date there goes to its month in their calendar.
 */
export function ScheduledSkipsButton({ person, className }: { person: Profile; className?: string }) {
  const { snapshot, today, isLive, openPersonCalendar } = useApp()
  const [open, setOpen] = useState(false)
  const items = scheduledSkips(snapshot, person.id, today).filter((x) => !isLive(x.date))
  const label = `${items.length} scheduled skip${items.length === 1 ? '' : 's'}`
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${person.display_name}: ${label}`}
        onClick={() => setOpen(true)}
        className={cx(
          'btn-press inline-flex items-center gap-1 rounded-full border-2 border-sky-pop/40 bg-sky-wash px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap text-sky-ink',
          className,
        )}
      >
        😴 {label}
      </button>
      {open && (
        <Sheet open onClose={() => setOpen(false)} title={`😴 ${person.display_name}'s scheduled skips`}>
          {items.length === 0 ? (
            <p className="text-sm font-bold text-ink-soft">{person.display_name} hasn&apos;t scheduled any rest days.</p>
          ) : (
            <ul className="space-y-1.5">
              {items.map((x) => (
                <li key={x.date}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      openPersonCalendar(person.id, x.date)
                    }}
                    className={cx('btn-press flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left', x.affordable ? 'bg-cream' : 'bg-sos-wash')}
                  >
                    <span>
                      <span className="block font-display text-sm font-semibold">
                        {E.formatWeekdayDate(x.date)}
                        {E.isBossDay(x.date) && ' · 🔒 Boss Day'}
                      </span>
                      <span className={cx('block text-xs font-bold', x.affordable ? 'text-ink-soft' : 'text-sos-ink')}>
                        {x.affordable ? `Uses ${skipSpendText(x)}` : `${x.short} skip${x.short === 1 ? '' : 's'} short`}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-extrabold text-sky-ink">See month →</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </>
  )
}

/** Compact "JAN · ⏳ 4/4 left": the expiring skips of one month, for date bars and member rows. */
export function MonthSkipsChip({ userId, date, opensCalendar = false, className }: { userId: string; date: E.ISODate; opensCalendar?: boolean; className?: string }) {
  const { snapshot, today } = useApp()
  const month = E.parseISODate(date).monthIndex
  const { free: left, held } = monthSkips(snapshot, userId, date, today)
  const total = monthAllowance(snapshot, userId, date)
  return (
    <span
      title={`${left} of ${total} expiring skips left in ${E.MONTH_NAMES[month]}${held ? ` (${held} more set aside)` : ''}`}
      className={cx(
        'inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap',
        left > 0 ? 'border-sky-pop/40 bg-sky-wash text-sky-ink' : 'border-line-strong bg-cream-deep text-ink-soft',
        className,
      )}
    >
      {E.MONTH_SHORT[month].toUpperCase()} · ⏳ <span className="tabular-nums">{left}/{total}</span> left
      {opensCalendar && <ChevronDown className="-mr-0.5 size-3.5" strokeWidth={3} aria-label="open the calendar" />}
    </span>
  )
}

/** "Perfect month" line: earned, or still possible. Nothing once a skip has been used. */
export function PerfectMonthNote({ userId, date }: { userId: string; date: E.ISODate }) {
  const { snapshot, today } = useApp()
  const state = perfectMonth(snapshot, userId, date, today)
  if (!state) return null
  const month = E.MONTH_NAMES[E.parseISODate(date).monthIndex]
  return (
    <p className="text-center text-xs font-extrabold text-mint-deep">
      {state === 'EARNED'
        ? `🏅 Perfect ${month}: +${E.PERFECT_MONTH_BONUS} reserved skip earned`
        : `🏅 No skips used so far · finish ${month} like this for +${E.PERFECT_MONTH_BONUS} reserved`}
    </p>
  )
}

// PICTURE/VIDEO OFF
// /** "Picture/video every day" line: earned, or how far along. Not in "Just me", which has no group chat. `brief` leaves out what it earns. */
// export function VideoMonthNote({ userId, date, brief = false }: { userId: string; date: E.ISODate; brief?: boolean }) {
//   const { snapshot, today, activeGroup } = useApp()
//   const state = videoMonth(snapshot, userId, date, today)
//   if (!activeGroup || !state) return null
//   const month = E.MONTH_NAMES[E.parseISODate(date).monthIndex]
//   const earned = state.sent === state.total && E.yearMonthOf(date) < E.yearMonthOf(today)
//   return (
//     <p className="text-center text-xs font-extrabold text-mint-deep">
//       {earned
//         ? `🎬 A picture/video every day of ${month}: +${E.VIDEO_MONTH_BONUS} reserved skip earned`
//         : `📹 ${state.sent}/${state.total} days with a picture/video${brief ? ' so far' : ` · all of ${month} = +${E.VIDEO_MONTH_BONUS} reserved`}`}
//     </p>
//   )
// }

/** Calendar month card: a pip per skip the month came with (filled = left, outlined = set aside, crossed = spent) and when they reset. */
export function MonthSkipsStrip({ userId, month, ownerName }: { userId: string; month: number; ownerName?: string }) {
  const { snapshot, today } = useApp()
  const first = E.toISODate(E.CHALLENGE_YEAR, month, 1)
  const { free: left, held } = monthSkips(snapshot, userId, first, today)
  const total = monthAllowance(snapshot, userId, first)
  const over = E.yearMonthOf(first) < E.yearMonthOf(today)
  const next = month === 11 ? null : `${E.MONTH_SHORT[month + 1]} 1`
  return (
    <div className="mx-auto flex w-fit flex-col items-center gap-1 rounded-2xl border-2 border-sky-pop/30 bg-sky-wash px-4 py-1.5">
      <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
        <span className="font-display text-sm font-semibold whitespace-nowrap text-sky-ink">
          ⏳ {left}/{total} {over ? 'unused' : 'expiring left'}
        </span>
        <span className="flex gap-1" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={cx(
                'grid size-5 place-items-center rounded-full border-2 text-[10px] leading-none font-black',
                i < left
                  ? 'border-white bg-sky-pop text-white shadow-[0_2px_0_0_#2f6fc0]'
                  : i < left + held
                    ? 'border-sky-pop bg-white'
                    : 'border-dashed border-slate-300 bg-white/60 text-slate-400',
              )}
            >
              {i < left ? '😴' : i < left + held ? '📅' : '✕'}
            </span>
          ))}
        </span>
      </div>
      <span className="text-[11px] font-extrabold text-ink-soft">
        {ownerName && `${ownerName} · `}
        {held > 0 && `📅 ${held} set aside · `}
        {next ? `${over ? 'Expired' : 'Resets'} ${next}` : 'Last month · ends Dec 31'}
      </span>
    </div>
  )
}
