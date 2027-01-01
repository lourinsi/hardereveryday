import { ChevronLeft, ChevronRight, UserPlus } from 'lucide-react'
import { useState } from 'react'
import * as E from '../lib/harderEveryday'
import { doneCount } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { DayLoading } from './DayLoading'
import { DemoSosButtons } from './DemoSosButtons'
import { FriendCard } from './FriendCard'
import { GroupSwitcher, InviteNudge, NoGroupCard } from './GroupSwitcher'
import { RescueBoard, UpcomingHelp } from './RescueBoard'
import { HelpFriendButton, RescueSheet } from './RescueSheet'

/** Who is still in without ever having been out, who was brought back, and who is out: they aren't the same in the bet. */
const STANDINGS: { title: string; has: (p: Profile) => boolean }[] = [
  { title: '🛡️ Undefeated', has: (p) => !E.isOut(p.status) && p.revived_count === 0 },
  { title: '💪 Revived', has: (p) => !E.isOut(p.status) && p.revived_count > 0 },
  { title: '🍕 Out, owes libre food', has: (p) => E.isOut(p.status) },
]

/** ‹ the day on screen ›, and how many are done. Tapping it goes back to today. */
function DayNav() {
  const { snapshot, today, selectedDate: date, setSelectedDate, isLoaded } = useApp()
  const home = E.clampToChallenge(today)
  const { done, total } = doneCount(snapshot, date, today, true)
  const arrow = 'grid w-11 shrink-0 place-items-center bg-cream-deep disabled:opacity-30'
  return (
    <div className="flex items-stretch overflow-hidden rounded-full border-[3px] border-white bg-white shadow-[0_4px_0_0_var(--color-line)]">
      <button type="button" aria-label="Previous day" disabled={date <= E.CHALLENGE_START} onClick={() => setSelectedDate(E.addDays(date, -1))} className={arrow}>
        <ChevronLeft className="size-6" strokeWidth={3} />
      </button>
      <button type="button" disabled={date === home} onClick={() => setSelectedDate(home)} className="min-w-0 flex-1 px-2 py-1.5 text-center">
        <span className="block font-display text-lg leading-tight font-semibold">
          {date === today && 'Today · '}
          {E.formatWeekdayDate(date)}
        </span>
        <span className="block text-xs font-extrabold text-ink-soft">
          {isLoaded(date) && `${done}/${total} done`}
          {/* Before Jan 1 and after Dec 31, today isn't one of the days. */}
          {date !== home && <span className="text-sky-ink"> · ↩ {home === today ? 'Today' : E.formatShortDate(home)}</span>}
        </span>
      </button>
      <button type="button" aria-label="Next day" disabled={date >= E.CHALLENGE_END} onClick={() => setSelectedDate(E.addDays(date, 1))} className={arrow}>
        <ChevronRight className="size-6" strokeWidth={3} />
      </button>
    </div>
  )
}

export function FriendsTab() {
  const { snapshot, demo, selectedDate: date, activeGroup, isLoaded, openGroupSheet } = useApp()
  const [helping, setHelping] = useState<Profile | null>(null)
  if (!activeGroup) return <NoGroupCard />
  return (
    <div className="space-y-5">
      <GroupSwitcher />
      <DayNav />
      {!isLoaded(date) ? (
        <DayLoading />
      ) : (
        <>
          <div data-tour="friends" className="space-y-5">
            {STANDINGS.map(({ title, has }) => {
              const people = snapshot.profiles.filter(has)
              if (people.length === 0) return null
              return (
                <section key={title} aria-label={title} className="space-y-3">
                  <h2 className="px-1 font-display text-lg font-semibold">
                    {title} <span className="text-ink-soft">{people.length}</span>
                  </h2>
                  {people.map((p) => (
                    <FriendCard key={p.id} profile={p} date={date} onHelp={setHelping} />
                  ))}
                </section>
              )
            })}
          </div>
          {snapshot.profiles.length === 1 ? (
            <InviteNudge />
          ) : (
            <button
              type="button"
              onClick={() => openGroupSheet('manage')}
              className="btn-press flex w-full items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-violet-300 bg-violet-50 py-2.5 font-display font-semibold text-violet-700"
            >
              <UserPlus className="size-5" /> Invite a friend
            </button>
          )}

          <section aria-label="Help" className="space-y-4">
            <HelpFriendButton date={date} />
            <RescueBoard date={date} />
            <UpcomingHelp date={date} />
            {demo && (
              <div className="space-y-2 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50 p-3">
                <p className="text-sm font-bold text-violet-800">🧸 Demo: have a friend ask for help</p>
                <DemoSosButtons />
              </div>
            )}
          </section>
          {helping && <RescueSheet friend={helping} date={date} onClose={() => setHelping(null)} />}
        </>
      )}
    </div>
  )
}
