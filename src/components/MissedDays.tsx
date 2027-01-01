import { Bot, Check, LifeBuoy, Moon, Ticket } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { dayList, waysOut } from '../lib/notifications'
import {
  askableIn,
  canBeSaved,
  cutoffPlan,
  dayTypeIn,
  findLogIn,
  fundsFor,
  groupNames,
  inGroups,
  lateDays,
  owedDays,
  playingIn,
  plannedRests,
  scheduledSkips,
  skipsUsedText,
  usedUpIn,
  whyNoMoreSaves,
} from '../lib/selectors'
import { useApp } from '../state/appContext'
import { GroupStandings } from './GroupStandings'
import { SkipAmount } from './SkipBadges'
import { Checkbox, ChunkyButton, Sheet } from './ui'

const skips = (n: number) => `${n} skip${n === 1 ? '' : 's'}`
const monthOf = (date: E.ISODate) => E.MONTH_NAMES[E.parseISODate(date).monthIndex]

/** The workout of that day. */
function Workout({ date }: { date: E.ISODate }) {
  const { snapshot, me } = useApp()
  const { family, target } = E.missionFor(date, dayTypeIn(snapshot, me.id, date))
  return (
    <p className="font-display text-base font-semibold">
      {family === 'STRENGTH' ? '💪' : '🏃'} {E.formatWeekdayDate(date)} · {E.targetText(family, target)}
    </p>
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
        placeholder={commented ? 'Note (optional)' : 'Add a note, e.g. phone was dead'}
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

/** Asks my friends to save yesterday's missed day, once, in every group that still waits for it. Nothing where that can't happen. */
function AskFriends({ date }: { date: E.ISODate }) {
  const { snapshot, me, today, backend, run, busy } = useApp()
  if (!canBeSaved(snapshot, me.id, date, today)) return null
  const day = E.formatShortDate(date)
  if (findLogIn(snapshot, me.id, date)?.save_asked_at) {
    return <p className="self-center text-sm font-extrabold text-sky-ink">🛟 Asked ✓ Waiting for a friend{askableIn(snapshot, date, true).length > 1 && ' from each group'}</p>
  }
  return (
    <ChunkyButton
      tone="white"
      size="sm"
      disabled={busy}
      onClick={() => void run(() => backend.askToSave(snapshot.groupId, date), `Asked your friends to save ${day} 🔔`)}
    >
      <LifeBuoy className="size-4" /> Ask a friend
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
      ? `Gives ${skipsUsedText(rest.expiring, rest.reserved)}${rest.date === today ? '. Then you work out today' : ''}`
      : funded
        ? `Only good for ${monthOf(rest.date)}, not ${monthOf(missed)}`
        : 'Has no skip to give'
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
  const cost = funds.cost > 1 && `A Boss Day 🔒 takes ${skips(funds.cost)}. `
  const have = free > 0 ? `You only have ${free} free.` : 'No free skips left.'
  const deadline = me.grace_deadline_date ? E.formatCutoff(me.grace_deadline_date) : ''
  return (
    <Sheet open onClose={onClose} title={`🪙 Use ${funds.cost > 1 ? skips(funds.cost) : 'a skip'} for ${day}`}>
      <div className="space-y-4">
        {covered ? (
          <p className="text-center font-display text-2xl font-semibold">
            −<SkipAmount expiring={plan.fromExpiring} reserved={plan.fromBanked} />
            {funds.cost > 1 && <span className="ml-2 text-sm text-amber-ink">🔒 Boss Day</span>}
          </p>
        ) : possible ? (
          <>
            <p className="font-semibold">
              {cost}
              {have} Cancel {funds.cost - free > 1 ? 'some planned rest days to use their skips' : 'a planned rest day to use its skip'}?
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
              {cost}
              {free > 0 ? have : 'No skips left for it 😬'}
              {funds.rests.length > 0 && ` Your planned ones aren't for ${monthOf(date)}.`}
            </p>
            {canBeSaved(snapshot, me.id, date, today) ? (
              <>
                <p className="text-sm font-bold">
                  A friend can still do it for you, today before {E.CUTOFF}.{me.status === 'GRACE' && ` Or log it late yourself, until ${deadline}.`}
                </p>
                <AskFriends date={date} />
              </>
            ) : (
              <p className="text-sm font-bold">
                {me.status === 'GRACE'
                  ? `You can still log it late, until ${deadline}.`
                  : `Friends can only save a day the day after, ${E.MAX_RESCUES_PER_MONTH} times a month.`}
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
  return (
    <section aria-label={`Was ${day} a rest day?`} className="space-y-3 rounded-[1.75rem] border-[3px] border-sky-pop/50 bg-sky-wash p-4">
      <div>
        <h3 className="font-display text-lg font-semibold text-sky-ink">👀 Forgot to log {day}, or did you rest?</h3>
        <p className="text-sm font-bold">
          {cost > 1 ? `${skips(cost)} cover` : 'A skip covers'} it for now. Log it by {E.formatCutoff(E.lateUntil(date))} to get {cost > 1 ? 'them' : 'it'} back.
        </p>
      </div>
      <div className="space-y-2.5 rounded-2xl bg-white p-3">
        <Workout date={date} />
        {logging ? (
          <LateForm date={date} success={`${day} is logged ✅ You got ${skips(cost)} back`} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <ChunkyButton tone="mint" size="sm" onClick={() => setLogging(true)}>
              <Check className="size-4" strokeWidth={3} /> I did it
            </ChunkyButton>
            <ChunkyButton
              tone="white"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => backend.keepAutoSkip(snapshot.groupId, date), `Rest day it is 😴 ${skips(cost)} used`)}
            >
              <Moon className="size-4" /> I rested, use {cost > 1 ? skips(cost) : 'the skip'}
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
      <GroupStandings person={me} date={date} />
      {open === 'late' && <LateForm date={date} success={`${E.formatShortDate(date)} is cleared ✅`} />}
      <div className="flex flex-wrap gap-2">
        {grace && open !== 'late' && (
          <ChunkyButton tone="mint" size="sm" onClick={() => setOpen('late')}>
            <Check className="size-4" strokeWidth={3} /> I did it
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
  const many = playingIn(snapshot, me.id).length > 1

  const { out, credits } = cutoffPlan(snapshot, me, today)
  const pulled = E.pulledDays(credits)
  // The rest day that is over at the same 4:00 AM gives up its skip last: that day is then missed too.
  const closing = E.addDays(deadline, -1)
  const paid =
    pulled.length > 0
      ? `the skip${pulled.length > 1 ? 's' : ''} of your rest day${pulled.length > 1 ? 's' : ''} on ${dayList(pulled)} ${pulled.length > 1 ? 'are' : 'is'} used.${
          pulled.includes(closing) ? ` Then ${closing === today ? 'today' : E.formatShortDate(closing)} is missed too, unless you work out.` : ''
        }`
      : credits.length > 0 && `${skips(credits.length)} ${credits.length > 1 ? 'are' : 'is'} used.`
  const gone =
    out.length > 0 &&
    `you're out${many ? ` of ${groupNames(snapshot, out)}` : ''} (libre food 🍕).${
      credits.length === 0 && plannedRests(snapshot.logs, me.id).length > 0 ? " Your planned skips aren't enough." : ''
    }`
  const otherwise = [gone, paid].filter(Boolean).join(gone && paid ? ' To stay in the rest, ' : '')

  // A friend can still save yesterday, today.
  const yesterday = E.addDays(today, -1)
  const day = E.formatShortDate(yesterday)
  const savable = !!activeGroup && owed.includes(yesterday)
  const full = savable ? usedUpIn(snapshot, me.id, yesterday, true) : []
  const noMore = savable ? whyNoMoreSaves(snapshot, me.id, yesterday, true) : null
  const save = () => void run(() => demo!.saveMe(snapshot.groupId), `A friend saved ${day} (demo) 🛟`)

  return (
    <section
      aria-label={grace ? 'Grace period' : 'Last chance'}
      className={cx('space-y-3 rounded-[1.75rem] border-[3px] p-4', grace ? 'border-amber-pop/70 bg-amber-wash' : 'border-sos/60 bg-sos-wash')}
    >
      <div>
        <h3 className={cx('font-display text-lg font-semibold', grace ? 'text-amber-ink' : 'text-sos-ink')}>
          {grace ? `⏳ You missed ${dayList(owed)}` : `🚨 Last chance: you missed ${dayList(owed)}`}
        </h3>
        <p className="text-sm font-extrabold">
          ⏰ Fix it by {E.formatCutoff(deadline)}
          {grace && <span className="text-ink-soft"> · Grace day {E.graceDay(today, me.grace_start_date ?? today)}/{E.GRACE_DAYS}</span>}
        </p>
        {!grace && <p className="text-sm font-bold">No grace period left, so no late log.</p>}
        {many && waysOut(snapshot, today, !!activeGroup).friend && <p className="text-sm font-bold">👥 A friend saves you in the groups you share.</p>}
      </div>
      <ul className="space-y-2">
        {owed.map((d) => (
          <MissedDay key={d} date={d} />
        ))}
      </ul>
      {noMore ? (
        <p className="text-sm font-bold">🛟 {noMore}</p>
      ) : (
        full.length > 0 && <p className="text-sm font-bold">🛟 {E.MAX_RESCUES_PER_MONTH}/{E.MAX_RESCUES_PER_MONTH} saves used this month{inGroups(snapshot, full)}.</p>
      )}
      {otherwise && <p className="text-sm font-extrabold">If nothing changes, {otherwise}</p>}
      {demo && savable && !noMore && (
        <ChunkyButton tone="white" size="sm" disabled={busy} onClick={save}>
          <Bot className="size-4" /> A friend saves {day}
        </ChunkyButton>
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
