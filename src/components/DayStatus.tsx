import { Lock, Video } from 'lucide-react'
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { findLogIn, nameOf, rescueForTarget, summaryOfLog, walletOf } from '../lib/selectors'
import type { DailyLog, Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Mascot } from './Mascot'
import { ChunkyButton, Notice, Sheet, Toggle } from './ui'

/**
 * Banner for a settled / special day: mine, or a friend's (read-only, from the Calendar's Date View).
 * Only my own day, on the day itself, gets a live GC video toggle.
 */
export function DayBanner({ date, log, person }: { date: E.ISODate; log: DailyLog | undefined; person: Profile }) {
  const { snapshot, me, backend, run, canLog } = useApp()
  const isMe = person.id === me.id
  const editable = isMe && canLog(date)
  // A friend's days before they were knocked out still show what they did.
  const out = person.status === 'ELIMINATED' && (isMe || !person.eliminated_date || person.eliminated_date <= date)
  if (out) {
    return isMe ? (
      <Notice tone="sos" icon={<span className="text-2xl">🍕</span>} title="You're out — libre food time!">
        {me.eliminated_reason ?? 'Eliminated.'} An admin can reinstate you from Rules → Group if this was a mistake.
      </Notice>
    ) : (
      <Notice tone="slate" icon={<span className="text-2xl">🍕</span>} title={`${person.display_name} is out — owes the group libre food`}>
        {person.eliminated_reason ?? 'Eliminated.'}
      </Notice>
    )
  }
  if (!log) return null
  const videoToggle = (
    <Toggle
      checked={log.video_posted}
      disabled={!editable}
      onChange={(next) => void run(() => backend.setVideoPosted(date, next), next ? 'Video check-in ✓' : undefined)}
      label="Sent video to Group Chat!"
    />
  )
  if (log.status === 'SKIPPED') {
    const used = log.expiring_skips_used + log.banked_skips_used
    return (
      <section className="card flex flex-col items-center gap-3 p-5 text-center">
        <Mascot mood="sleepy" className="size-24" />
        <div className="font-display text-2xl font-semibold">Rest day 😴</div>
        <p className="text-sm font-bold text-ink-soft">
          Used {used} skip{used === 1 ? '' : 's'} ({log.expiring_skips_used} expiring{log.banked_skips_used ? ` + ${log.banked_skips_used} reserved` : ''})
          {log.note ? ` · ${log.note}` : ''}
        </p>
        {videoToggle}
        {!log.video_posted && editable && <p className="text-xs font-bold text-sos-ink">Rest days still need a GC video before midnight!</p>}
      </section>
    )
  }
  if (log.status === 'SAVED') {
    const r = rescueForTarget(snapshot, person.id, date)
    return (
      <section className="card flex flex-col items-center gap-3 p-5 text-center">
        <div className="text-5xl">🤝</div>
        <div className="font-display text-2xl font-semibold">{isMe ? 'You were saved!' : `${person.display_name} was saved!`}</div>
        <p className="text-sm font-bold text-ink-soft">
          {r ? `Carried by ${nameOf(snapshot, r.savior_1_id)}${r.savior_2_id ? ` + ${nameOf(snapshot, r.savior_2_id)}` : ''}.` : ''}
          {isMe && ' Pay the thank-you tax below and post your GC video.'}
        </p>
        {videoToggle}
      </section>
    )
  }
  if (log.status === 'MISSED') {
    return (
      <Notice tone="sos" icon={<span className="text-2xl">❌</span>} title="Missed day">
        No workout, skip or rescue before midnight.
      </Notice>
    )
  }
  if (E.isWorkoutDone(log.status)) {
    const look = {
      CLEARED: { tone: 'mint', icon: '🎉', title: 'CLEARED! Day done.' },
      SPECIAL_CLEARED: { tone: 'violet', icon: '🌟', title: `DAY ${E.dayOfYear(date)} SPECIAL EVENT CLEARED! +3 reserved skips` },
    } as const
    const l = look[log.status as keyof typeof look]
    return (
      <Notice tone={l.tone} icon={<span className="text-2xl">{l.icon}</span>} title={l.title}>
        {summaryOfLog(log)}
        {log.note ? ` · ${log.note}` : ''}
        {!log.video_posted && editable && <span className="mt-1 block text-sos-ink">📹 Toggle “Sent video to Group Chat!” before midnight.</span>}
      </Notice>
    )
  }
  return null
}

/** Use-a-skip / SOS card for a PENDING day. */
export function SkipCard({ date }: { date: E.ISODate }) {
  const { snapshot, me, backend, run, today, canLog, busy } = useApp()
  const [confirm, setConfirm] = useState(false)
  const info = E.getDayInfo(date)
  const wallet = walletOf(snapshot, me.id, date)
  const plan = E.planSkipSpend(info.skipCost, wallet)
  const sos = rescueForTarget(snapshot, me.id, date)
  const log = findLogIn(snapshot, me.id, date)

  if (date > today || !canLog(date) || log?.skip_planned) {
    return (
      <section className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex-1">
          <div className="font-display text-lg font-semibold">😴 Plan a rest day?</div>
          <p className="text-sm font-bold text-ink-soft">
            {log?.skip_planned
              ? `Scheduled for ${E.formatWeekdayDate(date)}. Untick it before the day closes to cancel.`
              : `Schedule a ${info.skipCost}-skip rest day for ${E.formatWeekdayDate(date)}. Nothing is charged now.`}
            {info.isBoss && ` Month-End Boss Days cost ${E.BOSS_SKIP_COST} skips.`}
          </p>
        </div>
        <Toggle
          checked={!!log?.skip_planned}
          disabled={busy}
          onChange={(next) =>
            void run(
              () => backend.setSkipPlanned(date, next),
              next ? 'Skip scheduled — untick it before the day closes to cancel.' : 'Planned skip cancelled.',
            )
          }
          label={log?.skip_planned ? 'Skip scheduled' : 'Schedule skip'}
        />
      </section>
    )
  }

  if (plan.affordable) {
    return (
      <section className="card flex flex-col items-center gap-3 p-4 sm:flex-row">
        <div className="flex-1 text-center sm:text-left">
          <div className="font-display text-lg font-semibold">😴 Need a rest day?</div>
          <p className="text-sm font-bold text-ink-soft">
            Costs {info.skipCost} skip{info.skipCost > 1 ? 's' : ''}
            {info.isBoss && ' (Month-End Boss Day)'}
            {info.isSpecialEvent && ' · earns 0 (the Special Event earns +3)'} · you have {wallet.expiringLeft} expiring + {wallet.banked} reserved
          </p>
        </div>
        <ChunkyButton tone="white" onClick={() => setConfirm(true)}>
          {info.isBoss && <Lock className="size-4 text-amber-ink" />} Use {info.skipCost} skip{info.skipCost > 1 ? 's' : ''}
        </ChunkyButton>
        <Sheet open={confirm} onClose={() => setConfirm(false)} title="Take a rest day?">
          <div className="space-y-4">
            <p className="font-semibold">
              {E.formatWeekdayDate(date)} {info.isBoss ? `is a Month-End Boss Day 🔒 — resting costs ${E.BOSS_SKIP_COST} skips.` : 'costs 1 skip.'}
            </p>
            <ul className="space-y-1 text-sm font-bold">
              {plan.fromExpiring > 0 && <li>⏳ {plan.fromExpiring} expiring skip{plan.fromExpiring > 1 ? 's' : ''} (burn first)</li>}
              {plan.fromBanked > 0 && <li>🪙 {plan.fromBanked} reserved skip{plan.fromBanked > 1 ? 's' : ''}</li>}
            </ul>
            <Notice tone="amber" icon={<Video className="size-5" />}>
              You still need to post your GC video today — every day status counts.
            </Notice>
            <div className="flex gap-2">
              <ChunkyButton tone="white" className="flex-1" onClick={() => setConfirm(false)}>
                Keep grinding
              </ChunkyButton>
              <ChunkyButton
                tone="sky"
                className="flex-1"
                onClick={() => void run(() => backend.spendSkip(date), (r) => r.message).then(() => setConfirm(false))}
              >
                Rest 😴
              </ChunkyButton>
            </div>
          </div>
        </Sheet>
      </section>
    )
  }
  return (
    <section className="card space-y-3 border-sos/60 bg-sos-wash/40 p-4">
      <div className="font-display text-lg font-semibold text-sos-ink">🆘 Not enough skips to rest today</div>
      <p className="text-sm font-bold text-ink">
        You have {wallet.expiringLeft} expiring + {wallet.banked} reserved{info.isBoss ? ` and this Boss Day costs ${E.BOSS_SKIP_COST}` : ''}.
        {info.unlocksActive ? ' Clear the mission or ask a friend to carry you.' : ' Clear the mission today — Save a Friend unlocks May 1.'}
      </p>
      {info.unlocksActive && !sos && (
        <ChunkyButton tone="sos" onClick={() => void run(() => backend.requestRescue(me.id, date), 'SOS posted! Your friends can claim your rescue 🆘')}>
          Ask friends to SAVE ME
        </ChunkyButton>
      )}
      {sos && <p className="text-sm font-extrabold text-sos-ink">Your SOS is live — see the rescue board below.</p>}
    </section>
  )
}

/** Explain a forgotten GC video (allowed until the end of the next day). */
export function VideoReasonCard({ log }: { log: DailyLog }) {
  const { backend, run, today } = useApp()
  const [text, setText] = useState(log.missed_video_reason ?? '')
  const deadline = E.videoReasonDeadline(log.log_date)
  const open = today >= log.log_date && today <= deadline
  return (
    <section className="card space-y-2 border-amber-pop/70 p-4">
      <div className="font-display text-lg font-semibold">📹 No GC video for {E.formatShortDate(log.log_date)}</div>
      <p className="text-sm font-bold text-ink-soft">
        {log.missed_video_reason
          ? `Reason on file: “${log.missed_video_reason}”`
          : open
            ? `Explain by end of ${E.formatShortDate(deadline)} or it counts as an elimination.`
            : 'The window to explain has closed.'}
      </p>
      {open && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => backend.setMissedVideoReason(log.log_date, text), 'Reason saved — the group will understand 🙏')
          }}
        >
          <input
            value={text}
            maxLength={280}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Phone died, sent it this morning"
            className="min-w-0 flex-1 rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-sm font-semibold"
          />
          <ChunkyButton type="submit" tone="amber" size="sm" disabled={!text.trim()}>
            Save
          </ChunkyButton>
        </form>
      )}
    </section>
  )
}
