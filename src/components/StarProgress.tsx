import { cx } from '../lib/cx'

/** Star progress bar for the day's mission: stars light up as the fill passes them, and the bar stops at 100%. */
export function StarProgress({ percent, stars = 15 }: { percent: number; stars?: number }) {
  const fill = Math.max(0, Math.min(percent, 100))
  const cleared = percent >= 100
  return (
    <div className="relative pr-12">
      <div
        className="relative h-7 overflow-hidden rounded-full border-[3px] border-white bg-white/70 shadow-[inset_0_2px_4px_rgba(29,79,145,0.18)]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fill)}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-sky-pop via-sky-400 to-mint-pop transition-[width] duration-500 ease-out"
          style={{ width: `${fill}%` }}
        >
          {fill > 0 && <div className="shine absolute inset-0 rounded-full" />}
        </div>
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
          GOAL
          <br />
          {cleared ? 'MET!' : `${Math.floor(percent)}%`}
        </span>
      </div>
    </div>
  )
}
