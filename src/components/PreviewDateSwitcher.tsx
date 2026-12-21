import { FlaskConical, RotateCcw } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { cx } from '../lib/cx'
import { useApp } from '../state/appContext'
import { ChunkyButton, Notice } from './ui'

/** Dev "time machine": jump the whole app to any 2027 date to test every rule today. */
export function PreviewDateSwitcher({ onDone }: { onDone?: () => void }) {
  const { previewDate, setPreviewDate, realToday, today, demo, run, notify } = useApp()
  const jump = (d: E.ISODate | null) => {
    if (d && demo && d < demo.getToday()) {
      notify('Jumped back in time — later demo days keep their data. Use “Reset demo” for a clean timeline.', 'info')
    }
    setPreviewDate(d)
    onDone?.()
  }
  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold text-ink-soft">
        Real Manila date: <b className="text-ink">{E.isValidISODate(realToday) ? E.formatWeekdayDate(realToday) : realToday}, {realToday.slice(0, 4)}</b>
        <br />
        App is acting as: <b className="text-ink">{E.formatWeekdayDate(today)}, {today.slice(0, 4)}</b>
        {previewDate && <span className="ml-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-extrabold text-violet-700">PREVIEW</span>}
      </p>

      <div className="flex flex-wrap gap-2">
        {E.PREVIEW_PRESETS.map((p) => (
          <button
            key={p.date}
            type="button"
            onClick={() => jump(p.date)}
            className={cx(
              'btn-press rounded-full border-2 px-3 py-1.5 text-sm font-extrabold shadow-[0_3px_0_0_var(--color-line)]',
              previewDate === p.date ? 'border-violet-300 bg-violet-100 text-violet-800' : 'border-line-strong bg-white text-ink',
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-sm font-bold">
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
            Days you jump over are auto-cleared for you (⏩ autopilot). A day you leave PENDING is closed at “midnight” when you jump
            past it: auto-skip if you can afford it, otherwise MISSED → eliminated.
          </p>
          <div className="flex flex-wrap gap-2">
            <ChunkyButton
              size="sm"
              tone="sos"
              disabled={!E.isInChallenge(today)}
              onClick={() => void run(() => demo.drainSkips('dave'), E.unlocksActive(today) ? 'Dave is out of skips — SOS posted!' : 'Dave is at 0 skips (rescues unlock May 1)')}
            >
              Drain Dave&apos;s skips
            </ChunkyButton>
            <ChunkyButton size="sm" tone="white" disabled={!E.isInChallenge(today)} onClick={() => void run(() => demo.drainSkips('me'), 'Your skips are drained 😬')}>
              Drain my skips
            </ChunkyButton>
            <ChunkyButton
              size="sm"
              tone="white"
              onClick={() => {
                if (window.confirm('Reset all demo data (your logs, friends, skips)?')) {
                  demo.reset()
                  notify('Demo data reset ✨', 'success')
                }
              }}
            >
              <RotateCcw className="size-4" /> Reset demo
            </ChunkyButton>
          </div>
        </div>
      ) : (
        <Notice tone="sky" title="Live Supabase mode">
          Before Jan 1, 2027 the server accepts any 2027 date, so the whole group can test with real data (wipe it before launch —
          see schema.sql). After launch only the real Manila date can be logged unless an admin sets app_config.preview_mode = true.
        </Notice>
      )}
    </div>
  )
}
