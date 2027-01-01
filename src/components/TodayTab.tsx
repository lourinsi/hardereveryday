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
import { HelpFriendButton } from './RescueSheet'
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
      <h2 className="mt-1 font-display text-2xl font-bold">The 2027 challenge starts soon!</h2>
      <p className="text-sm font-bold text-ink-soft">Kick-off: Friday, January 1, 2027 · 00:00 Asia/Manila</p>
      <div className="mx-auto mt-4 grid max-w-sm grid-cols-4 gap-2">
        {cells.map(([n, label]) => (
          <div key={label} className="rounded-2xl border-2 border-line bg-cream-deep py-2">
            <div className="font-display text-3xl font-bold tabular-nums">{String(n).padStart(2, '0')}</div>
            <div className="text-[11px] font-extrabold tracking-wide text-ink-soft uppercase">{label}</div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm font-bold">
        Jan 1: 1 push-up → Dec 31: 365 push-ups · {E.formatCount(regular.pushups)} push-ups
        {regular.cardioDays > 0 && ` & ${E.formatKm(regular.cardioTenths)}`} in total
      </p>
      <p className="mt-1 text-xs font-bold text-ink-soft">
        Any day can be 💪 strength, 🏃 cardio or a mix, 10 push-ups = 1 km · the last day of every month is a 🔒 Boss Day · Days 100 / 200 / 300 are ⭐ Special Events
      </p>
      <p className="mt-3 text-sm font-bold">You can plan ahead already: open any day to schedule a rest day, or to pick 💪 strength or 🏃 cardio.</p>
      <p className="mt-1 text-xs font-bold text-ink-soft">Friends can join later in the year too: they start on the day they join, with nothing to catch up on.</p>
      <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
        {demo && (
          <ChunkyButton tone="coral" onClick={() => demo.setToday(E.CHALLENGE_START)}>
            <FlaskConical className="size-5" /> Try Day 1 now (preview)
          </ChunkyButton>
        )}
        <ChunkyButton tone={demo ? 'white' : 'coral'} onClick={() => setTab('calendar')}>
          <CalendarDays className="size-5" /> Browse 2027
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
      <DayView key={`${snapshot.groupId}|${!!practice}`} dateStr={selectedDate} selectedUserId={me.id} liveBanner={false} />
      {!guest && (
        <>
          <FriendsStrip date={selectedDate} />
          <HelpFriendButton date={selectedDate} />
          <UpcomingHelp date={selectedDate} involving={me.id} />
        </>
      )}
    </div>
  )
}
