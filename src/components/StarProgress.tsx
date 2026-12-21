import { cx } from '../lib/cx'

/**
 * Star progress bar. `percent` may exceed 100: the track stretches to 200%
 * when `max` is 200 (Double Load). Stars light up as the fill passes them.
 */
export function StarProgress({ percent, max = 100, stars = 15 }: { percent: number; max?: 100 | 200; stars?: number }) {
  const clamped = Math.max(0, Math.min(percent, max))
  const fill = (clamped / max) * 100
  const cleared = percent >= 100
  const doubled = percent >= 200
  return (
    <div className="relative pr-12">
      <div
        className="relative h-7 overflow-hidden rounded-full border-[3px] border-white bg-white/70 shadow-[inset_0_2px_4px_rgba(29,79,145,0.18)]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.round(clamped)}
      >
        <div
          className={cx(
            'absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out',
            doubled
              ? 'bg-gradient-to-r from-sky-pop via-mint-pop to-amber-pop'
              : 'bg-gradient-to-r from-sky-pop via-sky-400 to-mint-pop',
          )}
          style={{ width: `${fill}%` }}
        >
          <div className="shine absolute inset-0 rounded-full" />
        </div>
        {max === 200 && <div className="absolute inset-y-0 left-1/2 w-0.5 bg-white/90" aria-hidden="true" />}
        <div className="absolute inset-0 flex items-center justify-around px-2" aria-hidden="true">
          {Array.from({ length: stars }, (_, i) => {
            const at = ((i + 0.5) / stars) * 100
            const lit = fill >= at
            return (
              <svg key={i} viewBox="0 0 24 24" className={cx('size-3.5 transition-transform sm:size-4', lit ? 'scale-110' : 'scale-90 opacity-40')}>
                <path
                  d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.5L12 17.2 6.1 20.4l1.3-6.5L2.5 9.3l6.6-.8z"
                  fill={lit ? '#FFE27A' : '#CBD5E1'}
                  stroke={lit ? '#F59E0B' : '#94A3B8'}
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            )
          })}
        </div>
      </div>
      <div
        className={cx(
          'absolute top-1/2 -right-1 grid size-14 -translate-y-1/2 place-items-center transition-transform',
          cleared ? 'scale-100 rotate-6' : 'scale-90 grayscale opacity-70',
        )}
        aria-hidden="true"
      >
        <svg viewBox="0 0 64 64" className="absolute inset-0 drop-shadow-[0_3px_0_rgba(217,154,11,0.5)]">
          <path d="M32 3l8.5 17.4 19.2 2.8-13.9 13.5 3.3 19.1L32 46.8 14.9 55.8l3.3-19.1L4.3 23.2l19.2-2.8z" fill="#FBBF24" stroke="#fff" strokeWidth="3.5" strokeLinejoin="round" />
        </svg>
        <span className="relative mt-1 font-display text-[9px] leading-[1.05] font-bold text-amber-ink">
          {doubled ? (
            <>
              2×
              <br />
              FARM!
            </>
          ) : cleared ? (
            <>
              GOAL
              <br />
              MET!
            </>
          ) : (
            <>
              GOAL
              <br />
              {Math.floor(percent)}%
            </>
          )}
        </span>
      </div>
    </div>
  )
}
