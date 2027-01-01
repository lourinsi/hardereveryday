import { ArrowRight, LifeBuoy } from 'lucide-react'
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { canBeSaved, dayTypeIn, findLogIn, groupNames, helpGroups, missionIn, savableDay, savesIn, whyNoMoreHelping, whyNoMoreSaves, whyNotSave } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { DoItButton } from './RescueSheet'
import { ChunkyButton, Notice, Sheet } from './ui'

const iconOf = (family: E.DayType) => (family === 'STRENGTH' ? '💪' : '🏃')

/** A friend's missed day: what it takes. It says what I have already done, so there is nothing to wait for. */
function SaveSheet({ friend, day, onClose }: { friend: Profile; day: E.ISODate; onClose: () => void }) {
  const { snapshot, me, today, groups, backend, run, celebrate, setSelectedDate, setTab } = useApp()
  const name = friend.display_name
  const short = E.formatShortDate(day)
  const mission = E.missionFor(day, dayTypeIn(snapshot, friend.id, day))
  const all = E.targetText(mission.family, mission.target)

  const why = whyNotSave(snapshot, friend, day, today)
  const ownDone = !E.isInChallenge(today) || E.isWorkoutDone(findLogIn(snapshot, me.id, today)?.status)
  const own = E.isInChallenge(today) ? missionIn(snapshot, me.id, today) : null

  const month = E.MONTH_NAMES[E.parseISODate(day).monthIndex]
  const counts = helpGroups(snapshot, friend.id, me.id, day, true)
  const { received } = savesIn(snapshot, friend.id, day, counts[0])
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
            {friend.status === 'LAST_CHANCE' && `It's ${name}'s last chance! `}
            You can only save it today, until {E.CUTOFF}.
          </p>
        </div>

        <ol className="space-y-2 text-sm font-bold">
          {own && (
            <li className="rounded-2xl border-2 border-line bg-white p-3">
              <div className="text-xs font-extrabold tracking-wide text-ink-soft uppercase">1 · Your own today</div>
              <div className="font-display text-base font-semibold">
                {iconOf(own.family)} {E.targetText(own.family, own.target)} {ownDone ? '✅' : '· not done yet'}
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
              {iconOf(mission.family)} {all}
            </div>
            <div className="text-xs text-ink-soft">or {E.targetText(mission.family === 'STRENGTH' ? 'CARDIO_CORE' : 'STRENGTH', mission.target)}, or any mix</div>
          </li>
        </ol>

        {why && ownDone && <Notice tone="amber" title={`You can't save ${name}'s ${short}`}>{why}</Notice>}
        <DoItButton title="🦸 I did it" disabled={!!why} onClick={save}>
          {all} on top of your own
          <br />
          You earn{' '}
          <b role="img" aria-label={E.rescueRewardText(day)}>
            +{E.rescueBonusOf(day)} 🪙
          </b>
          {E.isBossDay(day) && ', double for a Boss Day 🔒'}
        </DoItButton>
        {groups.length > 1 && counts.length > 0 && <p className="text-sm font-extrabold">👥 This saves {name} in {groupNames(snapshot, counts)}.</p>}
        <p className="text-xs font-semibold text-ink-soft">
          {month} so far: {name} saved {received}/{E.MAX_RESCUES_PER_MONTH}, you helped {given}/{E.MAX_RESCUES_PER_MONTH}
        </p>
      </div>
    </Sheet>
  )
}

/** "Save Leo's Apr 11 (💪 41 push-ups)", on the day after they missed it. `brief` fits on a small card. */
export function SaveDayButton({ person, brief = false }: { person: Profile; brief?: boolean }) {
  const { snapshot, today } = useApp()
  const [open, setOpen] = useState(false)
  const day = savableDay(snapshot, person, today)
  if (!day) return null
  const saves = whyNoMoreSaves(snapshot, person.id, day, true)
  const full = saves ?? whyNoMoreHelping(snapshot, day)
  // Also where I'm out of the groups we share: then it wouldn't count.
  if (!saves && !canBeSaved(snapshot, person.id, day, today)) return null
  const short = E.formatShortDate(day)
  const { family, target } = E.missionFor(day, dayTypeIn(snapshot, person.id, day))
  const label = full
    ? saves
      ? `Saved ${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} this month`
      : `You helped ${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} this month`
    : `Save ${brief ? short : `${person.display_name}'s ${short} (${iconOf(family)} ${E.targetText(family, target)})`}`
  return (
    <>
      <ChunkyButton tone={full ? 'white' : 'sos'} size="sm" disabled={!!full} title={full ?? undefined} className="max-w-full disabled:opacity-60" onClick={() => setOpen(true)}>
        <LifeBuoy className="size-4 shrink-0" /> <span className="min-w-0 text-left leading-tight">{label}</span>
      </ChunkyButton>
      {open && <SaveSheet friend={person} day={day} onClose={() => setOpen(false)} />}
    </>
  )
}
