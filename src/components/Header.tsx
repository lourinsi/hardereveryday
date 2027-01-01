import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { useNow } from '../state/clock'
import { DayBar } from './DayBar'
import { Mascot } from './Mascot'
import { NotificationBell } from './NotificationBell'
import { PreviewDateButton } from './PreviewDateSwitcher'
import { AccountButton } from './ProfileSheet'
import { ReservedSkipsChip, ScheduledSkipsChip } from './SkipBadges'
import { Pill } from './ui'

function Title() {
  return (
    <h1 className="flex items-center justify-center gap-2 font-display text-[clamp(1.5rem,8vw,2.125rem)] leading-none font-bold tracking-wide whitespace-nowrap sm:text-5xl">
      <span className="sticker text-coral">HARDER</span>
      <span className="sticker text-sky-pop">EVERYDAY!</span>
      <span className="animate-[wiggle_2.4s_ease-in-out_infinite] text-[clamp(1.1rem,5.6vw,1.5rem)] sm:text-4xl" aria-hidden="true">
        ⭐
      </span>
    </h1>
  )
}

/** What is special about a day, if anything. */
export function DayBadges({ info }: { info: E.DayInfo }) {
  if (!(info.isSpecialEvent || info.isBoss || info.isSeptGiftDay)) return null
  return (
    <div className="flex flex-wrap justify-center gap-1.5">
      {info.isSpecialEvent && <Pill tone="violet">⭐ Special Event</Pill>}
      {info.isBoss && <Pill tone="amber">🔒 Boss Day</Pill>}
      {info.isSeptGiftDay && <Pill tone="mint">🎁 Sept gift</Pill>}
    </div>
  )
}

export function Countdown() {
  const { today, tab, selectedDate, setSelectedDate } = useApp()
  const nowMs = useNow()
  if (today < E.CHALLENGE_START) {
    const t = E.splitDuration(E.msUntilLaunch(nowMs))
    return (
      <span>
        🚀 Launch in <b className="tabular-nums">{t.days}d {E.formatClock(E.msUntilLaunch(nowMs) - t.days * 86_400_000)}</b>
      </span>
    )
  }
  if (today > E.CHALLENGE_END) return <span>🏁 Challenge complete!</span>
  return (
    <span title={`Until ${E.CUTOFF} (${E.TIMEZONE})`}>
      ⏰ <b className="tabular-nums">{E.formatClock(E.msUntilRollover(nowMs))}</b> left{tab === 'today' && selectedDate !== today && ' today'}
      {E.isLateNight(nowMs) && (
        <span className="mt-1 block text-center">
          <span className="inline-block rounded-full bg-ink/80 px-2.5 py-0.5 text-[11px] font-extrabold text-sun">
            🌙 {E.formatShortDate(today)} is open until {E.CUTOFF}
            {E.isOpenDay(E.addDays(today, 1), nowMs) && (
              <>
                {' · '}
                {tab === 'today' && selectedDate === today ? (
                  <button type="button" onClick={() => setSelectedDate(E.addDays(today, 1))} className="underline underline-offset-2">
                    start {E.formatShortDate(E.addDays(today, 1))} →
                  </button>
                ) : (
                  <>{E.formatShortDate(E.addDays(today, 1))} is open too</>
                )}
              </>
            )}
          </span>
        </span>
      )}
    </span>
  )
}

export function Header() {
  const { tab, today, selectedDate, setSelectedDate, me } = useApp()
  const lateNight = useNow(E.isLateNight)
  const info = E.getDayInfo(selectedDate)
  const home = E.clampToChallenge(today)
  const isToday = tab === 'today'
  const preLaunch = today < E.CHALLENGE_START
  return (
    <header className="relative overflow-hidden bg-gradient-to-b from-sun to-sun-deep pt-[max(env(safe-area-inset-top),0.75rem)] pb-5">
      {/* Cream hill drawn exactly 100% wide: an oversized ellipse would leave scrollable overflow inside the header. */}
      <svg
        className="pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full text-cream"
        viewBox="0 0 100 64"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 64V19.2A70 64 0 0 1 100 19.2V64Z" fill="currentColor" />
      </svg>
      <div className="relative mx-auto max-w-2xl px-4">
        <div className="mb-2 flex items-center gap-1.5">
          <div data-tour="skips" className="flex gap-1.5">
            <ReservedSkipsChip />
            <ScheduledSkipsChip />
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <PreviewDateButton />
            <NotificationBell />
            <AccountButton />
          </div>
        </div>
        <Title />

        {isToday ? (
          <div className="mt-1 flex flex-col items-center gap-2">
            <div className="flex items-center gap-2.5">
              <Mascot mood={preLaunch ? 'sleepy' : 'happy'} className="size-20 shrink-0 animate-bob sm:size-24" />
              <div className="flex flex-col items-center gap-1.5 text-[13px] font-bold text-ink/80 sm:text-sm">
                <div
                  className={cx(
                    'rounded-full border-[3px] border-white px-5 py-1 font-display text-2xl font-bold tracking-wide whitespace-nowrap sm:text-3xl',
                    info.isSpecialEvent
                      ? 'bg-gradient-to-b from-violet-400 to-violet-500 text-white shadow-[0_4px_0_0_#6d28d9]'
                      : 'bg-gradient-to-b from-sun to-amber-pop text-ink shadow-[0_4px_0_0_#d99a0b]',
                  )}
                >
                  DAY {info.dayOfYear}
                </div>
                <Countdown />
              </div>
            </div>
            <DayBar date={selectedDate} person={me} onChange={setSelectedDate} className="max-w-md" />
            <DayBadges info={info} />
            {selectedDate !== home && (
              <button type="button" onClick={() => setSelectedDate(home)} className="btn-press rounded-full bg-white px-3 py-1 text-xs font-extrabold text-sky-ink shadow-[0_2px_0_0_var(--color-line-strong)]">
                ↩ {preLaunch ? 'Day 1' : lateNight ? E.formatShortDate(home) : 'Today'}
              </button>
            )}
          </div>
        ) : (
          <p className="mt-2 text-center text-sm font-bold text-ink/75">
            <Countdown />
          </p>
        )}
      </div>
    </header>
  )
}
