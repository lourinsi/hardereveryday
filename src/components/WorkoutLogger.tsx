import { Link2, Link2Off, Lock, Save, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { valuesOfLog } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { ExerciseIcon } from './ExerciseIcon'
import { MissionCard } from './MissionCard'
import { Stepper } from './Stepper'
import { Checkbox, ChunkyButton, Toggle } from './ui'

const checkedFrom = (dayType: E.DayType, v: E.WorkoutValues) =>
  E.exercisesFor(dayType).filter((d) => v[d.key] > 0).map((d) => d.key)

/**
 * Mission card + multi-checkbox auto-balancer + action row. Owns the live
 * (unsaved) workout values. Remount it (via `key`) per date; within a day it
 * adopts the stored values only when they change underneath (another device,
 * time-travel autopilot), so video toggles or partial saves never wipe edits.
 */
export function WorkoutLogger({
  info,
  log,
  reservedUnits,
  carryNames,
  editable,
  canFinish,
}: {
  info: E.DayInfo
  log: DailyLog | undefined
  reservedUnits: number
  carryNames: string[]
  editable: boolean
  canFinish: boolean
}) {
  const { backend, run, notify, celebrate, realToday } = useApp()
  const planning = info.date > realToday
  const dayType = info.dayType
  const committedCarry = log?.rescue_carry_units ?? 0
  const carry = committedCarry + reservedUnits
  const finished = log?.status === 'CLEARED' || log?.status === 'FARMED_2X'
  const saved = valuesOfLog(log)
  const savedSig = JSON.stringify(saved)
  const [values, setValues] = useState<E.WorkoutValues>(saved)
  const [checked, setChecked] = useState<E.ExerciseKey[]>(() => checkedFrom(dayType, saved))
  const [syncedSig, setSyncedSig] = useState(savedSig)
  if (savedSig !== syncedSig) {
    setSyncedSig(savedSig)
    if (savedSig !== JSON.stringify(values)) {
      setValues(saved)
      setChecked(checkedFrom(dayType, saved))
    }
  }
  const [autoSplit, setAutoSplit] = useState(true)
  const [doubleLoad, setDoubleLoad] = useState(
    () => info.unlocksActive && (!!log?.farm_awarded || E.workoutUnits(dayType, saved) - carry >= info.requiredUnits * 2),
  )

  const target = info.requiredUnits * (doubleLoad ? 2 : 1) + carry
  const units = E.workoutUnits(dayType, values)
  const needToFinish = info.requiredUnits * (log?.farm_awarded ? 2 : 1) + committedCarry
  const canFinishNow = canFinish && editable && !log?.skip_planned && units >= needToFinish
  const dirty = JSON.stringify(values) !== savedSig
  const defs = E.exercisesFor(dayType)

  const toggleBox = (key: E.ExerciseKey, on: boolean) => {
    const next = on ? [...checked, key] : checked.filter((k) => k !== key)
    setChecked(next)
    if (on) setValues(autoSplit ? E.autoFill(dayType, next, target) : values)
    else setValues(autoSplit ? E.redistribute(dayType, { ...values, [key]: 0 }, next, target) : { ...values, [key]: 0 })
  }

  const setOne = (key: E.ExerciseKey, raw: number) => {
    const value = Math.max(0, Math.min(99_999, raw))
    if (!checked.includes(key)) {
      const next = [...checked, key]
      setChecked(next)
      setValues(autoSplit ? E.autoFill(dayType, next, target) : { ...values, [key]: value })
      return
    }
    if (value === 0 && checked.length > 1) return toggleBox(key, false)
    setValues(autoSplit ? E.rebalance(dayType, values, checked, key, value, target) : { ...values, [key]: value })
  }

  const setDouble = (on: boolean) => {
    setDoubleLoad(on)
    const nextTarget = info.requiredUnits * (on ? 2 : 1) + carry
    if (checked.length === 0) {
      const first: E.ExerciseKey[] = [defs[0].key]
      setChecked(first)
      setValues(E.autoFill(dayType, first, nextTarget))
    } else if (autoSplit) setValues(E.redistribute(dayType, values, checked, nextTarget))
    if (on) notify(`Double Load! Hit ${E.formatUnits(dayType, info.requiredUnits * 2)} to farm a banked skip ⭐`, 'gold')
  }

  const setAuto = (on: boolean) => {
    setAutoSplit(on)
    if (on && checked.length) setValues(E.redistribute(dayType, values, checked, target))
  }

  const save = (markFinished: boolean) =>
    run(
      () => backend.logWorkout({ date: info.date, values, markFinished }),
      (res) => {
        if (!markFinished) return 'Progress saved 💾 — finish anytime before midnight'
        celebrate()
        if (res.farmed) return '2× FARMED! +1 banked skip ⭐'
        return res.status === 'FARMED_2X' ? 'Updated — still 2× farmed ⭐' : 'CLEARED! Great work 🎉'
      },
    )

  const unlocked = info.unlocksActive
  const doubleTarget = E.missionEquivalents(info, 2)[0]

  return (
    <>
      <MissionCard info={info} units={units} carryUnits={carry} doubleLoad={doubleLoad} carryNames={carryNames} />

      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-wide sm:text-xl">
            <span aria-hidden="true">👉</span> {planning ? 'WHAT ARE YOU PLANNING?' : 'WHAT ARE YOU DOING TODAY?'}
          </h2>
          <button
            type="button"
            onClick={() => setAuto(!autoSplit)}
            disabled={!editable}
            className={cx(
              'inline-flex shrink-0 items-center gap-1 rounded-full border-2 px-2.5 py-1 text-[11px] font-extrabold tracking-wide uppercase transition-colors',
              autoSplit ? 'border-sky-pop/40 bg-sky-wash text-sky-ink' : 'border-line bg-cream text-ink-soft',
            )}
            title={autoSplit ? 'Steppers rebalance the other boxes to keep you on target' : 'Manual: each stepper only changes its own row'}
          >
            {autoSplit ? <Link2 className="size-3.5" /> : <Link2Off className="size-3.5" />}
            {autoSplit ? 'Auto-split' : 'Manual'}
          </button>
        </div>

        <ul className="divide-y-2 divide-dashed divide-line">
          {defs.map((d) => {
            const on = checked.includes(d.key)
            const value = values[d.key]
            const rowUnits = value * d.unitValue
            return (
              <li key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <div className="flex min-w-0 flex-[1_1_13rem] items-center gap-2.5">
                  <Checkbox checked={on} onChange={(next) => toggleBox(d.key, next)} label={d.label} disabled={!editable} />
                  <ExerciseIcon kind={d.key} className={cx(!on && 'opacity-70')} />
                  <div className="min-w-0">
                    <div className="font-display text-lg leading-tight font-semibold uppercase">
                      {d.label}
                      {d.key === 'distanceTenths' && <span className="ml-1 text-sm text-ink-soft normal-case">(km)</span>}
                      {d.key === 'plankSeconds' && <span className="ml-1 text-sm text-ink-soft normal-case">(M:SS)</span>}
                    </div>
                    <div className="text-[13px] font-semibold text-ink-soft">({d.rateLabel})</div>
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-2.5">
                  <Stepper
                    value={value}
                    step={d.step}
                    label={d.label}
                    dim={!on}
                    disabled={!editable}
                    inputMode={d.key === 'distanceTenths' ? 'decimal' : d.key === 'plankSeconds' ? 'text' : 'numeric'}
                    format={(v) => E.formatExerciseValue(d.key, v)}
                    parse={(raw) => E.parseExerciseInput(d.key, raw)}
                    onChange={(v) => setOne(d.key, v)}
                  />
                  <div className={cx('w-[4.6rem] text-right font-display text-[15px] leading-tight font-semibold tabular-nums sm:w-24 sm:text-lg', !on && 'text-ink-soft')}>
                    = {dayType === 'STRENGTH' ? `${E.formatPoints(rowUnits)} pts` : E.formatKm(rowUnits / 6)}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
          <ChunkyButton
            size="lg"
            tone="coral"
            className="relative flex-1 overflow-hidden"
            disabled={!canFinishNow}
            onClick={() => void save(true)}
          >
            <span className="shine pointer-events-none absolute inset-0" />
            <span aria-hidden="true">🎉</span>
            {finished ? 'UPDATE MY LOG' : 'FINISHED! MARK AS DONE'}
          </ChunkyButton>
          <div className="flex justify-center sm:justify-start">
            <Toggle
              checked={!!log?.video_posted}
              disabled={!canFinish || !editable || log?.status === 'MISSED'}
              onChange={(next) =>
                void run(() => backend.setVideoPosted(info.date, next), next ? 'Video check-in ✓ — thanks for the proof!' : undefined)
              }
              label={<>Sent video to Group&nbsp;Chat!</>}
            />
          </div>
        </div>

        {canFinish && editable && !canFinishNow && (
          <p className="mt-2 text-center text-sm font-bold text-ink-soft">
            {log?.skip_planned
              ? 'Untick the scheduled skip before finishing this workout.'
              : `${E.formatUnits(dayType, Math.max(0, needToFinish - units))} more to clear today${committedCarry > 0 ? ' (incl. the friend you carried)' : ''}`}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {!finished && editable && (
            <button
              type="button"
              onClick={() => void save(false)}
              disabled={!dirty || units === 0}
              className="btn-press inline-flex items-center gap-1.5 rounded-full border-2 border-line-strong bg-white px-3.5 py-1.5 text-sm font-extrabold text-ink shadow-[0_3px_0_0_var(--color-line)] disabled:opacity-50"
            >
              <Save className="size-4" /> Save progress (split sets)
            </button>
          )}
          {unlocked ? (
            <button
              type="button"
              disabled={!editable || !!log?.farm_awarded}
              onClick={() => setDouble(!doubleLoad)}
              aria-pressed={doubleLoad}
              className={cx(
                'btn-press inline-flex items-center gap-1.5 rounded-full border-2 px-4 py-2 font-display text-[15px] font-semibold tracking-wide shadow-[0_4px_0_0_#d99a0b] transition-colors',
                doubleLoad || log?.farm_awarded ? 'border-white bg-amber-pop text-amber-ink' : 'border-amber-pop bg-amber-wash text-amber-ink',
              )}
            >
              <Sparkles className="size-4" />
              {log?.farm_awarded
                ? 'SKIP FARMED TODAY! (+1 BANKED)'
                : doubleLoad
                  ? `DOUBLE LOAD ON — ${doubleTarget} farms a skip!`
                  : `DOUBLE LOAD? (Go for ${doubleTarget} to FARM A SKIP!)`}
            </button>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border-2 border-dashed border-amber-pop/70 bg-amber-wash/60 px-4 py-2 font-display text-[14px] font-semibold text-amber-ink/80"
              title="2× Double-Load farming unlocks May 1, 2027"
            >
              <Lock className="size-4" /> DOUBLE LOAD unlocks May 1 — go 2× to FARM A SKIP!
            </span>
          )}
        </div>
      </section>
    </>
  )
}
