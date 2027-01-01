import { ArrowRight, LifeBuoy } from 'lucide-react'
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { dayTypeIn, findLogIn, missionIn, savableDay, savesIn, stillIn, whyNoMoreHelping, whyNoMoreSaves, whyNotSave } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { DoItButton } from './RescueSheet'
import { ChunkyButton, Notice, Sheet } from './ui'

const kindOf = (family: E.DayType) => (family === 'STRENGTH' ? '💪 Strength' : '🏃 Cardio')

/** A friend's missed day: what it takes. It says what I have already done, so there is nothing to wait for. */
function SaveSheet({ friend, day, onClose }: { friend: Profile; day: E.ISODate; onClose: () => void }) {
  const { snapshot, me, today, backend, run, celebrate, setSelectedDate, setTab } = useApp()
  const name = friend.display_name
  const short = E.formatShortDate(day)
  const mission = E.missionFor(day, dayTypeIn(snapshot, friend.id, day))
  const all = E.targetText(mission.family, mission.target)

  const why = whyNotSave(snapshot, friend, day, today)
  const ownDone = !E.isInChallenge(today) || E.isWorkoutDone(findLogIn(snapshot, me.id, today)?.status)
  const own = E.isInChallenge(today) ? missionIn(snapshot, me.id, today) : null
  const cutoff = friend.grace_deadline_date && E.formatCutoff(friend.grace_deadline_date)

  const month = E.MONTH_NAMES[E.parseISODate(day).monthIndex]
  const { received } = savesIn(snapshot, friend.id, day)
  const { given } = savesIn(snapshot, me.id, day)

  const save = () =>
    void run(
      () => backend.rescueMissedDay(snapshot.groupId, friend.id, day),
      () => {
        celebrate()
        return `You saved ${name}'s ${short}! ${E.rescueRewardText(day)} 🪙`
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
        <DoItButton title="🦸 I did it" disabled={!!why} onClick={save}>
          {all} on top of your own workout.
          <br />
          You get <b>{E.rescueRewardText(day)}</b>{E.isBossDay(day) && ', double for a Boss Day 🔒'}.
        </DoItButton>
        <p className="text-xs font-semibold text-ink-soft">
          This settles {short} only: {name}
          {own ? ` still has to do today (${E.formatShortDate(today)}) themselves` : ''}
          {own ? ', and owes' : ' owes'} a thank-you Story. Nobody is saved more than {E.MAX_RESCUES_PER_MONTH} times a month, and nobody saves more than {E.MAX_RESCUES_PER_MONTH} times.
          So far in {month}: {name} {received}/{E.MAX_RESCUES_PER_MONTH}, you {given}/{E.MAX_RESCUES_PER_MONTH}.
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
  const full = whyNoMoreSaves(snapshot, person.id, day) ?? whyNoMoreHelping(snapshot, day)
  const label = full
    ? savesIn(snapshot, person.id, day).received >= E.MAX_RESCUES_PER_MONTH
      ? `Saved ${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} this month`
      : `You helped ${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} this month`
    : `Save ${brief ? short : `${person.display_name}'s ${short} (${family === 'STRENGTH' ? 'Strength' : 'Cardio'}: ${E.targetText(family, target)})`}`
  return (
    <>
      <ChunkyButton tone={full ? 'white' : 'sos'} size="sm" disabled={!!full} title={full ?? undefined} className="max-w-full disabled:opacity-60" onClick={() => setOpen(true)}>
        <LifeBuoy className="size-4 shrink-0" /> <span className="min-w-0 text-left leading-tight">{label}</span>
      </ChunkyButton>
      {open && <SaveSheet friend={person} day={day} onClose={() => setOpen(false)} />}
    </>
  )
}
