import { Lock, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import type { MissionPath } from './missionPath'
import { StarProgress } from './StarProgress'
import { Badge } from './ui'

/** The switch at the top of the mission card: strength or cardio on any day, and the Special Event on Days 100 / 200 / 300. */
export function PathSwitcher({
  info,
  path,
  onChange,
  disabled,
  specialBlocked,
  note,
}: {
  info: E.DayInfo
  path: MissionPath
  onChange: (p: MissionPath) => void
  disabled?: boolean
  /** Why the Special Event can't be picked right now (e.g. carrying a friend). */
  specialBlocked?: string
  note?: ReactNode
}) {
  const options: { id: MissionPath; icon: string; title: string; sub: string; special: boolean }[] = [
    { id: 'STRENGTH', icon: '💪', title: 'Strength', sub: E.targetText('STRENGTH', info.target), special: false },
    { id: 'CARDIO_CORE', icon: '🏃', title: 'Cardio', sub: E.targetText('CARDIO_CORE', info.target), special: false },
  ]
  if (info.isSpecialEvent) {
    options.push({ id: 'SPECIAL', icon: '⭐', title: `Special Event: ${E.formatCount(info.specialPushups)} Push-ups`, sub: 'Push-ups only · +3 Reserved Skips!', special: true })
    if (E.SPECIAL_EVENT_ALLOW_CARDIO_ALT) {
      options.push({ id: 'SPECIAL_CARDIO', icon: '⭐', title: `Special Event: ${E.formatKm(info.dayOfYear)}`, sub: '+3 Reserved Skips!', special: true })
    }
  }
  return (
    <div className="relative mb-4 space-y-2">
      <div role="radiogroup" aria-label="Strength or cardio" className="grid grid-cols-2 gap-2">
        {options.map((o) => {
          const active = path === o.id
          const blocked = o.special && !!specialBlocked
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled || blocked}
              onClick={() => onChange(o.id)}
              title={blocked ? specialBlocked : undefined}
              className={cx(
                'btn-press rounded-2xl border-[3px] px-3 py-2.5 text-left transition-colors',
                o.special && 'col-span-2',
                active && o.special && 'border-white bg-gradient-to-br from-violet-400 to-violet-500 text-white shadow-[0_5px_0_0_#7c3aed]',
                active && !o.special && 'border-white bg-gradient-to-br from-mint-pop to-emerald-500 text-white shadow-[0_5px_0_0_#15803d]',
                !active && o.special && 'border-violet-200 bg-violet-50 text-violet-800 shadow-[0_4px_0_0_#ddd6fe]',
                !active && !o.special && 'border-white bg-white/80 text-ink shadow-[0_4px_0_0_#bfdbfe]',
              )}
            >
              <div className="flex items-center gap-1.5 font-display text-[15px] leading-tight font-semibold sm:text-base">
                <span aria-hidden="true">{o.icon}</span>
                {o.title}
              </div>
              <div className={cx('mt-0.5 text-xs font-extrabold', active ? 'text-white/90' : o.special ? 'text-violet-600' : 'text-ink-soft')}>
                {o.sub}
              </div>
            </button>
          )
        })}
      </div>
      <p className="text-center text-xs font-bold text-sky-ink/80">
        {specialBlocked ??
          note ??
          (info.isSpecialEvent
            ? '…or rest with 1 skip below. Strength and cardio can be mixed. Your pick locks when you mark the day done.'
            : 'This is how your calendar shows it. You can mix both either way. It locks when you mark the day done.')}
      </p>
    </div>
  )
}

/** Violet/gold ribbon for Days 100 / 200 / 300. */
export function SpecialEventRibbon({ info }: { info: E.DayInfo }) {
  return (
    <div className="relative -mx-4 -mt-4 mb-4 flex items-center justify-center gap-2 bg-gradient-to-r from-violet-500 via-violet-400 to-violet-500 px-4 py-2 text-center font-display text-base font-bold tracking-wide text-white sm:-mx-5 sm:-mt-5 sm:text-lg">
      <span className="text-amber-300" aria-hidden="true">★</span>
      DAY {info.dayOfYear} SPECIAL EVENT
      <span className="text-amber-300" aria-hidden="true">★</span>
    </div>
  )
}

export function MissionCard({
  info,
  mission,
  units,
  carryUnits,
  carryNames,
  isToday,
  switcher,
}: {
  info: E.DayInfo
  mission: E.Mission
  units: number
  carryUnits: number
  carryNames: string[]
  isToday: boolean
  switcher?: ReactNode
}) {
  const strength = mission.family === 'STRENGTH'
  const special = mission.mode === 'SPECIAL_EVENT'
  const goal = mission.requiredUnits + carryUnits
  const percent = goal > 0 ? (units * 100) / goal : 0
  const amount = (u: number) => (strength ? E.formatPoints(u) : E.formatKmUnits(u))
  // A Special Event is one exercise (push-ups): no mix & match, so count reps instead of points.
  const only = mission.exercises.length === 1 ? mission.exercises[0] : null
  const unitWord = only && strength ? only.label.toUpperCase() : !strength ? 'KM' : amount(goal) === '1' ? 'POINT' : 'POINTS'
  const status = percent >= 100 ? (special ? 'SPECIAL CLEARED!' : 'CLEARED!') : 'DONE'
  return (
    <section
      data-tour="mission"
      className={cx(
        'relative overflow-hidden rounded-[1.75rem] border-[3px] bg-gradient-to-b from-sky-wash to-sky-soft p-4 sm:p-5',
        special
          ? 'border-violet-300 shadow-[0_5px_0_0_#a78bfa,0_18px_30px_-20px_rgba(91,33,182,0.55)]'
          : 'border-white shadow-[0_5px_0_0_#93c5fd,0_18px_30px_-20px_rgba(29,79,145,0.6)]',
      )}
    >
      {info.isSpecialEvent && <SpecialEventRibbon info={info} />}
      <div className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/40" />
      {switcher}
      <h2 className="relative text-center font-display text-[22px] leading-tight font-bold tracking-wide text-sky-ink sm:text-[26px]">
        <span className="mr-1">{special ? '🌟' : '🏆'}</span>
        <span className="sticker text-sky-pop">{isToday ? "TODAY'S MISSION:" : `${E.formatShortDate(info.date).toUpperCase()} MISSION:`}</span>{' '}
        <span className={cx('sticker block min-[480px]:inline', special ? 'text-violet-500' : 'text-amber-pop')}>
          {E.missionHeadline(mission)}
        </span>
      </h2>
      {only ? (
        <p className="relative mt-1 mb-3 text-center text-[15px] font-semibold text-ink">
          <b className="font-extrabold">{only.label} only</b> — no splitting into other exercises. Do all{' '}
          <b className="font-extrabold">{E.missionEquivalents(mission)[0]}</b>!
        </p>
      ) : (
        <>
          <p className="relative mt-1 text-center text-[15px] font-semibold text-ink">
            Mix &amp; match strength and cardio to reach{' '}
            <b className="font-extrabold">
              {strength ? `${E.formatCount(mission.target)} point${mission.target === 1 ? '' : 's'}` : E.formatKm(mission.target)}
            </b>
            !
          </p>
          <p className="relative text-center text-[13px] font-semibold text-ink-soft">
            {strength
              ? '(1 pt = 1 push-up = 3 squats = 0.1 km = 9 sec plank = 20 jumps · 1 pull-up = 4 pts)'
              : '(0.1 km = 9 sec plank = 20 jumps = 1 push-up = 3 squats · 1 pull-up = 0.4 km)'}
          </p>
          <p className="relative mb-3 text-center text-xs font-bold text-sky-ink/80">
            Solo options: {E.missionEquivalents(mission).join(' · ')}
          </p>
        </>
      )}
      <div className="relative">
        <StarProgress percent={percent} />
      </div>
      <p className="relative mt-2 text-center font-display text-lg font-semibold tracking-wide text-ink tabular-nums">
        {amount(units)} / {amount(goal)} {unitWord}{' '}
        <span className={cx(percent >= 100 ? 'text-mint-deep' : 'text-ink-soft')}>
          ({Math.floor(percent)}% {status})
        </span>
      </p>
      {carryUnits > 0 && (
        <p className="relative mt-1 text-center text-sm font-bold text-violet-700">
          🤝 Includes carrying {carryNames.join(' & ')}: +{E.formatUnits(mission.family, carryUnits)}
        </p>
      )}
      <div className="relative mt-3 flex flex-wrap justify-center gap-2">
        {info.isBoss && (
          <Badge tone="amber" icon={<Lock className="size-3.5" />}>
            Month-End Boss Day · target = Day {info.doyOfMonthEnd} · resting costs {E.BOSS_SKIP_COST} skips
          </Badge>
        )}
        {special && (
          <Badge tone="violet" icon={<Sparkles className="size-3.5" />}>
            Clearing it pays a flat +3 reserved skips
          </Badge>
        )}
        {info.isSeptGiftDay && <Badge tone="mint">🎁 Sept 1 gift: +3 reserved skips</Badge>}
      </div>
    </section>
  )
}
