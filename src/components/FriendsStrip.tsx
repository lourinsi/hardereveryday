import { useState } from 'react'
import type { ISODate } from '../lib/harderEveryday'
import { doneCount } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { FriendCard } from './FriendCard'
import { RescueSheet } from './RescueSheet'
import { SectionTitle } from './ui'

export function FriendsStrip({ date, includeMe = false, title = 'Friends progress' }: { date: ISODate; includeMe?: boolean; title?: string }) {
  const { snapshot, today } = useApp()
  const [saving, setSaving] = useState<Profile | null>(null)
  const { done, total } = doneCount(snapshot, date, today)
  const people = snapshot.profiles.filter((p) => includeMe || p.id !== snapshot.meId)
  return (
    <section>
      <SectionTitle icon="🤝" className="mb-5">
        {title} ({done} of {total} done)
      </SectionTitle>
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-4">
        {people.map((p) => (
          <FriendCard key={p.id} profile={p} date={date} onSave={setSaving} />
        ))}
      </div>
      {saving && <RescueSheet target={saving} date={date} onClose={() => setSaving(null)} />}
    </section>
  )
}
