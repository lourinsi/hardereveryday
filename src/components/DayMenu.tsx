import { Ellipsis } from 'lucide-react'
import type { ReactNode, RefObject } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useQuickDay } from './quickDay'
import { Popover } from './ui'

function Choice({ icon, label, sub, chosen = false, disabled = false, onClick }: { icon: ReactNode; label: string; sub?: string; chosen?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'btn-press flex flex-col items-center rounded-2xl border-2 px-0.5 pt-2 pb-1.5 font-display text-sm leading-tight font-semibold',
        chosen ? 'border-sky-pop bg-sky-wash text-sky-ink shadow-[0_3px_0_0_#60a5fa]' : 'border-line bg-cream/60 text-ink shadow-[0_3px_0_0_var(--color-line)]',
      )}
    >
      <span className="grid h-8 place-items-center text-2xl leading-none" aria-hidden="true">
        {icon}
      </span>
      {label}
      <span className="min-h-4 font-sans text-[11px] font-extrabold text-ink-soft">{sub}</span>
    </button>
  )
}

/** The fast options for a day of my calendar, next to it. `onOpen`: the rest of them are on the day's own page. */
export function DayMenu({ date, anchor, onOpen, onClose }: { date: E.ISODate; anchor: RefObject<HTMLElement | null>; onOpen: () => void; onClose: () => void }) {
  const { kindOf, whyNoSkip, toggleSkip, swapTo } = useQuickDay()
  const kind = kindOf(date)
  const target = E.dayNumber(date)
  const cost = E.skipCostOf(date)
  const why = kind === 'SKIP' ? null : whyNoSkip(date)
  const pick = (act: () => void) => () => {
    onClose()
    act()
  }
  const swap = (type: E.DayType) => pick(() => kind !== type && swapTo(date, type))
  return (
    <Popover anchor={anchor} onClose={onClose} label={`Options for ${E.formatWeekdayDate(date)}`} width={304}>
      <p className="pb-2 text-center font-display text-sm font-semibold text-ink-soft">{E.formatWeekdayDate(date)}</p>
      <div className="grid grid-cols-4 gap-1.5 pb-1">
        <Choice icon="😴" label="Skip" sub={`${cost} skip${cost > 1 ? 's' : ''}`} chosen={kind === 'SKIP'} disabled={!!why} onClick={pick(() => toggleSkip(date))} />
        <Choice icon="🏃" label="Run" sub={E.formatKm(target)} chosen={kind === 'CARDIO_CORE'} onClick={swap('CARDIO_CORE')} />
        <Choice icon="💪" label="Push-ups" sub={E.formatCount(target)} chosen={kind === 'STRENGTH'} onClick={swap('STRENGTH')} />
        <Choice icon={<Ellipsis className="size-6" strokeWidth={3} />} label="Others" onClick={pick(onOpen)} />
      </div>
      {why && <p className="pt-1.5 text-center text-xs font-extrabold text-sos-ink">🚫 {why}</p>}
    </Popover>
  )
}
