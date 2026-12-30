import { useState } from 'react'
import { cx } from '../lib/cx'
import type { ISODate } from '../lib/harderEveryday'
import { doneCount } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { FriendCard } from './FriendCard'
import { InviteNudge, NoGroupCard } from './GroupSwitcher'
import { RescueSheet } from './RescueSheet'
import { SectionTitle } from './ui'

/** The active group's day at a glance (the group switcher sits at the top of the page). Today leaves me out. */
export function FriendsStrip({ date, includeMe = false, title = 'Friends progress' }: { date: ISODate; includeMe?: boolean; title?: string }) {
  const { snapshot, today, activeGroup } = useApp()
  const [helping, setHelping] = useState<Profile | null>(null)
  const { done, total } = doneCount(snapshot, date, today, includeMe)
  const people = snapshot.profiles.filter((p) => includeMe || p.id !== snapshot.meId)
  if (!activeGroup) return <NoGroupCard />
  return (
    <section data-tour="friends">
      <SectionTitle icon="🤝" className="mb-5">
        {title} ({done} of {total} done)
      </SectionTitle>
      {snapshot.profiles.length === 1 && <InviteNudge />}
      <div className={cx('grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-4', includeMe && snapshot.profiles.length === 1 && 'mt-6')}>
        {people.map((p) => (
          <FriendCard key={p.id} profile={p} date={date} onHelp={setHelping} />
        ))}
      </div>
      {helping && <RescueSheet friend={helping} date={date} onClose={() => setHelping(null)} />}
    </section>
  )
}
