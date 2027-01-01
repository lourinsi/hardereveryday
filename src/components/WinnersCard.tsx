import { useEffect, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { nameList } from '../lib/notifications'
import { winnersOf } from '../lib/selectors'
import type { PlayerResult, Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { Mascot } from './Mascot'

const MEDALS = ['🥇', '🥈', '🥉']
const times = (n: number, one: string, many: string) => n > 0 && `${n} ${n === 1 ? one : many}`

function Row({ p, lead }: { p: Profile & PlayerResult; lead: ReactNode }) {
  const { me } = useApp()
  const year = [times(p.workouts, 'workout', 'workouts'), times(p.rests, 'rest day', 'rest days'), times(p.saved, 'day saved by a friend', 'days saved by a friend'), times(p.missed, 'missed day', 'missed days')]
  return (
    <li className={cx('flex items-center gap-3 rounded-2xl border-2 px-3 py-2', p.id === me.id ? 'border-sky-pop/50 bg-sky-wash' : 'border-line bg-white')}>
      <span className="w-8 shrink-0 text-center font-display text-xl font-bold tabular-nums">{lead}</span>
      <Avatar profile={p} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-lg leading-tight font-semibold">{p.id === me.id ? 'You' : p.display_name}</span>
        <span className="block text-xs font-bold text-ink-soft">{year.filter(Boolean).join(' · ') || 'No workouts'}</span>
      </span>
      <span className="shrink-0 text-right font-display leading-tight font-semibold">
        <span className="block text-lg tabular-nums">{E.formatCount(p.points)}</span>
        <span className="block text-[11px] text-ink-soft uppercase">points</span>
      </span>
    </li>
  )
}

let celebrated = false

/** From January 1, 2028 on: congratulations, and everyone in the group on screen by points. Whoever is out can't win, and owes libre food. */
export function WinnersCard() {
  const { snapshot, world, me, today, activeGroup, celebrate } = useApp()
  const show = today > E.CHALLENGE_END && !!world.results
  useEffect(() => {
    if (!show || celebrated) return
    celebrated = true
    celebrate()
  }, [show, celebrate])
  if (!show || !world.results) return null
  const { winners, out } = winnersOf(snapshot, world.results)
  const first = winners.filter((p) => p.place === 1)
  const iWon = first.some((p) => p.id === me.id)
  const title = !activeGroup
    ? 'You made it through 2027! 🎉'
    : first.length === 0
      ? 'Nobody made it to the end 😅'
      : `Congratulations, ${iWon && first.length === 1 ? 'you won' : nameList(first.map((p) => (p.id === me.id ? 'you' : p.display_name)))}! 🎉`
  return (
    <section aria-label="Winners of 2027" className="card space-y-4 border-amber-pop/70 bg-gradient-to-b from-sun/60 to-white p-4 sm:p-5">
      <div className="text-center">
        <Mascot mood="party" className="mx-auto size-28 animate-bob" />
        <div className="text-xs font-extrabold tracking-wide text-amber-ink uppercase">🏆 2027 is done{activeGroup && ` · ${activeGroup.emoji} ${activeGroup.name}`}</div>
        <h2 className="mt-1 font-display text-2xl font-bold">{title}</h2>
        {today < E.RESULTS_FINAL && (
          <p className="mt-1 text-sm font-bold text-ink-soft">⏳ Not final yet: the last days can still be logged late, until {E.formatCutoff(E.RESULTS_FINAL)}.</p>
        )}
      </div>
      {winners.length > 0 && (
        <ol aria-label="Ranking" className="space-y-2">
          {winners.map((p) => (
            <Row key={p.id} p={p} lead={MEDALS[p.place - 1] ?? p.place} />
          ))}
        </ol>
      )}
      {out.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-display text-base font-semibold">🍕 Out, owes libre food</h3>
          <ul className="space-y-2">
            {out.map((p) => (
              <Row key={p.id} p={p} lead="🍕" />
            ))}
          </ul>
          {out.length > 1 && <p className="text-xs font-bold text-ink-soft">That&apos;s {out.length} libres: each of them treats the whole group, the others who are out included.</p>}
        </div>
      )}
      <p className="text-xs font-bold text-ink-soft">
        Every day you worked out yourself gives that day&apos;s number in points (Dec 31 = {E.dayNumber(E.CHALLENGE_END)}). Rest days and days a friend did give none.
      </p>
    </section>
  )
}
