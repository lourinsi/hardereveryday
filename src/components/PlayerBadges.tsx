import { Undo2 } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { isOwner, rescuesReceived } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { ChunkyButton, Pill, Sheet, type Tone } from './ui'

function statusOf(p: Profile, today: E.ISODate): { tone: Tone; label: string } {
  switch (p.status) {
    case 'GRACE':
      return { tone: 'amber', label: `⏳ Grace ${E.graceDay(today, p.grace_start_date ?? today)}/${E.GRACE_DAYS}` }
    case 'LAST_CHANCE':
      return { tone: 'sos', label: '🚨 Last chance' }
    case 'ELIMINATED':
      return { tone: 'slate', label: '🍕 Eliminated' }
    default:
      return { tone: 'mint', label: 'Active' }
  }
}

/** Where someone stands in the group on screen, plus Revived for good once the owner has brought them back. `brief` leaves out what isn't special. */
export function StatusPills({ person, brief = false }: { person: Profile; brief?: boolean }) {
  const { today } = useApp()
  const { tone, label } = statusOf(person, today)
  return (
    <>
      {(!brief || E.owesDays(person.status)) && <Pill tone={tone}>{label}</Pill>}
      {person.revived_count > 0 && <Pill tone="violet">💪 Revived{person.revived_count > 1 && ` ×${person.revived_count}`}</Pill>}
    </>
  )
}

const CHIP = 'inline-flex shrink-0 items-center gap-1 rounded-full border-2 px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap'

// PICTURE/VIDEO OFF
// /** 📹 Verified group chat pictures/videos in a row. A settled day without one starts it over. `mini` is only the number. */
// export function VideoStreak({ person, mini = false, className }: { person: Profile; mini?: boolean; className?: string }) {
//   const { activeGroup } = useApp()
//   const { streak, verified } = person.videos
//   // "Just me" has no group chat to send them to.
//   if (!activeGroup) return null
//   const words =
//     verified === 0 ? 'none yet' : streak === verified ? `${streak} verified in a row` : `${streak} in a row · ${verified} verified`
//   return (
//     <span
//       title={`Group chat pictures/videos: ${words}`}
//       aria-label={`Group chat pictures/videos: ${words}`}
//       className={cx(CHIP, streak > 0 ? 'border-mint-pop/50 bg-mint-wash text-mint-deep' : 'border-line bg-white text-ink-soft', className)}
//     >
//       📹 <span className="tabular-nums">{mini ? streak : words}</span>
//     </span>
//   )
// }

/** 🛟 How many of someone's missed days friends have saved in the month of `date`. Nobody gets more than two. */
export function RescuesUsed({ person, date }: { person: Profile; date: E.ISODate }) {
  const { snapshot } = useApp()
  const used = rescuesReceived(snapshot, person.id, date)
  const month = E.MONTH_NAMES[E.parseISODate(date).monthIndex]
  return (
    <span
      title={`Missed days friends saved in ${month}, over all groups`}
      className={cx(CHIP, used >= E.MAX_RESCUES_PER_MONTH ? 'border-sos/50 bg-sos-wash text-sos-ink' : 'border-line bg-white text-ink-soft')}
    >
      🛟 <span className="tabular-nums">{used}/{E.MAX_RESCUES_PER_MONTH}</span> rescues
    </span>
  )
}

/** Bring back someone who is out. Only the group's owner sees it. */
export function ReinstateButton({ person }: { person: Profile }) {
  const { world, snapshot, me, activeGroup, backend, run, busy } = useApp()
  const [open, setOpen] = useState(false)
  if (!activeGroup || !E.isOut(person.status) || !isOwner(world, snapshot.groupId, me.id)) return null
  const isMe = person.id === me.id
  const name = person.display_name
  const reinstate = () =>
    void run(
      () => backend.reinstateMember(snapshot.groupId, person.id).then(() => true),
      isMe ? "You're back in, as Revived 💪" : `${name} is back in, as Revived 💪`,
    ).then((ok) => ok && setOpen(false))
  return (
    <>
      <ChunkyButton tone="mint" size="sm" onClick={() => setOpen(true)}>
        <Undo2 className="size-4" strokeWidth={3} /> Reinstate
      </ChunkyButton>
      <Sheet open={open} onClose={() => setOpen(false)} title={`💪 Bring ${isMe ? 'yourself' : name} back?`}>
        <div className="space-y-4">
          <ul className="space-y-2 text-sm font-bold">
            <li>💪 {isMe ? 'You get' : `${name} gets`} a permanent Revived badge, and moves from Undefeated to Revived in the friends list.</li>
            <li>🎟️ No fresh skips: {isMe ? 'you go' : 'they go'} on with what was left.</li>
            <li>⏳ This month&apos;s grace period counts as used, so the next missed day is a last chance.</li>
            <li>📜 Every missed day stays in the history.</li>
            <li>
              👥 It only counts in {activeGroup.emoji} {activeGroup.name}. Each group is its own game.
            </li>
          </ul>
          <div className="flex gap-2">
            <ChunkyButton tone="white" className="flex-1" onClick={() => setOpen(false)}>
              Cancel
            </ChunkyButton>
            <ChunkyButton tone="mint" className="flex-1" disabled={busy} onClick={reinstate}>
              Reinstate
            </ChunkyButton>
          </div>
        </div>
      </Sheet>
    </>
  )
}
