import { ArrowRight, LifeBuoy, LogOut } from 'lucide-react'
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { namesOf } from '../lib/notifications'
import { dayTypeIn, findLogIn, helpersOf, missionIn, rescueForTarget, rescuesReceived, savableDay, stillIn, whyNotSave } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { ModeButton } from './RescueSheet'
import { ChunkyButton, Notice, Sheet } from './ui'

const kindOf = (family: E.DayType) => (family === 'STRENGTH' ? '💪 Strength' : '🏃 Cardio')

/** A friend's missed day: what it takes, all of it or half with someone else. It says what I have already done, so there is nothing to wait for. */
function SaveSheet({ friend, day, onClose }: { friend: Profile; day: E.ISODate; onClose: () => void }) {
  const { snapshot, me, today, backend, run, busy, celebrate, setSelectedDate, setTab } = useApp()
  const name = friend.display_name
  const short = E.formatShortDate(day)
  const mission = E.missionFor(day, dayTypeIn(snapshot, friend.id, day))
  const [share1, share2] = E.coopShares(E.loadFor(day))
  const fmt = (part: number) => E.formatLoad(mission.family, part)
  const all = E.targetText(mission.family, mission.target)

  const half = rescueForTarget(snapshot, friend.id, day)
  const mineDone = half?.savior_1_id === me.id
  const why = whyNotSave(snapshot, friend, day, today)
  const ownDone = !E.isInChallenge(today) || E.isWorkoutDone(findLogIn(snapshot, me.id, today)?.status)
  const own = E.isInChallenge(today) ? missionIn(snapshot, me.id, today) : null
  const cutoff = friend.grace_deadline_date && E.formatCutoff(friend.grace_deadline_date)

  const save = (mode: E.RescueMode) =>
    void run(
      () => backend.rescueMissedDay(snapshot.groupId, friend.id, day, mode),
      (r) => {
        if (r.status !== 'COMPLETED') return `Your half is in. A second friend has to do the rest before ${E.CUTOFF}`
        celebrate()
        return r.mode === 'SOLO' ? `You saved ${name}'s ${short}! ${E.rescueRewardText(day)} 🪙` : `${name}'s ${short} is saved! They pick who gets the ${E.rescueRewardText(day)}`
      },
    ).then((r) => r && onClose())

  return (
    <Sheet open onClose={onClose} title={`🛟 Save ${name}'s ${short}`}>
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-2xl border-2 border-sos/40 bg-sos-wash/60 p-3">
          <Avatar profile={friend} />
          <p className="text-sm font-bold">
            {name} missed {short}
            {friend.status === 'GRACE' ? ` and has until ${cutoff} to clear it.` : '. It is their last chance: without help it costs them a scheduled skip, or the game.'} You can
            save it today only, before {E.CUTOFF}.
          </p>
        </div>

        <ol className="space-y-2 text-sm font-bold">
          {own && (
            <li className="rounded-2xl border-2 border-line bg-white p-3">
              <div className="text-xs font-extrabold tracking-wide text-ink-soft uppercase">1 · Your own workout today</div>
              <div className="font-display text-base font-semibold">
                {kindOf(own.family)}: {E.targetText(own.family, own.target)} {ownDone ? '✅' : '· not done yet'}
              </div>
              {!ownDone && (
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    setSelectedDate(today)
                    setTab('today')
                  }}
                  className="mt-1 inline-flex items-center gap-1 text-sm font-extrabold text-sky-ink underline underline-offset-2"
                >
                  Finish it first <ArrowRight className="size-4" />
                </button>
              )}
            </li>
          )}
          <li className="rounded-2xl border-2 border-coral/60 bg-rose-50 p-3">
            <div className="text-xs font-extrabold tracking-wide text-ink-soft uppercase">
              {own && '2 · '}
              {name}&apos;s {E.formatWeekdayDate(day)}
            </div>
            <div className="font-display text-base font-semibold">
              {kindOf(mission.family)}: {all}
            </div>
            <div className="text-xs text-ink-soft">or {E.alternativesText(mission)}</div>
          </li>
        </ol>

        {why && ownDone && <Notice tone="amber" title={`You can't save ${name}'s ${short}`}>{why}</Notice>}
        {half && !mineDone && (
          <ModeButton tone="sky" title="🤝 I did the other half" disabled={!!why} onClick={() => save('COOP')}>
            {namesOf(snapshot, helpersOf(half))} already did {fmt(half.savior_1_share_units)}. You do the last <b>{fmt(half.savior_2_share_units)}</b>.
            <br />
            Reward: strictly <b>{E.rescueRewardText(day)} total</b>{E.isBossDay(day) && ', double for a Boss Day 🔒'}. {name} picks who gets it.
          </ModeButton>
        )}
        {(!half || mineDone) && (
          <ModeButton tone="coral" title={mineDone ? '🦸 I did the other half as well' : '🦸 I did all of it'} disabled={!!why} onClick={() => save('SOLO')}>
            {mineDone ? `${fmt(share2)} more` : all} on top of your own workout.
            <br />
            Reward: strictly <b>{E.rescueRewardText(day)}</b> for you{E.isBossDay(day) && ', double for a Boss Day 🔒'}.
          </ModeButton>
        )}
        {!half && (
          <ModeButton tone="sky" title="🤝 I did half (co-op)" disabled={!!why} onClick={() => save('COOP')}>
            You do {fmt(share1)}, and a second friend does the other {fmt(share2)} today.
            <br />
            Reward: strictly <b>{E.rescueRewardText(day)} total</b>{E.isBossDay(day) && ', double for a Boss Day 🔒'}. {name} picks who gets it.
          </ModeButton>
        )}
        {half && mineDone && (
          <ChunkyButton
            tone="white"
            size="sm"
            disabled={busy}
            onClick={() => void run(() => backend.cancelRescue(half.id).then(() => true), 'Your half is taken back').then((ok) => ok && onClose())}
          >
            <LogOut className="size-4" /> Take my half back
          </ChunkyButton>
        )}
        <p className="text-xs font-semibold text-ink-soft">
          This settles {short} only: {name}
          {own ? ` still has to do today (${E.formatShortDate(today)}) themselves` : ''}
          {own ? ', and owes' : ' owes'} a thank-you Story. Friends can save {E.MAX_RESCUES_PER_MONTH} days a month for someone, and{' '}
          {rescuesReceived(snapshot, friend.id, day)} of {name}&apos;s for {E.MONTH_NAMES[E.parseISODate(day).monthIndex]} {rescuesReceived(snapshot, friend.id, day) === 1 ? 'is' : 'are'} used.
        </p>
      </div>
    </Sheet>
  )
}

/** "Save Leo's Apr 11 (Strength: 41 push-ups)", on the day after they missed it. `brief` fits on a small card. */
export function SaveDayButton({ person, brief = false }: { person: Profile; brief?: boolean }) {
  const { snapshot, me, today } = useApp()
  const [open, setOpen] = useState(false)
  const day = savableDay(snapshot, person, today)
  if (!day || !stillIn(snapshot, me.id)) return null
  const short = E.formatShortDate(day)
  const { family, target } = E.missionFor(day, dayTypeIn(snapshot, person.id, day))
  const full = rescuesReceived(snapshot, person.id, day) >= E.MAX_RESCUES_PER_MONTH
  const half = rescueForTarget(snapshot, person.id, day)
  const label = full
    ? `${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} ${brief ? '' : 'monthly '}rescues used`
    : half?.savior_1_id === me.id
      ? `You did half of ${short}`
      : `${half ? 'Finish saving' : 'Save'} ${brief ? short : `${person.display_name}'s ${short} (${family === 'STRENGTH' ? 'Strength' : 'Cardio'}: ${E.targetText(family, target)})`}`
  return (
    <>
      <ChunkyButton tone={full ? 'white' : 'sos'} size="sm" disabled={full} className="max-w-full disabled:opacity-60" onClick={() => setOpen(true)}>
        <LifeBuoy className="size-4 shrink-0" /> <span className="min-w-0 text-left leading-tight">{label}</span>
      </ChunkyButton>
      {open && <SaveSheet friend={person} day={day} onClose={() => setOpen(false)} />}
    </>
  )
}
