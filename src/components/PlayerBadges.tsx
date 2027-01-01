import { Undo2 } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { groupsWith, isOwner, savesIn } from '../lib/selectors'
import { nameList } from '../lib/notifications'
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

/** Where someone stands, plus Revived for good once the owner has brought them back. `brief` leaves out what isn't special. */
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

/** 🛟 How often friends have done a day for someone in the month of `date`, and how often they did one for a friend. Each has its limit. */
export function SavesUsed({ person, date }: { person: Profile; date: E.ISODate }) {
  const { snapshot } = useApp()
  const { received, given } = savesIn(snapshot, person.id, date)
  const month = E.MONTH_NAMES[E.parseISODate(date).monthIndex]
  const chip = (icon: string, used: number, word: string, title: string) => (
    <span title={title} className={cx(CHIP, used >= E.MAX_RESCUES_PER_MONTH ? 'border-sos/50 bg-sos-wash text-sos-ink' : 'border-line bg-white text-ink-soft')}>
      {icon} <span className="tabular-nums">{used}/{E.MAX_RESCUES_PER_MONTH}</span> {word}
    </span>
  )
  return (
    <>
      {chip('🛟', received, 'saved', `Days a friend did for them in ${month}`)}
      {chip('🤝', given, 'helped', `Days they did for a friend in ${month}`)}
    </>
  )
}

/** Bring back someone who is out. Only the group's owner sees it. */
export function ReinstateButton({ person }: { person: Profile }) {
  const { world, snapshot, me, activeGroup, backend, run, busy } = useApp()
  const [open, setOpen] = useState(false)
  if (!activeGroup || !E.isOut(person.status) || !isOwner(world, snapshot.groupId, me.id)) return null
  const isMe = person.id === me.id
  const name = person.display_name
  const shared = groupsWith(world, person.id)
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
            {shared.length > 1 && (
              <li>👥 {isMe ? "You're" : "They're"} back in every group: {nameList(shared.map((g) => `${g.emoji} ${g.name}`))}.</li>
            )}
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
