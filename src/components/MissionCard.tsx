import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { nameList } from '../lib/notifications'
import { ExerciseIcon } from './ExerciseIcon'
import type { MissionPath } from './missionPath'
import { StarProgress } from './StarProgress'
import { Segmented } from './ui'

/** The switch at the top of the mission card: strength or cardio on any day, and the Special Event on Days 100 / 200 / 300. */
export function PathSwitcher({
  info,
  path,
  onChange,
  disabled,
  specialBlocked,
}: {
  info: E.DayInfo
  path: MissionPath
  onChange: (p: MissionPath) => void
  disabled?: boolean
  /** Why the Special Event can't be picked right now (e.g. carrying a friend). */
  specialBlocked?: string
}) {
  const specials: { id: MissionPath; text: string }[] = []
  if (info.isSpecialEvent) {
    specials.push({ id: 'SPECIAL', text: `${E.formatCount(info.specialPushups)} push-ups` })
    if (E.SPECIAL_EVENT_ALLOW_CARDIO_ALT) specials.push({ id: 'SPECIAL_CARDIO', text: E.formatKm(info.dayOfYear) })
  }
  return (
    <div className="relative space-y-2">
      <Segmented<E.DayType>
        label="Strength or cardio"
        value={path === 'STRENGTH' || path === 'CARDIO_CORE' ? path : null}
        options={[
          { id: 'STRENGTH', label: '💪 Strength' },
          { id: 'CARDIO_CORE', label: '🏃 Cardio' },
        ]}
        onChange={onChange}
        disabled={disabled}
      />
      {specials.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={path === o.id}
          disabled={disabled || !!specialBlocked}
          onClick={() => onChange(o.id)}
          className={cx(
            'btn-press flex min-h-11 w-full items-center justify-center gap-2 rounded-full border-[3px] px-4 font-display text-base font-semibold transition-colors',
            path === o.id
              ? 'border-white bg-gradient-to-b from-violet-400 to-violet-500 text-white shadow-[0_4px_0_0_#6d28d9]'
              : 'border-violet-200 bg-violet-50 text-violet-700 shadow-[0_3px_0_0_#ddd6fe]',
          )}
        >
          ⭐ {o.text}
          <span className="rounded-full bg-white/90 px-2 py-0.5 text-sm text-amber-ink">+{E.SPECIAL_EVENT_BONUS} 🪙</span>
        </button>
      ))}
      {specialBlocked && <p className="text-center text-xs font-bold text-violet-800">{specialBlocked}</p>}
    </div>
  )
}

/** The day's number, as big as it gets, and how far along it is. What else counts, and for how much, is in the Rules. */
export function MissionCard({
  mission,
  units,
  carryUnits,
  carryNames,
  switcher,
}: {
  mission: E.Mission
  units: number
  carryUnits: number
  carryNames: string[]
  switcher?: ReactNode
}) {
  const strength = mission.family === 'STRENGTH'
  const special = mission.mode === 'SPECIAL_EVENT'
  const goal = mission.requiredUnits + carryUnits
  const percent = goal > 0 ? (units * 100) / goal : 0
  const amount = (u: number) => (strength ? E.formatPoints(u) : E.formatKmUnits(u))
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
      <div className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/40" />
      <div className="pointer-events-none absolute -bottom-12 -left-12 size-36 rounded-full bg-white/30" />
      {switcher}
      <div className="relative mt-4 mb-3 flex items-center justify-center gap-4">
        <ExerciseIcon kind={strength ? 'pushups' : 'distanceTenths'} className="size-24" />
        <h2 className="text-center font-display leading-none font-bold">
          <span className="sr-only">Mission: </span>
          <span className={cx('sticker block text-7xl tabular-nums', special ? 'text-violet-500' : 'text-sky-pop')}>
            {strength ? E.formatCount(mission.target) : (mission.target / 10).toFixed(1)}
          </span>{' '}
          <span className="mt-1 block text-xl font-semibold text-sky-ink">{!strength ? 'km' : mission.target === 1 ? 'push-up' : 'push-ups'}</span>
        </h2>
      </div>
      <StarProgress percent={percent} />
      <p className={cx('relative mt-1.5 text-center font-display text-lg font-semibold tabular-nums', percent >= 100 ? 'text-mint-deep' : 'text-sky-ink')}>
        {amount(units)} / {amount(goal)} <span className="text-sm">{!strength ? 'km' : amount(goal) === '1' ? 'pt' : 'pts'}</span>
      </p>
      {carryUnits > 0 && (
        <p className="relative text-center text-sm font-bold text-violet-700">
          🤝 +{E.formatUnits(mission.family, carryUnits)} for {carryNames.length > 0 ? nameList(carryNames) : 'a friend'}
        </p>
      )}
    </section>
  )
}
