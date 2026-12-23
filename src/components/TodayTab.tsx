import { CalendarDays, FlaskConical } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { findLogIn } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { DayPlanner } from './DayPlanner'
import { VideoReasonCard } from './DayStatus'
import { FriendsStrip } from './FriendsStrip'
import { Mascot } from './Mascot'
import { RescueBoard } from './RescueBoard'
import { ChunkyButton, Notice } from './ui'

function LaunchHero() {
  const { nowMs, setPreviewDate, setTab } = useApp()
  const t = E.splitDuration(E.msUntilLaunch(nowMs))
  const { regular } = E.yearTotals()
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
        Jan 1: 1 push-up → Dec 31: 365 push-ups · {E.formatCount(regular.pushups)} push-ups &amp;{' '}
        {E.formatKm(regular.cardioTenths)} in total
      </p>
      <p className="mt-1 text-xs font-bold text-ink-soft">
        Odd days 💪 strength · even days 🏃 cardio · last 2 days of every month are 🔒 Boss Days · Days 100 / 200 / 300 are ⭐ Special Events
      </p>
      <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
        <ChunkyButton tone="coral" onClick={() => setPreviewDate('2027-01-01')}>
          <FlaskConical className="size-5" /> Try Day 1 now (preview)
        </ChunkyButton>
        <ChunkyButton tone="white" onClick={() => setTab('calendar')}>
          <CalendarDays className="size-5" /> Browse 2027
        </ChunkyButton>
      </div>
    </section>
  )
}

export function TodayTab() {
  const { snapshot, me, today, previewDate, selectedDate } = useApp()
  const preLaunch = today < E.CHALLENGE_START
  const yesterday = E.addDays(today, -1)
  const yLog = selectedDate === today && E.isInChallenge(yesterday) ? findLogIn(snapshot, me.id, yesterday) : undefined
  const yNeedsReason =
    !!yLog && E.videoNeedsReason({ date: yesterday, today, status: yLog.status, videoPosted: yLog.video_posted, reason: yLog.missed_video_reason })

  return (
    <div className="space-y-6">
      {preLaunch && !previewDate && <LaunchHero />}

      {selectedDate > today && E.isInChallenge(today) && (
        <Notice tone="sky" icon={<span className="text-xl">🔭</span>} title={`Plan for ${E.formatWeekdayDate(selectedDate)}`}>
          Plan exercises and schedule a skip now. Finishing and video check-in open on the day itself.
        </Notice>
      )}
      {selectedDate < today && (
        <Notice tone="slate" icon={<span className="text-xl">📜</span>} title={`Looking back: ${E.formatWeekdayDate(selectedDate)}`}>
          Past days are read-only.
        </Notice>
      )}
      {preLaunch && previewDate === null && (
        <Notice tone="amber" icon={<span className="text-xl">👀</span>} title={`${E.formatWeekdayDate(selectedDate)} preview`}>
          Plan with the exercise checkboxes now — finishing and video check-in open on the day itself. Want to test everything today? Tap
          <b> Preview date</b> (top right).
        </Notice>
      )}

      {yNeedsReason && yLog && <VideoReasonCard log={yLog} />}
      <DayPlanner date={selectedDate} />

      <RescueBoard date={selectedDate} onlyMine />

      <FriendsStrip date={selectedDate} />
    </div>
  )
}
