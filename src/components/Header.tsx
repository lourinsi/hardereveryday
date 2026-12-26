import { FlaskConical } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { DayBar } from './DayBar'
import { Mascot } from './Mascot'
import { NotificationBell } from './NotificationBell'
import { PreviewDateSwitcher } from './PreviewDateSwitcher'
import { ProfileButton } from './ProfileSheet'
import { ReservedSkipsChip, ScheduledSkipsChip } from './SkipBadges'
import { Pill, Sheet } from './ui'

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

/** Special Event / Boss Day / Sept gift pills for a day (nothing on an ordinary day). */
export function DayBadges({ info }: { info: E.DayInfo }) {
  if (!(info.isSpecialEvent || info.isBoss || info.isSeptGiftDay)) return null
  return (
    <div className="flex flex-wrap justify-center gap-1.5">
      {info.isSpecialEvent && <Pill tone="violet">⭐ Special Event · +3 skips</Pill>}
      {info.isBoss && <Pill tone="amber">🔒 Boss Day · skip costs {E.BOSS_SKIP_COST}</Pill>}
      {info.isSeptGiftDay && <Pill tone="mint">🎁 Sept gift</Pill>}
    </div>
  )
}

export function Countdown() {
  const { nowMs, today, previewDate } = useApp()
  if (!previewDate && today < E.CHALLENGE_START) {
    const t = E.splitDuration(E.msUntilLaunch(nowMs))
    return (
      <span>
        🚀 Launch in <b className="tabular-nums">{t.days}d {E.formatClock(E.msUntilLaunch(nowMs) - t.days * 86_400_000)}</b>
      </span>
    )
  }
  if (today > E.CHALLENGE_END) return <span>🏁 Challenge complete — legends only.</span>
  return (
    <span>
      ⏰ <b className="tabular-nums">{E.formatClock(E.msUntilRollover(nowMs))}</b> left today · until {E.CUTOFF} Asia/Manila
      {/* Not while previewing another day than the one it really is. */}
      {E.isLateNight(nowMs) && E.getEffectiveToday(nowMs) === today && (
        <span className="mt-1 block text-center">
          <span className="inline-block rounded-full bg-ink/80 px-2.5 py-0.5 text-[11px] font-extrabold text-sun">
            🌙 Late-night window · still counts for {E.formatShortDate(today)} until {E.CUTOFF}
          </span>
        </span>
      )}
    </span>
  )
}

export function Header() {
  const { tab, today, previewDate, selectedDate, setSelectedDate, me } = useApp()
  const [previewOpen, setPreviewOpen] = useState(false)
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
        <div className="mb-2 flex flex-wrap items-center gap-1 min-[400px]:gap-1.5">
          <div className="flex gap-1 min-[400px]:gap-1.5">
            <ReservedSkipsChip />
            <ScheduledSkipsChip />
          </div>
          <div className="ml-auto flex items-center gap-1 min-[400px]:gap-1.5">
            <button
              type="button"
              aria-label={previewDate ? `Preview: ${E.formatShortDate(previewDate)}` : 'Preview date'}
              onClick={() => setPreviewOpen(true)}
              className={cx(
                'btn-press inline-flex items-center gap-1 rounded-full border-2 px-2 py-1 text-xs font-extrabold whitespace-nowrap uppercase sm:px-3 sm:tracking-wide max-[459px]:min-h-7 shadow-[0_3px_0_0_rgba(146,108,30,0.25)]',
                previewDate ? 'border-white bg-violet-500 text-white' : 'border-white/80 bg-white/70 text-ink',
              )}
            >
              <FlaskConical className="size-3.5" />
              {/* Phones only have room for the flask next to the skip chips and the bell. */}
              {previewDate ? (
                <span className="hidden min-[460px]:inline">
                  <span className="hidden sm:inline">Preview: </span>
                  {E.formatShortDate(previewDate)}
                </span>
              ) : (
                <span className="hidden sm:inline">Preview date</span>
              )}
            </button>
            <NotificationBell />
            <ProfileButton />
          </div>
        </div>
        <Title />

        {isToday ? (
          <div className="mt-3 flex items-center gap-2 sm:gap-4">
            <Mascot mood={preLaunch ? 'sleepy' : 'happy'} className="-ml-1 hidden size-24 shrink-0 animate-bob min-[400px]:block sm:size-32" />
            <div className="flex min-w-0 flex-1 flex-col items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <Mascot mood={preLaunch ? 'sleepy' : 'happy'} className="-my-3 hidden size-14 shrink-0 animate-bob min-[350px]:block min-[400px]:hidden" />
                <div
                  className={cx(
                    'rounded-full border-[3px] border-white px-3 py-1.5 font-display text-[clamp(0.8125rem,4vw,1.125rem)] font-bold tracking-wide whitespace-nowrap min-[400px]:px-4 sm:px-5 sm:text-2xl',
                    info.isSpecialEvent
                      ? 'bg-gradient-to-b from-violet-400 to-violet-500 text-white shadow-[0_4px_0_0_#6d28d9]'
                      : 'bg-gradient-to-b from-sun to-amber-pop shadow-[0_4px_0_0_#d99a0b]',
                  )}
                >
                  2027 CHALLENGE • DAY {info.dayOfYear}
                </div>
              </div>
              <DayBar date={selectedDate} person={me} onChange={setSelectedDate} className="max-w-md">
                {E.formatLongDate(selectedDate)} •
              </DayBar>
              <DayBadges info={info} />
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] font-bold text-ink/80">
                <Countdown />
                {selectedDate !== home && (
                  <button type="button" onClick={() => setSelectedDate(home)} className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-extrabold text-sky-ink underline-offset-2 hover:underline">
                    ↩ Back to {preLaunch ? 'Day 1' : 'today'}
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-center text-sm font-bold text-ink/75">
            <Countdown />
          </p>
        )}
      </div>

      <Sheet open={previewOpen} onClose={() => setPreviewOpen(false)} title="🧪 Preview Date">
        <PreviewDateSwitcher onDone={() => setPreviewOpen(false)} />
      </Sheet>
    </header>
  )
}
