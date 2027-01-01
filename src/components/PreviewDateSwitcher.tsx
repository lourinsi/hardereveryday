import { BellRing, FlaskConical, Moon, RotateCcw, Sunrise, Trophy } from 'lucide-react'
import { useState } from 'react'
import type { DemoBackend } from '../lib/demoBackend'
import * as E from '../lib/harderEveryday'
import { cx } from '../lib/cx'
import { dayTypeIn } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { useNow } from '../state/clock'
import { DemoSosButtons } from './DemoSosButtons'
import { ChunkyButton, Sheet } from './ui'

function presetTone(iso: E.ISODate, type: E.DayType, active: boolean) {
  if (active) return 'border-violet-400 bg-violet-100 text-violet-900'
  const info = E.getDayInfo(iso)
  if (info.isSpecialEvent) return 'border-violet-200 bg-violet-50 text-ink'
  if (info.isBoss) return 'border-amber-pop/60 bg-amber-wash text-ink'
  return type === 'STRENGTH' ? 'border-sky-pop/40 bg-white text-ink' : 'border-mint-pop/50 bg-white text-ink'
}

const AFTER_THE_END = E.addDays(E.CHALLENGE_END, 1)

const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: E.TIMEZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** The demo's "time machine" in the header: jump the whole app to any 2027 date, to try out every rule. Real accounts always live today. */
export function PreviewDateButton() {
  const { demo, today } = useApp()
  const [open, setOpen] = useState(false)
  if (!demo) return null
  const moved = today !== E.getEffectiveToday()
  return (
    <>
      <button
        type="button"
        aria-label={moved ? `Preview: ${E.formatShortDate(today)}` : 'Preview date'}
        onClick={() => setOpen(true)}
        className={cx(
          'btn-press inline-flex items-center gap-1 rounded-full border-2 px-2 py-1 text-xs font-extrabold whitespace-nowrap uppercase sm:px-3 sm:tracking-wide max-[459px]:min-h-7 shadow-[0_3px_0_0_rgba(146,108,30,0.25)]',
          moved ? 'border-white bg-violet-500 text-white' : 'border-white/80 bg-white/70 text-ink',
        )}
      >
        <FlaskConical className="size-3.5" />
        {/* Phones only have room for the flask next to the skip chips and the bell. */}
        {moved ? (
          <span className="hidden min-[460px]:inline">
            <span className="hidden sm:inline">Preview: </span>
            {E.formatShortDate(today)}
          </span>
        ) : (
          <span className="hidden sm:inline">Preview date</span>
        )}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="🧪 Preview Date">
        <PreviewDateSwitcher demo={demo} onDone={() => setOpen(false)} />
      </Sheet>
    </>
  )
}

function PreviewDateSwitcher({ demo, onDone }: { demo: DemoBackend; onDone: () => void }) {
  const { today, busy, run, notify, snapshot, me, activeGroup } = useApp()
  const time = useNow((nowMs) => CLOCK.format(nowMs))
  const realToday = E.getEffectiveToday()
  const moved = today !== realToday
  const travel = (go: () => void) => {
    go()
    onDone()
  }
  const jump = (d: E.ISODate | null) => {
    if (d && d < today) notify('Jumped back in time — later demo days keep their data. Use “Reset Demo Data” for a clean timeline.', 'info')
    travel(() => demo.setToday(d))
  }
  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold text-ink-soft">
        Real challenge day: <b className="text-ink">{E.isValidISODate(realToday) ? E.formatWeekdayDate(realToday) : realToday}, {realToday.slice(0, 4)}</b>
        <br />
        App is acting as: <b className="text-ink">{E.formatWeekdayDate(today)}, {today.slice(0, 4)}</b>
        {moved && <span className="ml-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-extrabold text-violet-700">PREVIEW</span>}
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {E.PREVIEW_PRESETS.map((p) => {
          const info = E.getDayInfo(p.date)
          const type = dayTypeIn(snapshot, me.id, p.date)
          const active = today === p.date
          return (
            <button
              key={p.date}
              type="button"
              onClick={() => jump(p.date)}
              aria-pressed={active}
              className={cx('btn-press rounded-2xl border-2 px-2.5 py-2 text-left shadow-[0_3px_0_0_var(--color-line)]', presetTone(p.date, type, active))}
            >
              <span className="flex items-baseline justify-between gap-1">
                <span className="font-display text-[15px] font-semibold whitespace-nowrap">
                  {E.WEEKDAY_SHORT[info.weekday]} {E.formatShortDate(p.date)}
                </span>
                <span className="text-[10px] font-extrabold whitespace-nowrap text-ink-soft uppercase">D{info.dayOfYear}</span>
              </span>
              <span className="block text-[11px] font-extrabold tracking-wide text-ink-soft uppercase">{p.tag}</span>
              <span className="block text-xs font-bold">
                {type === 'STRENGTH' ? '💪' : '🏃'} {E.previewHint(p.date, type)}
              </span>
            </button>
          )
        })}
      </div>

      <label className="flex flex-wrap items-center gap-2 text-sm font-bold">
        <FlaskConical className="size-4 text-violet-500" />
        Any 2027 date:
        <input
          type="date"
          min={E.CHALLENGE_START}
          max={E.CHALLENGE_END}
          value={moved ? today : ''}
          onChange={(e) => e.target.value && E.isInChallenge(e.target.value) && jump(e.target.value)}
          className="rounded-xl border-2 border-line-strong bg-white px-2 py-1 font-semibold"
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <ChunkyButton tone="white" size="sm" onClick={() => jump(AFTER_THE_END)} disabled={today === AFTER_THE_END}>
          <Trophy className="size-4" /> Jan 1, 2028: the winners
        </ChunkyButton>
        <ChunkyButton tone="white" size="sm" onClick={() => jump(null)} disabled={!moved}>
          Use real date (Asia/Manila)
        </ChunkyButton>
      </div>

      <div className="space-y-2 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50 p-3">
        <div className="font-display font-semibold text-violet-800">Demo test controls</div>
        <p className="text-xs font-semibold text-violet-700">
          It is <b>{time}</b> in the demo, and the challenge day is <b>{E.formatShortDate(today)}</b>. Days end at {E.CUTOFF}. See for yourself:
        </p>
        <div className="flex flex-wrap gap-2">
          <ChunkyButton size="sm" tone="white" onClick={() => travel(() => demo.goToEvening())}>
            <BellRing className="size-4" /> 9:00 PM (reminders start)
          </ChunkyButton>
          <ChunkyButton size="sm" tone="white" onClick={() => travel(() => demo.goToLateNight())}>
            <Moon className="size-4" /> 2:00 AM (still {E.formatShortDate(today)})
          </ChunkyButton>
          <ChunkyButton size="sm" tone="white" onClick={() => travel(() => demo.goToNextMorning())}>
            <Sunrise className="size-4" /> 4:05 AM ({E.formatShortDate(today)} closes)
          </ChunkyButton>
        </div>
        <p className="text-xs font-semibold text-violet-700">
          At {E.CUTOFF} your day closes the way you left it: finished if you tapped FINISHED, else a free skip covers it until you say whether you forgot to log or
          rested, else it&apos;s missed. The dates above are different: they play the days you jump over for you (⏩ autopilot).
        </p>
        <p className="text-xs font-semibold text-violet-700">
          <b>Miss a day:</b> leave it open and go to 4:05 AM. <b>Miss one without free skips:</b> drain them first. Rest days you scheduled keep theirs, so you can
          cancel one to pay for it. <b>Bring someone back:</b> Kiko is out in Barkada, which you own.
        </p>
        <div className="flex flex-wrap gap-2">
          <ChunkyButton
            size="sm"
            tone="white"
            disabled={busy || !E.isInChallenge(today)}
            onClick={() => void run(() => demo.drainMySkips(), 'Your free skips are gone 😬')}
          >
            Drain my free skips
          </ChunkyButton>
          <ChunkyButton
            size="sm"
            tone="white"
            onClick={() => {
              if (window.confirm('Reset Demo Data? Your logs, groups, the 6 sample friends and every skip start fresh.')) {
                demo.reset()
                notify('Demo data reset ✨', 'success')
              }
            }}
          >
            <RotateCcw className="size-4" /> Reset Demo Data
          </ChunkyButton>
        </div>
        <p className="text-xs font-semibold text-violet-700">
          <b>Help a friend{activeGroup ? ` in ${activeGroup.name}` : ''}:</b> pick who asks for it today. <b>Get helped:</b> Mark&apos;s offer is in your 🔔, or tap
          “Ask for help” on the Today tab.
        </p>
        <DemoSosButtons onDone={onDone} />
      </div>
    </div>
  )
}
