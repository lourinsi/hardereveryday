import { Lock } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { cx } from '../lib/cx'
import { StarProgress } from './StarProgress'
import { Badge } from './ui'

export function MissionCard({
  info,
  units,
  carryUnits,
  doubleLoad,
  carryNames,
}: {
  info: E.DayInfo
  units: number
  carryUnits: number
  doubleLoad: boolean
  carryNames: string[]
}) {
  const strength = info.dayType === 'STRENGTH'
  const own = info.requiredUnits
  const ownUnits = Math.max(0, units - carryUnits)
  const percent = own > 0 ? (ownUnits * 100) / own : 0
  const multiplier = doubleLoad ? 2 : 1
  const goal = own * multiplier + carryUnits
  const amount = (u: number) => (strength ? E.formatPoints(u) : (u / 60).toFixed(1))
  const unitWord = strength ? 'POINTS' : 'KM'
  const status = percent >= 200 ? '2× FARM LOAD!' : percent >= 100 ? 'CLEARED!' : 'TO GO'
  return (
    <section className="relative overflow-hidden rounded-[1.75rem] border-[3px] border-white bg-gradient-to-b from-sky-wash to-sky-soft p-4 shadow-[0_5px_0_0_#93c5fd,0_18px_30px_-20px_rgba(29,79,145,0.6)] sm:p-5">
      <div className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/40" />
      <h2 className="relative text-center font-display text-[22px] leading-tight font-bold tracking-wide text-sky-ink sm:text-[26px]">
        <span className="mr-1">🏆</span>
        <span className="sticker text-sky-pop">TODAY&apos;S MISSION:</span>{' '}
        <span className="sticker block text-amber-pop min-[480px]:inline">{E.missionHeadline(info)}</span>
      </h2>
      <p className="relative mt-1 text-center text-[15px] font-semibold text-ink">
        Mix &amp; match exercises to reach{' '}
        <b className="font-extrabold">
          {strength ? `${info.base * multiplier} points` : `${E.formatKm(info.cardioTargetTenths * multiplier)}`}
        </b>
        {doubleLoad && ' (2× Double Load)'}!
      </p>
      <p className="relative text-center text-[13px] font-semibold text-ink-soft">
        {strength ? '(1 Pull-up = 4 pts, 1 Push-up = 1 pt, 1 Squat = 0.5 pt)' : '(1 km run/walk = 1 min plank · 0.1 km = 6 sec)'}
      </p>
      <p className="relative mb-3 text-center text-xs font-bold text-sky-ink/80">
        Solo options: {E.missionEquivalents(info, multiplier).join(' · ')}
      </p>
      <div className="relative">
        <StarProgress percent={percent} max={doubleLoad || percent >= 200 ? 200 : 100} />
      </div>
      <p className="relative mt-2 text-center font-display text-lg font-semibold tracking-wide text-ink tabular-nums">
        {amount(units)} / {amount(goal)} {unitWord}{' '}
        <span className={cx(percent >= 100 ? 'text-mint-deep' : 'text-ink-soft')}>
          ({Math.floor(percent)}% {status})
        </span>
      </p>
      {carryUnits > 0 && (
        <p className="relative mt-1 text-center text-sm font-bold text-violet-700">
          🤝 Includes carrying {carryNames.join(' & ')}: +{strength ? `${E.formatPoints(carryUnits)} pts` : E.formatKm(carryUnits / 6)}
        </p>
      )}
      <div className="relative mt-3 flex flex-wrap justify-center gap-2">
        {info.isLocked && (
          <Badge tone="amber" icon={<Lock className="size-3.5" />}>
            Month-end lock · skipping costs 2
          </Badge>
        )}
        {info.isUnlockDay && <Badge tone="amber">🎉 May 1 unlock: Double Load &amp; Save a Friend!</Badge>}
        {info.isSeptGiftDay && <Badge tone="mint">🎁 Sept 1 midway gift: +3 banked skips</Badge>}
      </div>
    </section>
  )
}
