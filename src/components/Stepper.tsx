import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'

/** Chunky −/value/+ stepper with an editable middle input. */
export function Stepper({
  value,
  step,
  onChange,
  format,
  parse,
  disabled,
  dim,
  label,
  inputMode = 'numeric',
}: {
  value: number
  step: number
  onChange: (next: number) => void
  format: (v: number) => string
  parse: (raw: string) => number | null
  disabled?: boolean
  dim?: boolean
  label: string
  inputMode?: 'numeric' | 'decimal' | 'text'
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const parsed = parse(draft)
    setDraft(null)
    if (parsed !== null && parsed !== value) onChange(parsed)
  }
  const btn =
    'btn-press grid h-full w-10 place-items-center bg-cream-deep text-ink transition-colors hover:bg-sun/60 disabled:opacity-40 sm:w-11'
  return (
    <div
      className={cx(
        'flex h-12 items-stretch overflow-hidden rounded-2xl border-2 border-line-strong bg-white shadow-[0_3px_0_0_var(--color-line)]',
        dim && 'opacity-60',
      )}
    >
      <button type="button" className={btn} disabled={disabled || value <= 0} onClick={() => onChange(Math.max(0, value - step))} aria-label={`Less ${label}`}>
        <Minus className="size-5" strokeWidth={3} />
      </button>
      <input
        aria-label={label}
        inputMode={inputMode}
        disabled={disabled}
        className="w-14 border-x-2 border-line bg-white text-center font-display text-xl font-semibold text-ink tabular-nums outline-none focus:bg-sky-wash disabled:text-ink-soft sm:w-16 sm:text-2xl"
        value={draft ?? format(value)}
        onFocus={(e) => {
          setDraft(format(value))
          requestAnimationFrame(() => e.target.select())
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setDraft(null)
        }}
      />
      <button type="button" className={btn} disabled={disabled} onClick={() => onChange(value + step)} aria-label={`More ${label}`}>
        <Plus className="size-5" strokeWidth={3} />
      </button>
    </div>
  )
}
