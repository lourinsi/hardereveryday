import { Lock } from 'lucide-react' // PICTURE/VIDEO OFF: Video
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { dayList, dayPhrase, namesOf } from '../lib/notifications'
import {
  doneElsewhere,
  endingOf,
  findLogIn,
  graceUsed,
  hasAllHelpers,
  helpWillCount,
  helpersOf,
  helpingOn,
  isOpenLate,
  isWaiting,
  lacksSkipsFor,
  // PICTURE/VIDEO OFF: lacksVideo,
  nameOf,
  owedDays,
  perfectMonth,
  rescueForTarget,
  scheduledSkips,
  skipSpendText,
  skipsUsedText,
  summaryOfLog,
  walletOf,
} from '../lib/selectors'
import type { DailyLog, Profile, RescueRequest } from '../lib/types'
import { useApp } from '../state/appContext'
import { Mascot } from './Mascot'
import { ChunkyButton, Notice, Sheet, Toggle } from './ui'
// PICTURE/VIDEO OFF: import { VideoToggle } from './VideoToggle'

/** What a day without a workout came to: a rest day, one that skips covered at 4:00 AM, or a missed one paid for later. */
function restedAs(log: DailyLog, today: E.ISODate, sources: readonly E.ISODate[]): [title: string, text?: string] {
  const [skip, covers] = log.expiring_skips_used + log.banked_skips_used > 1 ? ['free skips', 'cover'] : ['a free skip', 'covers']
  switch (log.resolved_via) {
    case 'auto_skip':
      return ['Auto-skipped ⏰', `Not done by ${E.CUTOFF}, so ${skip} ${isOpenLate(log, today) ? `${covers} it for now` : 'paid for it'}`]
    case 'pulled_scheduled_skip':
      return ['Missed, but covered 🪝', `${sources.length > 0 ? `The skip${sources.length > 1 ? 's' : ''} for ${dayList(sources)}` : 'The skip of another rest day'} paid for it`]
    case 'missed_skip':
      return ['Missed, but covered 🪙', 'Paid for with a skip afterwards']
    default:
      return ['Rest day 😴']
  }
}

/**
 * Banner for a settled / special day: mine, or a friend's (read-only, from the Calendar's Date View).
 */
export function DayBanner({ date, log, person }: { date: E.ISODate; log: DailyLog | undefined; person: Profile }) {
  const { snapshot, me, today, activeGroup, otherGroups } = useApp()
  const isMe = person.id === me.id
  // PICTURE/VIDEO OFF (with isLive from useApp): ticking it off on the day itself, and on any settled day after it.
  // const settled = E.isSettledStatus(log?.status)
  // const canPost = isMe && (isLive(date) || (date < today && settled))
  // "Just me" has no group chat to send a picture/video to.
  // const videoToggle = activeGroup && log && <VideoToggle date={date} log={log} disabled={!canPost} />
  // const noVideo = canPost && !!log && lacksVideo(log) && !isOpenLate(log, today) && activeGroup && <p className="text-xs font-bold text-ink-soft">📹 No picture/video yet. It keeps your verified streak going.</p>

  // Days before someone was knocked out still show what they did.
  if (E.isOut(person.status) && (!person.eliminated_date || person.eliminated_date <= date)) {
    const forFun = E.isWorkoutDone(log?.status) && (
      <Notice tone="mint" icon={<span className="text-2xl">💪</span>} title="Worked out anyway, just for fun">
        {summaryOfLog(log)}
      </Notice>
    )
    return (
      <>
        <Notice
          tone={isMe ? 'sos' : 'slate'}
          icon={<span className="text-2xl">🍕</span>}
          title={isMe ? "Eliminated: you're out, libre food time!" : `${person.display_name} is eliminated and owes the group libre food`}
        >
          {person.eliminated_reason ?? 'Eliminated.'}
          {isMe && ' You can keep logging workouts for fun. Only the group’s owner can bring you back, in Rules → Group admin.'}
          {isMe && otherGroups.length > 0 && ` This only counts in ${activeGroup?.name ?? 'this group'}: your other group goes on.`}
        </Notice>
        {forFun}
      </>
    )
  }
  if (!log) return null
  if (log.status === 'SKIPPED') {
    const used = log.expiring_skips_used + log.banked_skips_used > 0 ? skipsUsedText(log.expiring_skips_used, log.banked_skips_used) : null
    const sources = snapshot.logs.filter((l) => l.user_id === person.id && l.pulled_for === date).map((l) => l.log_date)
    const [title, text] = restedAs(log, today, sources.sort())
    return (
      <section data-tour="rest" className="card flex flex-col items-center gap-3 p-5 text-center">
        <Mascot mood="sleepy" className="size-24" />
        <div className="font-display text-2xl font-semibold">{title}</div>
        <p className="text-sm font-bold text-ink-soft">{[text, used && `${used} used`, log.note].filter(Boolean).join(' · ')}</p>
        {/* PICTURE/VIDEO OFF: {videoToggle} {noVideo} */}
      </section>
    )
  }
  if (log.status === 'SAVED') {
    const r = rescueForTarget(snapshot, person.id, date)
    return (
      <section className="card flex flex-col items-center gap-3 p-5 text-center">
        <div className="text-5xl">{r?.late ? '🛟' : '🤝'}</div>
        <div className="font-display text-2xl font-semibold">
          {r?.late ? (isMe ? 'A friend saved you!' : `${person.display_name} was saved!`) : isMe ? 'A friend helped you!' : `${person.display_name} got help!`}
        </div>
        <p className="text-sm font-bold text-ink-soft">
          {r ? `${r.late ? 'Missed, and done the day after' : 'Carried'} by ${nameOf(snapshot, r.savior_1_id)}${r.savior_2_id ? ` + ${nameOf(snapshot, r.savior_2_id)}` : ''}.` : ''}
          {isMe && ' Pay the thank-you tax below.'}
        </p>
        {/* PICTURE/VIDEO OFF: {videoToggle} */}
      </section>
    )
  }
  if (log.status === 'MISSED') {
    const until = owedDays(snapshot, person.id).includes(date) && person.grace_deadline_date
    return (
      <Notice tone="sos" icon={<span className="text-2xl">❌</span>} title="Missed day">
        No workout, skip or help before {E.CUTOFF}.
        {until && !isMe && ` ${person.display_name} has until ${E.formatCutoff(until)} to sort it out.`}
      </Notice>
    )
  }
  if (E.isWorkoutDone(log.status)) {
    const special = log.status === 'SPECIAL_CLEARED'
    const later = log.resolved_via === 'grace_self'
    const title = special
      ? `DAY ${E.dayOfYear(date)} SPECIAL EVENT CLEARED! +3 reserved skips`
      : later
        ? 'Cleared, logged late'
        : log.resolved_via === 'elsewhere'
          ? 'Worked out in another group'
          : 'CLEARED! Day done.'
    return (
      <Notice tone={special ? 'violet' : 'mint'} icon={<span className="text-2xl">{special ? '🌟' : later ? '⏳' : '🎉'}</span>} title={title}>
        {[summaryOfLog(log), log.grace_note && `“${log.grace_note}”`, log.note].filter(Boolean).join(' · ')}
        {/* PICTURE/VIDEO OFF: {canPost && lacksVideo(log) && activeGroup && <span className="mt-1 block">📹 No picture/video yet. It&apos;s optional: tick “Sent picture/video to Group Chat!” once it&apos;s there.</span>} */}
      </Notice>
    )
  }
  return null
}

/** A rest day was scheduled here, but its skip had to pay for a missed day: it's a workout day again. */
export function PulledSkipNotice({ log, person }: { log: DailyLog; person: Profile }) {
  const { me } = useApp()
  if (!log.pulled_for || log.skip_planned) return null
  const mine = person.id === me.id
  return (
    <Notice tone="amber" icon={<span className="text-2xl">🪝</span>} title={`${mine ? 'Your' : `${person.display_name}'s`} skip for this day is gone`}>
      It went to the missed {E.formatShortDate(log.pulled_for)}, so {E.formatShortDate(log.log_date)} is an active workout day now.
    </Notice>
  )
}

/** Where the help I'm getting that day stands. The card itself is on the same page. */
function MyHelpLine({ r }: { r: RescueRequest }) {
  const { snapshot, world, isLive, activeGroup } = useApp()
  const helpers = namesOf(snapshot, helpersOf(r))
  const isToday = isLive(r.request_date)
  const done = isToday && helpWillCount(snapshot, r, (id) => doneElsewhere(world, snapshot.groupId, id, r.request_date))
  const text = isWaiting(r)
    ? `${helpers} offered to do this workout for you. Say yes or no above.`
    : !r.savior_1_id
      ? `You asked ${activeGroup?.name ?? 'your group'} for help. You get a 🔔 when someone takes it.`
      : hasAllHelpers(r)
        ? done
          ? `${helpers} did this workout for you. It counts by itself at ${E.CUTOFF}.`
          : `${helpers} will do this workout for you.${isToday ? ` It counts if they finish it before ${E.CUTOFF}.` : ''}`
        : `${helpers} is in, but this co-op still needs a second helper.`
  return <p className="text-sm font-extrabold text-sky-ink">🤝 {text}</p>
}

/** Use-a-skip / ask-for-help card for a PENDING day. */
export function SkipCard({ date }: { date: E.ISODate }) {
  const { snapshot, world, me, backend, run, today, canLog, busy, setSkipPlanned, savingSkips, activeGroup, openGroupSheet, practice, guest } = useApp()
  const [confirm, setConfirm] = useState(false)
  const info = E.getDayInfo(date)
  const wallet = walletOf(snapshot, me.id, date)
  const plan = E.planSkipSpend(info.skipCost, wallet)
  const sos = rescueForTarget(snapshot, me.id, date)
  const log = findLogIn(snapshot, me.id, date)
  const day = dayPhrase(date, today)
  const ask = () => {
    if (!activeGroup) return
    const asked = practice ? "That's how you ask for help! This was practice, so nobody hears about it." : `Asked ${activeGroup.name} for help ${day}. They each get a 🔔 🤝`
    void run(() => backend.requestRescue(date, activeGroup.id), asked)
  }

  const helping = helpingOn(snapshot, me.id, date)
  if (helping.length > 0) {
    return (
      <section data-tour="rest" className="card p-4">
        <div className="font-display text-lg font-semibold">🦸 No rest {day}</div>
        <p className="text-sm font-bold text-ink-soft">
          {helping.some((r) => r.accepted_at) ? "You're helping" : 'You offered to help'} {namesOf(snapshot, helping.map((r) => r.target_user_id))}, so your
          own workout counts too. To rest after all, step out of helping below.
        </p>
      </section>
    )
  }

  if (date > today || !canLog(date) || log?.skip_planned) {
    // Once the day has come, its skip isn't "scheduled" any more.
    const live = canLog(date)
    const skipLabel = live ? (date === today ? 'Skip today' : 'Skip this day') : log?.skip_planned ? 'Skip scheduled' : 'Schedule skip'
    // What this day uses alongside the other rest days I've scheduled (or would, if I tick it).
    const spend = scheduledSkips(snapshot, me.id, today, date).find((x) => x.date === date)
    // Can't add one there are no skips for; one that's already scheduled can always be unticked.
    const blocked = !log?.skip_planned && lacksSkipsFor(snapshot, me.id, today, date)
    const blockedWhy = info.isBoss
      ? `Not enough skips left: this Boss Day costs ${info.skipCost}.`
      : `You have no more skips for ${E.MONTH_NAMES[E.parseISODate(date).monthIndex]}.`
    return (
      <section data-tour="rest" className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex-1">
          <div className="font-display text-lg font-semibold">😴 {!live ? 'Plan a rest day?' : log?.skip_planned ? `Skipping ${date === today ? 'today' : E.formatWeekdayDate(date)}` : 'Need a rest day?'}</div>
          <p className="text-sm font-bold text-ink-soft">
            {log?.skip_planned
              ? `${live ? 'This is a rest day' : `Scheduled for ${E.formatWeekdayDate(date)}`}. Untick it before the day closes to get the skip${info.skipCost > 1 ? 's' : ''} back.`
              : `${live ? 'Take' : 'Schedule'} a ${info.skipCost}-skip rest day for ${E.formatWeekdayDate(date)}.`}
            {info.isBoss && ` The Month-End Boss Day costs ${E.BOSS_SKIP_COST} skips.`}
          </p>
          {blocked && (
            <p className="mt-1 text-sm font-extrabold text-sos-ink">
              🚫 {blockedWhy}
              {scheduledSkips(snapshot, me.id, today).length > 0 && ' Cancel another rest day to free some up.'}
            </p>
          )}
          {spend?.affordable && !blocked && (
            <p className="mt-1 text-sm font-extrabold text-sky-ink">
              {log?.skip_planned ? 'Set aside' : 'Will use'}: {skipSpendText(spend)}
            </p>
          )}
          {spend && !spend.affordable && !blocked && (
            <p className="mt-1 text-sm font-extrabold text-sos-ink">
              ⚠️ {spend.short} skip{spend.short === 1 ? '' : 's'} short. Unless you earn more or cancel another rest day, you&apos;ll have to work out.
            </p>
          )}
          {sos && (
            <div className="mt-1">
              <MyHelpLine r={sos} />
            </div>
          )}
          {activeGroup && !sos && !log?.skip_planned && (
            <button type="button" data-tour="rest-tap" disabled={busy} onClick={ask} className="mt-1 text-sm font-extrabold text-sky-ink underline underline-offset-2">
              🤝 Or ask a friend to do this workout
            </button>
          )}
        </div>
        <div data-tour="rest-tap" className="relative">
          <Toggle
            checked={!!log?.skip_planned}
            disabled={busy || blocked}
            hint={blocked ? blockedWhy : undefined}
            onChange={(next) => setSkipPlanned(date, next)}
            label={skipLabel}
          />
          {/* Fades in only when saving is slow. */}
          {savingSkips.has(date) && (
            <span role="status" className="absolute top-full left-0 animate-late text-[11px] font-bold text-ink-soft">
              Saving…
            </span>
          )}
        </div>
      </section>
    )
  }

  // This month's skips are still being added (a group I joined a moment ago).
  if (!wallet.hasWallet) return null

  if (plan.affordable) {
    const planned = scheduledSkips(snapshot, me.id, today)
    const held = planned.reduce((n, x) => n + (x.affordable ? x.cost : 0), 0)
    // Resting today can take the skips that rest days I scheduled are counting on.
    const left = scheduledSkips(snapshot, me.id, today, date).filter((x) => x.affordable)
    const broken = planned.filter((x) => x.affordable && !left.some((y) => y.date === x.date)).map((x) => x.date)
    // With every skip set aside, leaving today open isn't covered.
    const uncovered = !sos && !doneElsewhere(world, snapshot.groupId, me.id, date) && ['MISSED', 'OUT'].includes(endingOf(snapshot, me, today))
    return (
      <section data-tour="rest" className="card flex flex-col items-center gap-3 p-4 sm:flex-row">
        <div className="flex-1 text-center sm:text-left">
          <div className="font-display text-lg font-semibold">😴 Need a rest day?</div>
          <p className="text-sm font-bold text-ink-soft">
            Costs {info.skipCost} skip{info.skipCost > 1 ? 's' : ''}
            {info.isBoss && ' (Month-End Boss Day)'}
            {info.isSpecialEvent && ' · earns 0 (the Special Event earns +3)'} · you have {wallet.expiringLeft} expiring + {wallet.banked} reserved
            {held > 0 && ` · ${held} set aside for rest days you scheduled`}
          </p>
          {uncovered && (
            <p className="mt-1 text-sm font-extrabold text-sos-ink">⚠️ No skip is free to cover today by itself: if it isn&apos;t done by {E.CUTOFF}, it&apos;s a missed day.</p>
          )}
          {sos && <MyHelpLine r={sos} />}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <ChunkyButton data-tour="rest-tap" tone="white" onClick={() => setConfirm(true)}>
            {info.isBoss && <Lock className="size-4 text-amber-ink" />} Use {info.skipCost} skip{info.skipCost > 1 ? 's' : ''}
          </ChunkyButton>
          {activeGroup && !sos && (
            <ChunkyButton data-tour="rest-tap" tone="white" disabled={busy} onClick={ask}>
              🤝 Ask for help
            </ChunkyButton>
          )}
        </div>
        <Sheet open={confirm} onClose={() => setConfirm(false)} title="Take a rest day?">
          <div className="space-y-4">
            <p className="font-semibold">
              {E.formatWeekdayDate(date)} {info.isBoss ? `is a Month-End Boss Day 🔒 — resting costs ${E.BOSS_SKIP_COST} skips.` : 'costs 1 skip.'}
            </p>
            <ul className="space-y-1 text-sm font-bold">
              {plan.fromExpiring > 0 && <li>⏳ {plan.fromExpiring} expiring skip{plan.fromExpiring > 1 ? 's' : ''} (burn first)</li>}
              {plan.fromBanked > 0 && <li>🪙 {plan.fromBanked} reserved skip{plan.fromBanked > 1 ? 's' : ''}</li>}
            </ul>
            {broken.length > 0 && (
              <Notice tone="sos" icon={<span className="text-xl">⚠️</span>} title={`That leaves no skip for ${dayList(broken)}`}>
                You scheduled {broken.length > 1 ? 'those rest days' : 'that rest day'}. Rest today, and you have to work out then, unless you earn more skips.
              </Notice>
            )}
            {perfectMonth(snapshot, me.id, date, today) === 'ON_TRACK' && (
              <p className="text-sm font-extrabold text-amber-ink">
                🏅 You haven&apos;t used a skip this month. Resting gives up the +{E.PERFECT_MONTH_BONUS} reserved skip for a perfect{' '}
                {E.MONTH_NAMES[info.monthIndex]}.
              </p>
            )}
            {activeGroup && (
              <Notice tone="amber" icon={<span className="text-xl">🎟️</span>}>
                This uses your {activeGroup.name} skips only.
              </Notice>
            )}
            <div className="flex gap-2">
              <ChunkyButton tone="white" className="flex-1" onClick={() => setConfirm(false)}>
                Keep grinding
              </ChunkyButton>
              <ChunkyButton
                tone="sky"
                className="flex-1"
                disabled={busy}
                onClick={() => void run(() => backend.spendSkip(snapshot.groupId, date), (r) => r.message).then(() => setConfirm(false))}
              >
                Rest 😴
              </ChunkyButton>
            </div>
          </div>
        </Sheet>
      </section>
    )
  }
  const graceEnds = me.status === 'GRACE' ? me.grace_deadline_date : null
  const ifMissed =
    graceEnds && graceEnds > E.addDays(date, 1)
      ? `it is one more day to clear before ${E.formatCutoff(graceEnds)}`
      : graceUsed(snapshot, me.id, date)
        ? "only a friend can still save it, tomorrow: this month's grace period is used up"
        : `your ${E.GRACE_DAYS} grace days for this month start`
  return (
    <section data-tour="rest" className="card space-y-3 border-sos/60 bg-sos-wash/40 p-4">
      <div className="font-display text-lg font-semibold text-sos-ink">🆘 Not enough skips to rest today</div>
      <p className="text-sm font-bold text-ink">
        You have {wallet.expiringLeft} expiring + {wallet.banked} reserved{info.isBoss ? ` and this Boss Day costs ${E.BOSS_SKIP_COST}` : ''}.
        {guest ? ` Clear the mission by ${E.CUTOFF} or the day will count as missed.` : ' Clear the mission or ask a friend to carry you.'}
        {activeGroup && ` If it closes unfinished at ${E.CUTOFF}, ${ifMissed}.`}
      </p>
      {!sos && activeGroup && (
        <ChunkyButton data-tour="rest-tap" tone="sos" disabled={busy} onClick={ask}>
          Ask {activeGroup.emoji} {activeGroup.name} for help
        </ChunkyButton>
      )}
      {!sos && !activeGroup && !guest && (
        <ChunkyButton tone="violet" onClick={() => openGroupSheet('join')}>
          Join a group to ask for help
        </ChunkyButton>
      )}
      {sos && <MyHelpLine r={sos} />}
    </section>
  )
}
