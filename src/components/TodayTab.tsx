import { CalendarDays, FlaskConical } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { useNow } from '../state/clock'
import { DayView } from './DayView'
import { FriendsStrip } from './FriendsStrip'
import { GroupSwitcher } from './GroupSwitcher'
import { Mascot } from './Mascot'
// PICTURE/VIDEO OFF: import { VideoStreak } from './PlayerBadges'
import { UpcomingHelp } from './RescueBoard'
import { InstallCard } from './InstallApp'
import { ChunkyButton } from './ui'
import { WinnersCard } from './WinnersCard'

function LaunchHero() {
  const { me, demo, setTab } = useApp()
  const t = E.splitDuration(E.msUntilLaunch(useNow()))
  const { regular } = E.yearTotals(me.day_plan)
  const cells: [number, string][] = [
    [t.days, 'days'],
    [t.hours, 'hrs'],
    [t.minutes, 'min'],
    [t.seconds, 'sec'],
  ]
  return (
    <section className="card relative overflow-hidden p-5 text-center">
      <Mascot mood="party" className="mx-auto size-28 animate-bob" />
      <h2 className="mt-1 font-display text-2xl font-bold">We start on January 1!</h2>
      <div className="mx-auto mt-4 grid max-w-sm grid-cols-4 gap-2">
        {cells.map(([n, label]) => (
          <div key={label} className="rounded-2xl border-2 border-line bg-cream-deep py-2">
            <div className="font-display text-3xl font-bold tabular-nums">{String(n).padStart(2, '0')}</div>
            <div className="text-[11px] font-extrabold tracking-wide text-ink-soft uppercase">{label}</div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm font-bold">
        1 push-up on Jan 1, 365 on Dec 31: {E.formatCount(regular.pushups)} in all
        {regular.cardioDays > 0 && `, and ${E.formatKm(regular.cardioTenths)}`}
      </p>
      <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
        {demo && (
          <ChunkyButton tone="coral" onClick={() => demo.setToday(E.CHALLENGE_START)}>
            <FlaskConical className="size-5" /> Try Day 1 now
          </ChunkyButton>
        )}
        <ChunkyButton tone={demo ? 'white' : 'coral'} onClick={() => setTab('calendar')}>
          <CalendarDays className="size-5" /> Plan ahead
        </ChunkyButton>
      </div>
    </section>
  )
}

export function TodayTab() {
  const { me, today, selectedDate, snapshot, practice, guest } = useApp()
  return (
    <div className="space-y-6">
      {!guest && (
        <>
          <div className="flex items-center justify-between gap-2">
            <GroupSwitcher />
            {/* PICTURE/VIDEO OFF: <VideoStreak person={me} mini className="py-1.5!" /> */}
          </div>
          <InstallCard />
        </>
      )}
      {today < E.CHALLENGE_START && <LaunchHero />}
      <WinnersCard />
      {/* Starts over after the tour, so nothing tried out stays on screen. */}
      <DayView key={`${snapshot.groupId}|${!!practice}`} dateStr={selectedDate} selectedUserId={me.id} />
      {!guest && (
        <>
          <FriendsStrip date={selectedDate} />
          <UpcomingHelp date={selectedDate} involving={me.id} />
        </>
      )}
    </div>
  )
}
