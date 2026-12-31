import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { CUTOFF, isWorkoutDone, type ISODate } from '../lib/harderEveryday'
import { findLogIn, myDayIn, myLogIn, summaryOfLog } from '../lib/selectors'
import type { Group } from '../lib/types'
import { useApp } from '../state/appContext'
import { ChunkyButton } from './ui'

/**
 * Today only: how my other group's day stands. A workout finished in one of them counts in the other by itself once the
 * day closes, or right away with one tap; anything else doesn't. Shows nothing while both are open or both are done.
 */
export function OtherGroupsCard({ date }: { date: ISODate }) {
  const { otherGroups, isLive } = useApp()
  if (!isLive(date)) return null
  return otherGroups.map((g) => <OtherGroup key={g.id} group={g} date={date} />)
}

function OtherGroup({ group, date }: { group: Group; date: ISODate }) {
  const { world, snapshot, me, activeGroup, backend, run, busy, celebrate, setActiveGroup } = useApp()
  const here = snapshot.groupId
  const hereLog = findLogIn(snapshot, me.id, date)
  const hereDay = myDayIn(world, here, date)
  const thereDay = myDayIn(world, group.id, date)
  const there = `${group.emoji} ${group.name}`

  const copy = (from: string, to: string, name: string) =>
    void run(
      () => backend.copyWorkout(date, from, to).then(() => true),
      () => {
        celebrate()
        return `Counted in ${name} too ✅`
      },
    )
  const open = (
    <ChunkyButton tone="white" size="sm" onClick={() => setActiveGroup(group.id)}>
      Open {group.name} <ArrowRight className="size-4" />
    </ChunkyButton>
  )
  const card = (title: string, text: string, actions: ReactNode) => (
    <section aria-label={`Today in ${group.name}`} className="space-y-2.5 rounded-3xl border-2 border-violet-200 bg-violet-50 p-4">
      <div>
        <div className="font-display font-semibold text-violet-900">{title}</div>
        <p className="text-sm font-bold text-violet-700">{text}</p>
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </section>
  )

  // Not done here, but finished over there: bring it in.
  const thereLog = myLogIn(world, group.id, date)
  if ((hereDay === 'TODO' || hereDay === 'SKIP_PLANNED') && isWorkoutDone(thereLog?.status)) {
    return card(
      `You already worked out in ${there}`,
      `${summaryOfLog(thereLog)}. ${hereDay === 'SKIP_PLANNED' ? `It counts here at ${CUTOFF} instead of your skip, so you keep that.` : `No need to do it twice: it counts here by itself at ${CUTOFF}.`}`,
      <ChunkyButton tone="violet" size="sm" disabled={busy} onClick={() => copy(group.id, here, activeGroup?.name ?? 'this group')}>
        Count it here now
      </ChunkyButton>,
    )
  }

  // The rest is a nudge for once this group's day is settled.
  if (hereDay !== 'DONE' && hereDay !== 'OUT') return null
  if (thereDay === 'TODO') {
    const worked = isWorkoutDone(hereLog?.status)
    return card(
      worked ? `Not counted in ${there} yet` : `${there} still needs today`,
      worked
        ? `This workout counts there by itself at ${CUTOFF}, or right away if you like.`
        : hereDay === 'OUT'
          ? 'You’re still in the game there.'
          : 'Each group has its own day: a skip or a friend’s help here doesn’t cover it.',
      <>
        {worked && (
          <ChunkyButton tone="violet" size="sm" disabled={busy} onClick={() => copy(here, group.id, group.name)}>
            Count it there now
          </ChunkyButton>
        )}
        {open}
      </>,
    )
  }
  // PICTURE/VIDEO OFF
  // if (thereDay === 'VIDEO') {
  //   return card(
  //     `📹 No picture/video in ${there} yet`,
  //     'Your day there is done. It\'s optional, and each group chat gets its own.',
  //     <>
  //       <ChunkyButton
  //         tone="violet"
  //         size="sm"
  //         disabled={busy}
  //         onClick={() => void run(() => backend.setVideoPosted(group.id, date, true), `Picture/video check-in ✓ in ${group.name}`)}
  //       >
  //         Sent it there
  //       </ChunkyButton>
  //       {open}
  //     </>,
  //   )
  // }
  return null
}
