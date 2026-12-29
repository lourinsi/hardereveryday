import { HeartHandshake } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { friendsOf } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { ChunkyButton } from './ui'

/** Demo Mode only: have a sample friend in the group on screen ask for help today, so there is someone to help. */
export function DemoSosButtons({ onDone }: { onDone?: () => void }) {
  const { demo, snapshot, today, run, busy, setSelectedDate, setTab, activeGroup } = useApp()
  if (!demo || !activeGroup) return null
  const friends = friendsOf(snapshot).filter((p) => !E.isOut(p.status))
  if (!E.isInChallenge(today)) return <p className="text-xs font-bold text-violet-700">Pick a 2027 date with 🧪 Preview date first, then you can help a friend.</p>
  if (friends.length === 0) return null
  const post = async (id: string, name: string) => {
    const ok = await run(async () => {
      await demo.askForHelp(snapshot.groupId, id)
      return true
    }, `${name} asked for help today 🤝`)
    if (!ok) return
    setSelectedDate(today)
    setTab('friends')
    onDone?.()
  }
  return (
    <div className="flex flex-wrap gap-2">
      {friends.map((p) => (
        <ChunkyButton key={p.id} size="sm" tone="violet" disabled={busy} onClick={() => void post(p.id, p.display_name)}>
          <HeartHandshake className="size-4" /> {p.display_name} needs help
        </ChunkyButton>
      ))}
    </div>
  )
}
