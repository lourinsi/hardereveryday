import { BellRing, FlaskConical, Moon, RotateCcw, Sunrise } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { cx } from '../lib/cx'
import { dayTypeIn } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { DemoSosButtons } from './DemoSosButtons'
import { ChunkyButton, Notice } from './ui'

function presetTone(iso: E.ISODate, type: E.DayType, active: boolean) {
  if (active) return 'border-violet-400 bg-violet-100 text-violet-900'
  const info = E.getDayInfo(iso)
  if (info.isSpecialEvent) return 'border-violet-200 bg-violet-50 text-ink'
  if (info.isBoss) return 'border-amber-pop/60 bg-amber-wash text-ink'
  return type === 'STRENGTH' ? 'border-sky-pop/40 bg-white text-ink' : 'border-mint-pop/50 bg-white text-ink'
}

const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: E.TIMEZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Dev "time machine": jump the whole app to any 2027 date to test every rule today. */
export function PreviewDateSwitcher({ onDone }: { onDone?: () => void }) {
  const { previewDate, setPreviewDate, realToday, today, nowMs, demo, run, notify, snapshot, me, activeGroup } = useApp()
  const jump = (d: E.ISODate | null) => {
    if (d && demo && d < demo.getToday()) {
      notify('Jumped back in time — later demo days keep their data. Use “Reset Demo Data” for a clean timeline.', 'info')
    }
    setPreviewDate(d)
    onDone?.()
  }
  const travel = (go: () => void) => {
    go()
    onDone?.()
  }
  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold text-ink-soft">
        Real challenge day: <b className="text-ink">{E.isValidISODate(realToday) ? E.formatWeekdayDate(realToday) : realToday}, {realToday.slice(0, 4)}</b>
        <br />
        App is acting as: <b className="text-ink">{E.formatWeekdayDate(today)}, {today.slice(0, 4)}</b>
        {previewDate && <span className="ml-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-extrabold text-violet-700">PREVIEW</span>}
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {E.PREVIEW_PRESETS.map((p) => {
          const info = E.getDayInfo(p.date)
          const type = dayTypeIn(snapshot, me.id, p.date)
          const active = previewDate === p.date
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
          value={previewDate ?? ''}
          onChange={(e) => e.target.value && E.isInChallenge(e.target.value) && jump(e.target.value)}
          className="rounded-xl border-2 border-line-strong bg-white px-2 py-1 font-semibold"
        />
      </label>

      <ChunkyButton tone="white" size="sm" onClick={() => jump(null)} disabled={!previewDate}>
        Use real date (Asia/Manila)
      </ChunkyButton>

      {demo ? (
        <div className="space-y-2 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50 p-3">
          <div className="font-display font-semibold text-violet-800">Demo test controls</div>
          <p className="text-xs font-semibold text-violet-700">
            It is <b>{CLOCK.format(nowMs)}</b> in the demo, and the challenge day is <b>{E.formatShortDate(today)}</b>. Days end at {E.CUTOFF}. See for yourself:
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
            At {E.CUTOFF} your day closes the way you left it: finished if you logged enough, else free skips pay for it (⏰ auto-skip), else it&apos;s missed
            and your grace days start. The dates above are different: they play the days you jump over for you (⏩ autopilot).
          </p>
          <p className="text-xs font-semibold text-violet-700">
            <b>Run out of skips:</b> drain the free ones, leave the day open and go to 4:05 AM. Rest days you scheduled keep theirs, so you can see one get
            pulled at the cutoff. <b>Bring someone back:</b> Kiko is out in Barkada, which you own.
          </p>
          <div className="flex flex-wrap gap-2">
            <ChunkyButton
              size="sm"
              tone="white"
              disabled={!E.isInChallenge(today)}
              onClick={() => void run(() => demo.drainMySkips(snapshot.groupId), `Your free ${activeGroup?.name ?? ''} skips are gone 😬`.replace('  ', ' '))}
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
            <b>Help a friend{activeGroup ? ` in ${activeGroup.name}` : ''}:</b> pick who asks for it today. <b>Get helped:</b> Mark&apos;s offer is in your 🔔, or
            tap “Ask for help” on the Today tab.
          </p>
          <DemoSosButtons onDone={onDone} />
        </div>
      ) : (
        <Notice tone="sky" title="Live Supabase mode">
          Before Jan 1, 2027 the server accepts any 2027 date, so the whole group can test with real data (wipe it before launch —
          see schema.sql). After launch only the real challenge day can be logged unless an admin sets app_config.preview_mode = true. Days always close by
          the real clock, so to try auto-skips, grace days and rescues, use the demo.
        </Notice>
      )}
    </div>
  )
}
