// PICTURE/VIDEO OFF: import { Video } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import * as E from '../lib/harderEveryday'
import { dayList, dayPhrase, nameList, namesOf } from '../lib/notifications'
import {
  askableIn,
  endingOf,
  findLogIn,
  graceUsed,
  groupDays,
  helpWillCount,
  helpingOn,
  inGroups,
  isOpenLate,
  isSplitDay,
  isWaiting,
  lacksSkipsFor,
  // PICTURE/VIDEO OFF: lacksVideo,
  nameOf,
  owedDays,
  perfectMonth,
  playingIn,
  rescueForTarget,
  rescuesFor,
  scheduledSkips,
  uncoveredIn,
  walletOf,
  whyNoMoreSaves,
} from '../lib/selectors'
import type { DailyLog, Profile, RescueRequest } from '../lib/types'
import { useApp } from '../state/appContext'
import { GroupStandings } from './GroupStandings'
import { Mascot } from './Mascot'
import { SkipAmount } from './SkipBadges'
import { ChunkyButton, Notice, Sheet } from './ui'
// PICTURE/VIDEO OFF: import { VideoToggle } from './VideoToggle'

/** What a day without a workout came to: a rest day, one that skips covered at 4:00 AM, or a missed one paid for later. */
function restedAs(log: DailyLog, today: E.ISODate, sources: readonly E.ISODate[]): [title: string, text?: string] {
  switch (log.resolved_via) {
    case 'auto_skip':
      return ['Auto-skipped ⏰', isOpenLate(log, today) ? 'Covered for now' : undefined]
    case 'pulled_scheduled_skip':
      return ['Missed, but covered 🪝', sources.length > 0 ? `With the skip${sources.length > 1 ? 's' : ''} of ${dayList(sources)}` : 'With the skip of another rest day']
    case 'missed_skip':
      return ['Missed, but covered 🪙']
    default:
      return ['Rest day 😴']
  }
}

/** A day off, in one card. `tap`: the button that calls it off. */
function RestCard({ title, children, tap }: { title: string; children?: ReactNode; tap?: ReactNode }) {
  return (
    <section
      data-tour="rest"
      className="relative flex flex-col items-center gap-2 overflow-hidden rounded-[1.75rem] border-[3px] border-white bg-gradient-to-b from-indigo-50 to-sky-soft p-5 text-center shadow-[0_5px_0_0_#a5b4fc,0_18px_30px_-20px_rgba(49,46,129,0.5)]"
    >
      <div className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/40" />
      <Mascot mood="sleepy" className="size-28" />
      <h2 className="sticker relative font-display text-3xl leading-tight font-bold text-indigo-500">{title}</h2>
      {children && <div className="relative space-y-1 text-sm font-bold text-ink-soft">{children}</div>}
      {tap}
    </section>
  )
}

/**
 * A day without a workout of its own: rested, helped or missed, mine or a friend's (read-only, from the Calendar's Date View).
 * A finished one is the logger's (WorkoutLogger).
 */
export function DayBanner({ date, log, person }: { date: E.ISODate; log: DailyLog | undefined; person: Profile }) {
  const { snapshot, me, today, canPlan } = useApp()
  const isMe = person.id === me.id
  // PICTURE/VIDEO OFF (with isLive from useApp): ticking it off on the day itself, and on any settled day after it.
  // const settled = E.isSettledStatus(log?.status)
  // const canPost = isMe && (isLive(date) || (date < today && settled))
  // "Just me" has no group chat to send a picture/video to.
  // const videoToggle = activeGroup && log && <VideoToggle date={date} log={log} disabled={!canPost} />
  // const noVideo = canPost && !!log && lacksVideo(log) && !isOpenLate(log, today) && activeGroup && <p className="text-xs font-bold text-ink-soft">📹 No picture/video yet. It keeps your verified streak going.</p>

  // Days before someone was knocked out still show what they did.
  if (E.isOut(person.status) && (!person.eliminated_date || person.eliminated_date <= date)) {
    return (
      <Notice
        tone={isMe ? 'sos' : 'slate'}
        icon={<span className="text-2xl">🍕</span>}
        title={isMe ? 'You’re out: libre food time!' : `${person.display_name} is out and owes the group libre food`}
      >
        {person.eliminated_reason ?? 'Eliminated.'}
        {isMe && ' You can keep logging for fun. Only a group’s owner can bring you back.'}
      </Notice>
    )
  }
  if (!log) return null
  // My own, while it can still be called off, is on the card with the button for that (SkipCard).
  if (log.status === 'PENDING' && log.skip_planned && !(isMe && canPlan(date))) return <RestCard title={date > today ? 'Rest day planned' : 'Rest day'} />
  if (log.status === 'SKIPPED') {
    const sources = snapshot.logs.filter((l) => l.user_id === person.id && l.pulled_for === date).map((l) => l.log_date)
    const [title, text] = restedAs(log, today, sources.sort())
    return (
      <RestCard title={title}>
        {text && <p>{text}</p>}
        {log.expiring_skips_used + log.banked_skips_used > 0 && (
          <p>
            Used <SkipAmount expiring={log.expiring_skips_used} reserved={log.banked_skips_used} />
          </p>
        )}
        {log.note && <p>{log.note}</p>}
        {/* PICTURE/VIDEO OFF: {videoToggle} {noVideo} */}
      </RestCard>
    )
  }
  if (log.status === 'SAVED') {
    // Another friend for another group, if it took more than one.
    const saves = rescuesFor(snapshot, person.id, date).filter((x) => x.status === 'COMPLETED')
    const [r] = saves
    return (
      <section className="card flex flex-col items-center gap-2 p-5 text-center">
        <div className="text-5xl">{r?.late ? '🛟' : '🤝'}</div>
        <h2 className="font-display text-2xl font-semibold">
          {r ? nameList([...new Set(saves.map((x) => nameOf(snapshot, x.savior_1_id)))]) : 'A friend'} {r?.late ? 'saved' : 'helped'} {isMe ? 'you' : person.display_name}!
        </h2>
        {isMe && <p className="text-sm font-bold text-ink-soft">Thank them below 👇</p>}
        {isSplitDay(snapshot, person.id, date) && (
          <div className="w-full text-left">
            <GroupStandings person={person} date={date} />
          </div>
        )}
        {/* PICTURE/VIDEO OFF: {videoToggle} */}
      </section>
    )
  }
  if (log.status === 'MISSED') {
    const owed = owedDays(snapshot, person.id).includes(date)
    return (
      <>
        <Notice tone="sos" icon={<span className="text-2xl">❌</span>} title="Missed day">
          {owed && !isMe && person.grace_deadline_date && `${person.display_name} has until ${E.formatCutoff(person.grace_deadline_date)} to sort it out.`}
        </Notice>
        {/* My own, while it can still be sorted out, has this list on its card (MissedDays). */}
        {!(isMe && owed) && isSplitDay(snapshot, person.id, date) && <GroupStandings person={person} date={date} />}
      </>
    )
  }
  // PICTURE/VIDEO OFF: {canPost && lacksVideo(log) && activeGroup && <span className="mt-1 block">📹 No picture/video yet. It&apos;s optional: tick “Sent picture/video to Group Chat!” once it&apos;s there.</span>}
  return null
}

/** A rest day was scheduled here, but its skip had to pay for a missed day: it's a workout day again. */
export function PulledSkipNotice({ log, person }: { log: DailyLog; person: Profile }) {
  const { me } = useApp()
  if (!log.pulled_for || log.skip_planned) return null
  const mine = person.id === me.id
  return (
    <Notice tone="amber" icon={<span className="text-2xl">🪝</span>} title={`${mine ? 'Your' : `${person.display_name}’s`} skip moved to ${E.formatShortDate(log.pulled_for)}`}>
      So this is a workout day now.
    </Notice>
  )
}

/** Where the help I'm getting that day stands. The card itself is on the same page. */
function MyHelpLine({ r }: { r: RescueRequest }) {
  const { snapshot, isLive } = useApp()
  const helper = namesOf(snapshot, [r.savior_1_id])
  const isToday = isLive(r.request_date)
  const text = !r.savior_1_id
    ? 'You asked your friends for help.'
    : isWaiting(r)
      ? `${helper} offered to help. Say yes or no above.`
      : isToday && helpWillCount(snapshot, r)
        ? `${helper} did it for you! It counts at ${E.CUTOFF}.`
        : `${helper} will do this one for you.${isToday ? ` It counts once they finish, before ${E.CUTOFF}.` : ''}`
  return <p className="text-center text-sm font-extrabold text-sky-ink">🤝 {text}</p>
}

/** The same when it isn't the same in all my groups: a line for each. */
function MyHelp({ date }: { date: E.ISODate }) {
  const { snapshot, me } = useApp()
  const r = rescueForTarget(snapshot, me.id, date)
  if (!r) return null
  return isSplitDay(snapshot, me.id, date) ? <GroupStandings person={me} date={date} /> : <MyHelpLine r={r} />
}

/** Rest, or ask a friend: for a day of mine that isn't done yet. */
export function SkipCard({ date }: { date: E.ISODate }) {
  const { snapshot, me, backend, run, today, canLog, busy, setSkipPlanned, savingSkips, activeGroup, openGroupSheet, practice, guest } = useApp()
  const [confirm, setConfirm] = useState(false)
  const info = E.getDayInfo(date)
  const wallet = walletOf(snapshot, me.id, date)
  const plan = E.planSkipSpend(info.skipCost, wallet)
  const log = findLogIn(snapshot, me.id, date)
  // Each group needs a helper of its own, unless a friend is in more of them.
  const alone = groupDays(snapshot, me.id, date).filter((x) => x.state === 'OPEN')
  const askable = askableIn(snapshot, date, false)
  const canAsk = !!activeGroup && alone.some((x) => askable.includes(x.group.id))
  const noMoreSaves = canAsk ? null : whyNoMoreSaves(snapshot, me.id, date, false)
  const month = E.MONTH_NAMES[info.monthIndex]
  const ask = () => {
    if (!activeGroup) return
    const asked = practice ? 'That’s how you ask for help! Just practice, so nobody hears about it.' : `Asked your friends for help ${dayPhrase(date, today)} 🤝`
    void run(() => backend.requestRescue(date, activeGroup.id), asked)
  }

  const helping = helpingOn(snapshot, me.id, date)
  if (helping.length > 0) {
    return (
      <p data-tour="rest" className="card px-4 py-3 text-center text-sm font-extrabold text-ink">
        🦸 {helping.some((r) => r.accepted_at) ? 'You’re helping' : 'You offered to help'} {nameList(helping.map((r) => nameOf(snapshot, r.target_user_id)))}, so no rest for you!
      </p>
    )
  }

  if (log?.skip_planned) {
    const spend = scheduledSkips(snapshot, me.id, today, date).find((x) => x.date === date)
    return (
      <RestCard
        title={canLog(date) ? 'Rest day' : 'Rest day planned'}
        tap={
          <div data-tour="rest-tap" className="relative mt-1">
            <ChunkyButton tone="white" disabled={busy} onClick={() => setSkipPlanned(date, false)}>
              💪 Work out instead
            </ChunkyButton>
            {/* Fades in only when saving is slow. */}
            {savingSkips.has(date) && (
              <span role="status" className="absolute inset-x-0 top-full animate-late pt-1 text-[11px] font-bold text-ink-soft">
                Saving…
              </span>
            )}
          </div>
        }
      >
        {spend?.affordable && (
          <p>
            Uses <SkipAmount expiring={spend.fromExpiring} reserved={spend.fromBanked} />
          </p>
        )}
        {spend && !spend.affordable && (
          <p className="text-sos-ink">
            ⚠️ {spend.short} skip{spend.short === 1 ? '' : 's'} short. Earn more, or you’ll have to work out.
          </p>
        )}
        <MyHelp date={date} />
      </RestCard>
    )
  }

  /** Resting today is paid right away. Any later day, also one that opened at midnight, waits until it closes. */
  const live = date <= today && canLog(date)
  // This month's skips are still being added (a group I joined a moment ago).
  if (live && !wallet.hasWallet) return null
  const blocked = live ? !plan.affordable : lacksSkipsFor(snapshot, me.id, today, date)
  const planned = live ? scheduledSkips(snapshot, me.id, today) : []
  // Resting today can take the skips that rest days I scheduled are counting on.
  const kept = live ? scheduledSkips(snapshot, me.id, today, date).filter((x) => x.affordable) : []
  const broken = planned.filter((x) => x.affordable && !kept.some((y) => y.date === x.date)).map((x) => x.date)
  // With every skip set aside, leaving today open isn't covered.
  const uncovered = live && !blocked && (!activeGroup || alone.length > 0) && ['MISSED', 'OUT'].includes(endingOf(snapshot, me, today))
  const without = uncoveredIn(snapshot, me.id, date)
  const where = without.length < playingIn(snapshot, me.id).length ? inGroups(snapshot, without) : ''
  const graceEnds = me.status === 'GRACE' ? me.grace_deadline_date : null
  const ifMissed =
    graceEnds && graceEnds > E.addDays(date, 1)
      ? `One more to fix by ${E.formatCutoff(graceEnds)}`
      : graceUsed(snapshot, me.id, date)
        ? 'Only a friend can still save it, tomorrow'
        : `Your ${E.GRACE_DAYS} grace days start`
  return (
    <section data-tour="rest" className="space-y-2">
      <div className="flex gap-2">
        <ChunkyButton
          data-tour="rest-tap"
          tone="white"
          className="flex-1 whitespace-nowrap"
          disabled={busy || blocked}
          onClick={() => (live ? setConfirm(true) : setSkipPlanned(date, true))}
        >
          😴 Rest
          <span className="text-sm text-ink-soft">
            {info.skipCost} skip{info.skipCost > 1 ? 's' : ''}
          </span>
        </ChunkyButton>
        {canAsk && (
          <ChunkyButton data-tour="rest-tap" tone={live && blocked ? 'sos' : 'white'} className="flex-1 whitespace-nowrap" disabled={busy} onClick={ask}>
            🤝 Get help
          </ChunkyButton>
        )}
      </div>
      {blocked && (
        <p className="text-center text-sm font-extrabold text-sos-ink">
          🚫 {info.isBoss ? `Resting on a Boss Day takes ${info.skipCost} skips` : `No skips left for ${month}`}
          {scheduledSkips(snapshot, me.id, today).length > 0 && '. Cancel a planned rest to free some up'}
          {live && (activeGroup ? `. Not done by ${E.CUTOFF}? ${ifMissed}` : `. Not done by ${E.CUTOFF} is a missed day`)}.
        </p>
      )}
      {uncovered && <p className="text-center text-sm font-extrabold text-sos-ink">⚠️ No free skip covers today: not done by {E.CUTOFF} is a missed day{where}.</p>}
      {noMoreSaves && <p className="text-center text-sm font-bold text-ink-soft">{noMoreSaves}</p>}
      <MyHelp date={date} />
      {live && blocked && !activeGroup && !guest && (
        <ChunkyButton tone="violet" size="sm" className="w-full" onClick={() => openGroupSheet('join')}>
          Join a group to get help
        </ChunkyButton>
      )}
      <Sheet open={confirm} onClose={() => setConfirm(false)} title="😴 Rest today?">
        <div className="space-y-4">
          <p className="text-center font-display text-2xl font-semibold">
            −<SkipAmount expiring={plan.fromExpiring} reserved={plan.fromBanked} />
            {info.isBoss && <span className="ml-2 text-sm text-amber-ink">🔒 Boss Day</span>}
          </p>
          {broken.length > 0 && (
            <Notice tone="sos" icon={<span className="text-xl">⚠️</span>} title={`That leaves no skip for ${dayList(broken)}`}>
              You’ll have to work out then, unless you earn more.
            </Notice>
          )}
          {perfectMonth(snapshot, me.id, date, today) === 'ON_TRACK' && (
            <p className="text-center text-sm font-extrabold text-amber-ink">
              🏅 It ends your perfect {month} (+{E.PERFECT_MONTH_BONUS} 🪙).
            </p>
          )}
          <div className="flex gap-2">
            <ChunkyButton tone="white" className="flex-1" onClick={() => setConfirm(false)}>
              Keep going 💪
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
