import { Bot, Check, LifeBuoy, Moon, Ticket } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { dayList, namesOf, waysOut } from '../lib/notifications'
import {
  canBeSaved,
  cutoffPlan,
  dayTypeIn,
  findLogIn,
  friendsOf,
  fundsFor,
  helpersOf,
  lateDays,
  owedDays,
  plannedRests,
  rescueForTarget,
  rescuesReceived,
  scheduledSkips,
  skipsUsedText,
} from '../lib/selectors'
import { useApp } from '../state/appContext'
import { Checkbox, ChunkyButton, Sheet } from './ui'

const skips = (n: number) => `${n} skip${n === 1 ? '' : 's'}`
const monthOf = (date: E.ISODate) => E.MONTH_NAMES[E.parseISODate(date).monthIndex]

/** The workout of that day, and what would have done as well. */
function Workout({ date }: { date: E.ISODate }) {
  const { snapshot, me } = useApp()
  const mission = E.missionFor(date, dayTypeIn(snapshot, me.id, date))
  return (
    <div>
      <div className="font-display text-base font-semibold">
        {mission.family === 'STRENGTH' ? '💪' : '🏃'} {E.formatWeekdayDate(date)} · {E.targetText(mission.family, mission.target)}
      </div>
      <div className="text-xs font-bold text-ink-soft">or {E.alternativesText(mission)}</div>
    </div>
  )
}

/** "I did it": logs a day late. Just saying so isn't enough: it takes a note, or a comment that is on that day already. */
function LateForm({ date, success }: { date: E.ISODate; success: string }) {
  const { snapshot, me, backend, run, busy, celebrate } = useApp()
  const [note, setNote] = useState('')
  // PICTURE/VIDEO OFF: const [proof, setProof] = useState(false)
  const day = E.formatShortDate(date)
  const comment = findLogIn(snapshot, me.id, date)?.comment
  const commented = E.explainsLate('', comment)
  const ready = E.explainsLate(note, comment) // PICTURE/VIDEO OFF: proof || …
  return (
    <form
      className="space-y-2.5 rounded-2xl bg-cream p-3"
      onSubmit={(e) => {
        e.preventDefault()
        void run(
          () => backend.selfClearGraceDay(snapshot.groupId, date, note),
          () => {
            celebrate()
            return success
          },
        )
      }}
    >
      <input
        value={note}
        maxLength={280}
        aria-label={`Note about ${day}`}
        placeholder={commented ? 'Note (optional: your comment on that day is enough)' : 'Short note, e.g. did all of it, phone was dead'}
        onChange={(e) => setNote(e.target.value)}
        className="block w-full min-w-0 rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-base font-semibold"
      />
      {/* PICTURE/VIDEO OFF (with activeGroup from useApp)
      <div className="flex items-center gap-2.5 text-sm font-bold">
        <span className="text-ink-soft">or</span>
        <Checkbox checked={proof} onChange={setProof} label={`Proof of ${day} posted`} />
        <span>{activeGroup ? 'Proof posted in the group chat' : 'Proof posted'}</span>
      </div>
      */}
      <ChunkyButton type="submit" tone="mint" size="sm" disabled={busy || !ready}>
        <Check className="size-4" strokeWidth={3} /> Log {day}
      </ChunkyButton>
    </form>
  )
}

/** Asks my group to save yesterday's missed day, once. Nothing where that can't happen. */
function AskFriends({ date }: { date: E.ISODate }) {
  const { snapshot, me, today, backend, run, busy, activeGroup } = useApp()
  if (!activeGroup || friendsOf(snapshot).length === 0 || !canBeSaved(snapshot, me.id, date, today)) return null
  const day = E.formatShortDate(date)
  if (findLogIn(snapshot, me.id, date)?.save_asked_at) {
    return <p className="self-center text-sm font-extrabold text-sky-ink">🛟 Asked ✓ {day} counts as soon as a friend has done it</p>
  }
  return (
    <ChunkyButton
      tone="white"
      size="sm"
      disabled={busy}
      onClick={() => void run(() => backend.askToSave(snapshot.groupId, date), `Asked ${activeGroup.name} to save ${day}. They each get a 🔔`)}
    >
      <LifeBuoy className="size-4" /> Ask a friend to save it
    </ChunkyButton>
  )
}

/** One scheduled rest day to cancel, and what that gives a missed day. */
function RestOption({ rest, missed, checked, onChange }: { rest: E.MissedFunds['rests'][number]; missed: E.ISODate; checked: boolean; onChange: (next: boolean) => void }) {
  const { snapshot, me, today } = useApp()
  const gives = rest.expiring + rest.reserved
  const funded = scheduledSkips(snapshot, me.id, today).some((x) => x.date === rest.date && x.affordable)
  const day = E.formatWeekdayDate(rest.date)
  const text =
    gives > 0
      ? `Gives back ${skipsUsedText(rest.expiring, rest.reserved)}${rest.date === today ? '. Then you have to work out today' : ''}`
      : funded
        ? `Its skip is for ${monthOf(rest.date)} and can't pay for a day in ${monthOf(missed)}`
        : 'No skip is set aside for it, so there is nothing to give back'
  return (
    <li className={cx('flex items-center gap-3 rounded-2xl border-2 p-2.5', checked ? 'border-sky-pop bg-sky-wash' : 'border-line bg-white', gives === 0 && 'opacity-60')}>
      <Checkbox checked={checked} disabled={gives === 0} onChange={onChange} label={`Cancel the rest day on ${day}`} />
      <div className="min-w-0">
        <div className="font-display text-[15px] font-semibold">
          😴 {rest.date === today ? `Today, ${E.formatShortDate(rest.date)}` : day}
          {E.isBossDay(rest.date) && ' 🔒'}
        </div>
        <div className="text-xs font-bold text-ink-soft">{text}</div>
      </div>
    </li>
  )
}

/** A skip for a missed day: a free one, or those of scheduled rest days I tick off for it. With none left, a friend can still save it. */
function SkipSheet({ date, onClose }: { date: E.ISODate; onClose: () => void }) {
  const { snapshot, me, today, backend, run, busy } = useApp()
  const [ticked, setTicked] = useState<readonly E.ISODate[]>([])
  const funds = fundsFor(snapshot, me.id, today, date)
  const free = funds.expiring + funds.reserved
  const day = E.formatShortDate(date)
  const covered = E.payForMissed(funds, []).affordable
  // Only what is still scheduled: it can change while this is open.
  const cancel = covered ? [] : ticked.filter((d) => funds.rests.some((x) => x.date === d))
  const plan = E.payForMissed(funds, cancel)
  const possible = E.payForMissed(funds, funds.rests.map((x) => x.date)).affordable
  const rests = [...funds.rests].sort((a, b) => Number(b.expiring + b.reserved > 0) - Number(a.expiring + a.reserved > 0))
  const pay = () =>
    void run(
      () => backend.payMissedDay(snapshot.groupId, date, cancel).then(() => true),
      `${day} is covered (${skipsUsedText(plan.fromExpiring, plan.fromBanked)}).${cancel.length > 0 ? ` ${dayList(cancel)} ${cancel.length > 1 ? 'are workout days' : 'is a workout day'} again` : ''}`,
    ).then((ok) => ok && onClose())
  const cost = funds.cost > 1 ? `${day} was a Boss Day 🔒, so it costs ${skips(funds.cost)}.` : `${day} costs 1 skip.`
  const have = free > 0 ? `You only have ${free} free.` : 'You have no free skips left.'
  return (
    <Sheet open onClose={onClose} title={`🪙 Use ${funds.cost > 1 ? skips(funds.cost) : 'a skip'} for ${day}`}>
      <div className="space-y-4">
        {covered ? (
          <p className="font-semibold">
            {cost} It takes {skipsUsedText(plan.fromExpiring, plan.fromBanked)}, and {day} is settled.
          </p>
        ) : possible ? (
          <>
            <p className="font-semibold">
              {cost} {have} But you set some aside for rest days. Want to cancel {funds.cost - free > 1 ? 'some of these' : 'one of these'} and use {funds.cost - free > 1 ? 'those skips' : 'its skip'}?
            </p>
            <ul aria-label="Rest days" className="max-h-[42dvh] space-y-2 overflow-y-auto pr-1">
              {rests.map((x) => (
                <RestOption
                  key={x.date}
                  rest={x}
                  missed={date}
                  checked={cancel.includes(x.date)}
                  onChange={(on) => setTicked((list) => (on ? [...list, x.date].sort() : list.filter((d) => d !== x.date)))}
                />
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="font-semibold">
              {cost} {free > 0 ? have : "You don't have any skips left for it 😬"}
              {funds.rests.length > 0 && ` The ones you set aside for rest days can't pay for a day in ${monthOf(date)}.`}
            </p>
            {canBeSaved(snapshot, me.id, date, today) && friendsOf(snapshot).length > 0 ? (
              <>
                <p className="text-sm font-bold">
                  A friend can still save you: they do your {day} workout on top of their own, today before {E.CUTOFF}.
                  {me.status === 'GRACE' && ` Or do it yourself after all and log it late, before ${E.formatCutoff(me.grace_deadline_date ?? '')}.`}
                </p>
                <AskFriends date={date} />
              </>
            ) : (
              <p className="text-sm font-bold">
                {me.status === 'GRACE'
                  ? `Do it yourself after all and log it late, before ${E.formatCutoff(me.grace_deadline_date ?? '')}.`
                  : `Friends can only save a day on the day after it, and not more than ${E.MAX_RESCUES_PER_MONTH} a month.`}
              </p>
            )}
          </>
        )}
        <div className="flex gap-2">
          <ChunkyButton tone="white" className={possible ? 'shrink-0' : 'flex-1'} onClick={onClose}>
            {possible ? 'Not now' : 'Close'}
          </ChunkyButton>
          {possible && (
            <ChunkyButton tone="sky" className="flex-1" disabled={busy || !plan.affordable} onClick={pay}>
              {plan.affordable ? (cancel.length > 0 ? `Cancel ${cancel.length > 1 ? 'them' : 'it'}, use ${skips(funds.cost)}` : `Use ${skips(funds.cost)}`) : `Pick ${skips(plan.short)}${cancel.length > 0 ? ' more' : ''}`}
            </ChunkyButton>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/** A day that closed without a workout, but that a free skip covers for now: forgot to log it, or was it a rest day? */
function CoveredDay({ date }: { date: E.ISODate }) {
  const { snapshot, backend, run, busy } = useApp()
  const [logging, setLogging] = useState(false)
  const day = E.formatShortDate(date)
  const cost = E.skipCostOf(date)
  const [it, comes, covers] = cost > 1 ? ['them', 'come', 'cover'] : ['it', 'comes', 'covers']
  return (
    <section aria-label={`Was ${day} a rest day?`} className="space-y-3 rounded-[1.75rem] border-[3px] border-sky-pop/50 bg-sky-wash p-4">
      <div>
        <h3 className="font-display text-lg font-semibold text-sky-ink">👀 Forgot to log {day}, or did you rest?</h3>
        <p className="text-sm font-bold">
          It wasn&apos;t done by {E.CUTOFF}, so {skips(cost)} {covers} it for now. If you did work out, log it by {E.formatCutoff(E.lateUntil(date))} and{' '}
          {cost > 1 ? 'they' : 'it'} {comes} back.
        </p>
      </div>
      <div className="space-y-2.5 rounded-2xl bg-white p-3">
        <Workout date={date} />
        {logging ? (
          <LateForm date={date} success={`${day} is logged ✅ You got ${skips(cost)} back`} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <ChunkyButton tone="mint" size="sm" onClick={() => setLogging(true)}>
              <Check className="size-4" strokeWidth={3} /> I did it, log it late
            </ChunkyButton>
            <ChunkyButton
              tone="white"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => backend.keepAutoSkip(snapshot.groupId, date), `Rest day it is 😴 ${skips(cost)} used`)}
            >
              <Moon className="size-4" /> I rested, use {it === 'them' ? skips(cost) : 'the skip'}
            </ChunkyButton>
          </div>
        )}
      </div>
    </section>
  )
}

/** One missed day, with every way out that is left for it. */
function MissedDay({ date }: { date: E.ISODate }) {
  const { me } = useApp()
  const [open, setOpen] = useState<'late' | 'skip' | null>(null)
  const grace = me.status === 'GRACE'
  return (
    <li className="space-y-2.5 rounded-2xl bg-white p-3">
      <Workout date={date} />
      {open === 'late' && <LateForm date={date} success={`${E.formatShortDate(date)} is cleared ✅`} />}
      <div className="flex flex-wrap gap-2">
        {grace && open !== 'late' && (
          <ChunkyButton tone="mint" size="sm" onClick={() => setOpen('late')}>
            <Check className="size-4" strokeWidth={3} /> I did it, log it late
          </ChunkyButton>
        )}
        <ChunkyButton tone="white" size="sm" onClick={() => setOpen('skip')}>
          <Ticket className="size-4" /> Use {E.skipCostOf(date) > 1 ? skips(E.skipCostOf(date)) : 'a skip'}
        </ChunkyButton>
        <AskFriends date={date} />
      </div>
      {open === 'skip' && <SkipSheet date={date} onClose={() => setOpen(null)} />}
    </li>
  )
}

/** My missed days that still have to be sorted out: in the grace period, or on the last day for it. */
function OwedDays({ owed, deadline }: { owed: E.ISODate[]; deadline: E.ISODate }) {
  const { snapshot, me, today, demo, run, busy, activeGroup } = useApp()
  const grace = me.status === 'GRACE'
  const cutoff = E.formatCutoff(deadline)
  const it = owed.length > 1 ? 'them' : 'it'
  const ways = waysOut(snapshot, today, !!activeGroup)

  const plan = cutoffPlan(snapshot, me, today)
  const pulled = E.pulledDays(plan ?? [])
  // The rest day that is over at the same 4:00 AM gives up its skip last: that day is then missed too.
  const closing = E.addDays(deadline, -1)
  const otherwise = !plan
    ? `you're out (libre food 🍕).${plannedRests(snapshot.logs, me.id).length > 0 ? " The skips you set aside for rest days aren't enough to cover it, so they stay untouched." : ''}`
    : pulled.length > 0
      ? `the skip${pulled.length > 1 ? 's' : ''} for your rest day${pulled.length > 1 ? 's' : ''} on ${dayList(pulled)} ${pulled.length > 1 ? 'are' : 'is'} used for ${it}.${
          pulled.includes(closing) ? ` ${closing === today ? 'Today' : E.formatShortDate(closing)} is a missed day then too, unless you work out.` : ''
        }`
      : `${skips(plan.length)} ${plan.length > 1 ? 'are' : 'is'} used for ${it}.`

  // A friend can still save yesterday, today.
  const yesterday = E.addDays(today, -1)
  const half = rescueForTarget(snapshot, me.id, yesterday)
  const full = rescuesReceived(snapshot, me.id, yesterday) >= E.MAX_RESCUES_PER_MONTH
  const day = E.formatShortDate(yesterday)
  const friends = !activeGroup || !owed.includes(yesterday)
    ? null
    : full
      ? `${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} monthly rescues used, so friends can't save ${day}.`
      : half
        ? `${namesOf(snapshot, helpersOf(half))} did half of ${day}. A second friend has to do the rest before ${E.CUTOFF}.`
        : null
  const save = (mode: E.RescueMode) => void run(() => demo!.saveMe(snapshot.groupId, mode), `${day} is saved (demo) 🛟`)

  return (
    <section
      aria-label={grace ? 'Grace period' : 'Last chance'}
      className={cx('space-y-3 rounded-[1.75rem] border-[3px] p-4', grace ? 'border-amber-pop/70 bg-amber-wash' : 'border-sos/60 bg-sos-wash')}
    >
      <div>
        <h3 className={cx('font-display text-lg font-semibold', grace ? 'text-amber-ink' : 'text-sos-ink')}>
          {grace ? `⏳ You missed ${dayList(owed)}` : `🚨 Last chance: you missed ${dayList(owed)}`}
        </h3>
        <p className="text-sm font-bold">
          {grace
            ? `Forgot to log ${it}? Do it now and nothing is lost. Didn't work out? Use a skip${ways.friend ? ', ask a friend' : ''}, or do ${it} late on top of today's workout.`
            : `That month's grace period is used up, so ${it === 'them' ? 'they' : 'it'} can't be logged late any more.${
                ways.skips || ways.friend ? ` ${[ways.skips && 'Use a skip', ways.friend && 'Ask a friend to save it'].filter(Boolean).join(', or ').replace(', or Ask', ', or ask')}.` : ''
              }`}
        </p>
        <p className="mt-1 text-sm font-extrabold">
          {grace && `Grace day ${E.graceDay(today, me.grace_start_date ?? today)}/${E.GRACE_DAYS} · `}You have until {cutoff}
        </p>
      </div>
      <ul className="space-y-2">
        {owed.map((d) => (
          <MissedDay key={d} date={d} />
        ))}
      </ul>
      {friends && <p className="text-sm font-bold">🛟 {friends}</p>}
      <p className="text-sm font-extrabold">If nothing changes by then, {otherwise}</p>
      {demo && activeGroup && owed.includes(yesterday) && !full && (
        <div className="flex flex-wrap gap-2">
          <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => save('SOLO')}>
            <Bot className="size-4" /> A friend saves {day}
          </ChunkyButton>
          {!half && (
            <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => save('COOP')}>
              <Bot className="size-4" /> Two friends (co-op)
            </ChunkyButton>
          )}
        </div>
      )}
    </section>
  )
}

/** Everything about days that are over and weren't done: what is missed, and what a skip covers for now. */
export function MissedDays() {
  const { snapshot, me, today } = useApp()
  const owed = owedDays(snapshot, me.id)
  return (
    <>
      {owed.length > 0 && me.grace_deadline_date && <OwedDays owed={owed} deadline={me.grace_deadline_date} />}
      {lateDays(snapshot, me.id, today).map((d) => (
        <CoveredDay key={d} date={d} />
      ))}
    </>
  )
}
