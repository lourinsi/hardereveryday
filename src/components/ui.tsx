import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

import { cx } from '../lib/cx'
import { useOverlay } from '../state/overlays'

export type Tone = 'mint' | 'coral' | 'amber' | 'sky' | 'sos' | 'slate' | 'sun' | 'violet'

const PILL_TONES: Record<Tone, string> = {
  mint: 'bg-mint-pop text-white border-white',
  coral: 'bg-coral text-white border-white',
  amber: 'bg-amber-pop text-amber-ink border-white',
  sky: 'bg-sky-pop text-white border-white',
  sos: 'bg-sos text-white border-white',
  slate: 'bg-slate-400 text-white border-white',
  sun: 'bg-sun text-ink border-white',
  violet: 'bg-violet-400 text-white border-white',
}

export function Pill({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-0.5 font-display text-[11px] font-semibold tracking-wide whitespace-nowrap uppercase shadow-sm',
        PILL_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

const SOFT_TONES: Record<Tone, string> = {
  mint: 'bg-mint-wash text-mint-deep border-mint-pop/40',
  coral: 'bg-rose-50 text-rose-600 border-coral/40',
  amber: 'bg-amber-wash text-amber-ink border-amber-pop/50',
  sky: 'bg-sky-wash text-sky-ink border-sky-pop/40',
  sos: 'bg-sos-wash text-sos-ink border-sos/50',
  slate: 'bg-slate-100 text-slate-600 border-slate-300',
  sun: 'bg-cream-deep text-ink border-line-strong',
  violet: 'bg-violet-50 text-violet-700 border-violet-300',
}

export function Badge({ tone, icon, children, className }: { tone: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-xl border-2 px-2.5 py-1 text-xs font-bold', SOFT_TONES[tone], className)}>
      {icon}
      {children}
    </span>
  )
}

export function Notice({ tone, icon, title, children, className }: { tone: Tone; icon?: ReactNode; title?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex gap-3 rounded-2xl border-2 px-3.5 py-3 text-sm', SOFT_TONES[tone], className)}>
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div className="min-w-0 flex-1">
        {title && <div className="font-display text-[15px] font-semibold">{title}</div>}
        {children && <div className="font-semibold opacity-90">{children}</div>}
      </div>
    </div>
  )
}

const BUTTON_TONES: Record<'coral' | 'mint' | 'sky' | 'amber' | 'white' | 'sos' | 'violet', string> = {
  coral: 'bg-gradient-to-b from-coral to-tangerine text-white shadow-[0_5px_0_0_#e05a4a] border-white/70',
  violet: 'bg-gradient-to-b from-violet-400 to-violet-500 text-white shadow-[0_5px_0_0_#6d28d9] border-white/70',
  mint: 'bg-gradient-to-b from-mint-pop to-emerald-500 text-white shadow-[0_5px_0_0_#15803d] border-white/70',
  sky: 'bg-gradient-to-b from-sky-pop to-blue-500 text-white shadow-[0_5px_0_0_#1d4ed8] border-white/70',
  amber: 'bg-gradient-to-b from-sun to-amber-pop text-amber-ink shadow-[0_5px_0_0_#d99a0b] border-white/80',
  white: 'bg-white text-ink shadow-[0_4px_0_0_var(--color-line-strong)] border-line',
  sos: 'bg-gradient-to-b from-sos to-rose-500 text-white shadow-[0_5px_0_0_#be123c] border-white/70',
}

export function ChunkyButton({
  tone = 'coral',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof BUTTON_TONES; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        'btn-press inline-flex items-center justify-center gap-2 rounded-2xl border-2 font-display font-semibold tracking-wide',
        size === 'lg' && 'min-h-14 px-5 text-lg sm:text-xl',
        size === 'md' && 'min-h-11 px-4 text-base',
        size === 'sm' && 'min-h-9 px-3 text-sm',
        BUTTON_TONES[tone],
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  tone = 'mint',
  hint,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: ReactNode
  disabled?: boolean
  tone?: 'mint' | 'sky'
  /** Bubble shown on hover, e.g. why it's disabled. */
  hint?: string
}) {
  const toggle = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group inline-flex items-center gap-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className={cx(
          'relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 transition-colors',
          checked ? (tone === 'mint' ? 'border-mint-deep/30 bg-mint-pop' : 'border-sky-ink/20 bg-sky-pop') : 'border-line-strong bg-cream-deep',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 grid size-6 place-items-center rounded-full bg-white text-[13px] shadow transition-transform',
            checked ? 'translate-x-[26px]' : 'translate-x-0.5',
          )}
        >
          {checked ? '✓' : ''}
        </span>
      </span>
      <span className="font-display text-[15px] leading-tight font-semibold">{label}</span>
    </button>
  )
  if (!hint) return toggle
  // The wrapper catches the hover: browsers don't report it on a disabled button.
  return (
    <span className="group/hint relative inline-flex w-fit">
      {toggle}
      <span
        role="tooltip"
        className="pointer-events-none absolute top-full left-0 z-10 mt-2 w-max max-w-60 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-white opacity-0 shadow-lg transition-opacity group-hover/hint:opacity-100 sm:right-0 sm:left-auto"
      >
        {hint}
      </span>
    </span>
  )
}

/**
 * A bubble with `text` while the mouse is over `children`: what an emoji means, say. Portalled to <body>, so a sheet
 * can't cut it off. A finger can't hover: what a phone needs to know has to be written on the page too.
 */
export function Hint({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  const [over, setOver] = useState<HTMLElement | null>(null)
  const hide = () => setOver(null)
  /** Centered above, or below near the top of the screen. Inside a button it clears the whole button, to hide none of it. */
  const place = (bubble: HTMLElement | null) => {
    if (!over || !bubble) return
    const { left, width } = over.getBoundingClientRect()
    const { top, bottom } = (over.closest('button') ?? over).getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = bubble
    const gap = 6
    const above = top - gap - h
    bubble.style.top = `${window.scrollY + (above > 0 ? above : bottom + gap)}px`
    bubble.style.left = `${Math.max(gap, Math.min(left + (width - w) / 2, document.documentElement.clientWidth - w - gap))}px`
  }
  return (
    <span className={className} onPointerEnter={(e) => e.pointerType !== 'touch' && setOver(e.currentTarget)} onPointerLeave={hide} onPointerDown={hide}>
      {children}
      {over &&
        createPortal(
          <span ref={place} role="tooltip" className="pointer-events-none absolute z-[60] w-max max-w-60 animate-hint rounded-xl bg-ink px-2.5 py-1.5 text-xs font-bold text-white shadow-lg">
            {text}
          </span>,
          document.body,
        )}
    </span>
  )
}

/** A number in a tile, and under it what it is. `tone` stands out. */
export function Stat({ icon, value, label, tone, title }: { icon: string; value: ReactNode; label: string; tone?: 'amber' | 'sky' | 'sos'; title?: string }) {
  return (
    <span title={title} className={cx('flex min-w-0 flex-col items-center justify-center rounded-2xl border-2 px-1 py-2 text-center', tone ? SOFT_TONES[tone] : 'border-transparent bg-cream text-ink')}>
      <span className="font-display text-xl leading-tight font-semibold whitespace-nowrap tabular-nums">
        <span aria-hidden="true">{icon}</span> {value}
      </span>
      <span className="text-[11px] leading-tight font-extrabold opacity-75">{label}</span>
    </span>
  )
}

/** A few choices in one pill, the chosen one filled in. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
}: {
  label: string
  value: T | null
  options: readonly { id: T; label: ReactNode }[]
  onChange: (id: T) => void
  disabled?: boolean
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('flex gap-1 rounded-full bg-white/70 p-1 shadow-[inset_0_2px_3px_rgba(43,35,64,0.1)]', className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          disabled={disabled}
          onClick={() => onChange(o.id)}
          className={cx(
            'min-h-10 flex-1 rounded-full px-3 font-display text-[15px] font-semibold whitespace-nowrap transition-colors',
            value === o.id ? 'bg-gradient-to-b from-sky-pop to-blue-500 text-white shadow-[0_3px_0_0_#1d4ed8]' : 'text-ink-soft enabled:hover:text-ink',
            disabled && value !== o.id && 'opacity-50',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'btn-press grid size-9 shrink-0 place-items-center rounded-xl border-2 transition-colors',
        checked ? 'border-sky-ink/30 bg-sky-pop text-white shadow-[0_3px_0_0_#2f6fc0]' : 'border-line-strong bg-white shadow-[0_3px_0_0_var(--color-line)]',
      )}
    >
      {checked && (
        <svg viewBox="0 0 24 24" className="size-5 animate-pop" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
    </button>
  )
}

export function SectionTitle({ icon, children, right, className }: { icon?: ReactNode; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-center justify-between gap-2', className)}>
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-wide uppercase sm:text-xl">
        {icon && <span className="text-xl">{icon}</span>}
        {children}
      </h2>
      {right}
    </div>
  )
}

/** Moves the keyboard (and screen readers) into a popup once it shows, and back to where it was after closing. */
function usePopupFocus(panel: RefObject<HTMLElement | null>, shown: boolean) {
  useEffect(() => {
    if (!shown) return
    const before = document.activeElement
    if (!panel.current?.contains(before)) panel.current?.focus({ preventScroll: true })
    return () => {
      // Not into a text field: that would bring a phone's keyboard up.
      if (before instanceof HTMLElement && !before.matches('input, textarea')) before.focus({ preventScroll: true })
    }
  }, [panel, shown])
}

/** How many sheets are open: the page stays locked until the last one closes. */
let openSheets = 0
let pageOverflow = ''

/**
 * Bottom sheet (a centered dialog from `sm` up). Portalled to <body>, so a sheet opened from inside
 * another sheet (whose slide-in transform would otherwise trap and clip it) still covers the screen.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  className?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useOverlay(open, onClose)
  usePopupFocus(panel, open)
  useEffect(() => {
    if (!open) return
    if (openSheets++ === 0) {
      pageOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    return () => {
      if (--openSheets === 0) document.body.style.overflow = pageOverflow
    }
  }, [open])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink/35 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        className={cx(
          'card relative max-h-[88dvh] w-full max-w-lg animate-sheet overflow-y-auto outline-none rounded-b-none p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-b-[1.75rem]',
          className,
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h3 id={titleId} className="font-display text-xl font-semibold">
            {title}
          </h3>
          <button type="button" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-full bg-cream-deep text-ink-soft" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/**
 * Small card hanging off a button (flips above it near the bottom of the screen). Portalled to
 * <body>, so the header's clipped hill can't cut it off. Tap outside, or press Back or Escape, to close.
 */
export function Popover({
  anchor,
  onClose,
  label,
  children,
  width = 288,
  align = 'left',
}: {
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  label: string
  children: ReactNode
  width?: number
  /** The edge it shares with the button. */
  align?: 'left' | 'right'
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  useOverlay(true, onClose)
  // It can't take the focus while it is still hidden.
  usePopupFocus(panel, pos !== null)
  useLayoutEffect(() => {
    const button = anchor.current
    const place = () => {
      if (!button || !panel.current) return
      const a = button.getBoundingClientRect()
      const { offsetWidth: w, offsetHeight: h } = panel.current
      const margin = 12
      const navHeight = 100
      const above = a.bottom + 8 + h > window.innerHeight - navHeight && a.top - 8 - h > 0
      setPos({
        top: window.scrollY + (above ? a.top - 8 - h : a.bottom + 8),
        left: Math.max(margin, Math.min(align === 'left' ? a.left : a.right - w, document.documentElement.clientWidth - w - margin)),
      })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor, align])
  return createPortal(
    <>
      <button type="button" aria-label="Close" tabIndex={-1} className="fixed inset-0 z-[45] cursor-default" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        className="card absolute z-[46] max-w-[calc(100vw-1.5rem)] p-2 outline-none"
        style={{ width, top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      >
        {children}
      </div>
    </>,
    document.body,
  )
}
