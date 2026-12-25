import { FlaskConical, RotateCcw } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { cx } from '../lib/cx'
import { membersOf } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { ChunkyButton, Notice } from './ui'

function presetTone(iso: E.ISODate, active: boolean) {
  if (active) return 'border-violet-400 bg-violet-100 text-violet-900'
  const info = E.getDayInfo(iso)
  if (info.isSpecialEvent) return 'border-violet-200 bg-violet-50 text-ink'
  if (info.isBoss) return 'border-amber-pop/60 bg-amber-wash text-ink'
  if (info.isUnlockDay) return 'border-amber-pop/40 bg-white text-ink'
  return info.dayType === 'STRENGTH' ? 'border-sky-pop/40 bg-white text-ink' : 'border-mint-pop/50 bg-white text-ink'
}

/** Dev "time machine": jump the whole app to any 2027 date to test every rule today. */
export function PreviewDateSwitcher({ onDone }: { onDone?: () => void }) {
  const { previewDate, setPreviewDate, realToday, today, demo, run, notify, world, groups, snapshot, activeGroup, me } = useApp()
  // Demo Dave plays in Gym Bros (unless you've left it).
  const daves = groups.filter((g) => membersOf(world, g.id).some((m) => m.user_id === 'dave'))
  const drainDave = async () => {
    for (const g of daves) await demo?.drainSkips(g.id, 'dave')
  }
  const jump = (d: E.ISODate | null) => {
    if (d && demo && d < demo.getToday()) {
      notify('Jumped back in time — later demo days keep their data. Use “Reset Demo Data” for a clean timeline.', 'info')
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

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {E.PREVIEW_PRESETS.map((p) => {
          const info = E.getDayInfo(p.date)
          const active = previewDate === p.date
          return (
            <button
              key={p.date}
              type="button"
              onClick={() => jump(p.date)}
              aria-pressed={active}
              className={cx('btn-press rounded-2xl border-2 px-2.5 py-2 text-left shadow-[0_3px_0_0_var(--color-line)]', presetTone(p.date, active))}
            >
              <span className="flex items-baseline justify-between gap-1">
                <span className="font-display text-[15px] font-semibold whitespace-nowrap">
                  {E.WEEKDAY_SHORT[info.weekday]} {E.formatShortDate(p.date)}
                </span>
                <span className="text-[10px] font-extrabold whitespace-nowrap text-ink-soft uppercase">D{info.dayOfYear}</span>
              </span>
              <span className="block text-[11px] font-extrabold tracking-wide text-ink-soft uppercase">{p.tag}</span>
              <span className="block text-xs font-bold">
                {info.dayType === 'STRENGTH' ? '💪' : '🏃'} {E.previewHint(p.date)}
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
            Days you jump over are auto-cleared for you (⏩ autopilot). A day you leave PENDING is closed at “midnight” when you jump
            past it: finished if you already logged enough, else auto-skip if you can afford it, otherwise MISSED → eliminated.
          </p>
          <div className="flex flex-wrap gap-2">
            <ChunkyButton
              size="sm"
              tone="sos"
              disabled={!E.isInChallenge(today) || daves.length === 0}
              onClick={() => void run(drainDave, E.unlocksActive(today) ? `Dave is out of skips — SOS posted in ${daves.map((g) => g.name).join(' & ')}!` : 'Dave is at 0 skips (rescues unlock May 1)')}
            >
              Drain Dave&apos;s skips
            </ChunkyButton>
            <ChunkyButton size="sm" tone="white" disabled={!E.isInChallenge(today)} onClick={() => void run(() => demo.drainSkips(snapshot.groupId, me.id), `Your ${activeGroup?.name ?? 'own'} skips are drained 😬`)}>
              Drain my skips
            </ChunkyButton>
            <ChunkyButton
              size="sm"
              tone="white"
              onClick={() => {
                if (window.confirm('Reset Demo Data? Your logs, groups, the 4 sample friends and every skip start fresh.')) {
                  demo.reset()
                  notify('Demo data reset ✨', 'success')
                }
              }}
            >
              <RotateCcw className="size-4" /> Reset Demo Data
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
