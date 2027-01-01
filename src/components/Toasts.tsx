import { cx } from '../lib/cx'
import type { ToastMsg } from '../state/appContext'

const TONES = {
  success: 'bg-mint-pop text-white',
  error: 'bg-sos text-white',
  info: 'bg-white text-ink',
  gold: 'bg-amber-pop text-amber-ink',
}

export function Toasts({ toasts, onDismiss }: { toasts: ToastMsg[]; onDismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),0.75rem)] z-[60] flex flex-col items-center gap-2 px-3" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            'pointer-events-auto flex max-w-md animate-toast items-center overflow-hidden rounded-2xl border-[3px] border-white font-display text-[15px] font-semibold shadow-[0_5px_0_0_rgba(43,35,64,0.15),0_14px_30px_-12px_rgba(43,35,64,0.4)]',
            TONES[t.tone],
          )}
        >
          <button type="button" onClick={() => onDismiss(t.id)} className="min-w-0 px-4 py-2.5 text-left">
            {t.text}
          </button>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action?.onClick()
                onDismiss(t.id)
              }}
              className="shrink-0 self-stretch border-l-2 border-ink/10 bg-ink/5 px-4 font-bold text-sky-ink"
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
