import * as E from '../lib/harderEveryday'
import { groupDays, isOutIn, nameOf, type GroupDay } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'

/** `over`: too late for a friend to save it. */
function wordsFor(x: GroupDay, by: string, isMe: boolean, over: boolean): [icon: string, text: string] {
  if (over && (x.state === 'ASKED' || x.state === 'OPEN')) return ['❌', 'Not saved']
  switch (x.state) {
    case 'SAVED':
      return ['✅', `Saved by ${by}`]
    case 'HELPER':
      return ['🤝', `${by} is on it`]
    case 'OFFER':
      return ['🤝', `${by} offered`]
    case 'ASKED':
      return ['🙋', 'Asked, nobody yet']
    case 'OUT':
      return ['🍕', isMe ? "You're out" : 'Out']
    case 'OPEN':
      return ['⏳', 'Nobody yet']
  }
}

/**
 * Where a day that someone didn't do themselves stands in each of their groups: only friends from a group can save it there. Nothing for whoever is in one
 * group, where the day itself says it all.
 */
export function GroupStandings({ person, date }: { person: Profile; date: E.ISODate }) {
  const { snapshot, me, today } = useApp()
  const rows = groupDays(snapshot, person.id, date)
  if (rows.length < 2) return null
  return (
    <ul aria-label={`${E.formatShortDate(date)} in each group`} className="divide-y-2 divide-line rounded-2xl border-2 border-line bg-white text-sm font-bold">
      {rows.map((x) => {
        const over = date < E.addDays(today, -1) || isOutIn(snapshot, x.group.id, person.id)
        const [icon, text] = wordsFor(x, nameOf(snapshot, x.by, 'you'), person.id === me.id, over)
        return (
          <li key={x.group.id} className="flex items-center gap-2 px-3 py-1.5">
            <span className="min-w-0 flex-1 truncate">
              {x.group.emoji} {x.group.name}
            </span>
            <span className={x.state === 'SAVED' || x.state === 'HELPER' ? 'text-mint-deep' : x.state === 'OUT' || over ? 'text-sos-ink' : 'text-ink-soft'}>
              {icon} {text}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
