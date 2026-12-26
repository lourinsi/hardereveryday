import { Link2, Link2Off, Save, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { myDayIn, valuesOfLog } from '../lib/selectors'
import type { DailyLog, Group } from '../lib/types'
import { useApp } from '../state/appContext'
import { ExerciseIcon } from './ExerciseIcon'
import { MissionCard, PathSwitcher } from './MissionCard'
import { missionOfPath, pathOfLog, type MissionPath } from './missionPath'
import { Stepper } from './Stepper'
import { Checkbox, ChunkyButton, Toggle } from './ui'

const ALL_DEFS = [...E.STRENGTH_EXERCISES, ...E.CARDIO_EXERCISES]
const checkedFrom = (v: E.WorkoutValues) => ALL_DEFS.filter((d) => v[d.key] > 0).map((d) => d.key)
const signature = (path: MissionPath, v: E.WorkoutValues) => `${path}|${JSON.stringify(v)}`
const inputModeOf = (key: E.ExerciseKey) => (key === 'distanceTenths' ? 'decimal' : key === 'plankSeconds' ? 'text' : 'numeric')

/**
 * Mission card + 3-checkbox auto-balancer + action row. Owns the live
 * (unsaved) path and workout values. Remount it (via `key`) per date; within a
 * day it adopts stored values only when they change underneath (another
 * device, time-travel autopilot), so video toggles or partial saves never wipe
 * edits. `checked` spans both families so switching paths on Days 100/200/300
 * keeps each family's boxes. With `ownerName` it shows a friend's log, read-only (no Finish button).
 * `forFun`: I'm out of the game, so finishing only counts for me.
 */
export function WorkoutLogger({
  info,
  log,
  reservedUnits,
  carryNames,
  helping,
  editable,
  canFinish,
  canPostVideo,
  forFun = false,
  ownerName,
}: {
  info: E.DayInfo
  log: DailyLog | undefined
  reservedUnits: number
  carryNames: string[]
  /** Helping a friend that day, or offering to: that takes the Regular workout. */
  helping: boolean
  editable: boolean
  canFinish: boolean
  /** The video can still be ticked off after the day itself. */
  canPostVideo: boolean
  forFun?: boolean
  /** Whose log this is, when it isn't yours: shown read-only. */
  ownerName?: string
}) {
  const { backend, run, notify, celebrate, today, snapshot, world, activeGroup, otherGroups } = useApp()
  const planning = info.date > today
  const committedCarry = log?.rescue_carry_units ?? 0
  const carry = committedCarry + reservedUnits
  const finished = E.isWorkoutDone(log?.status)
  const saved = valuesOfLog(log)
  const savedPath = pathOfLog(log?.mode, saved)
  const savedSig = signature(savedPath, saved)
  const [path, setPath] = useState<MissionPath>(savedPath)
  const [values, setValues] = useState<E.WorkoutValues>(saved)
  const [checked, setChecked] = useState<E.ExerciseKey[]>(() => checkedFrom(saved))
  const [syncedSig, setSyncedSig] = useState(savedSig)
  if (savedSig !== syncedSig) {
    setSyncedSig(savedSig)
    if (savedSig !== signature(path, values)) {
      setPath(savedPath)
      setValues(saved)
      setChecked(checkedFrom(saved))
    }
  }

  // Finishing here can count in my other group too, if that day is still open there. On by default,
  // unless I planned to rest there.
  const [alsoPicks, setAlsoPicks] = useState<Record<string, boolean>>({})
  const alsoOptions =
    canFinish && !finished
      ? otherGroups.flatMap((group) => {
          const day = myDayIn(world, group.id, info.date)
          return day === 'TODO' || day === 'SKIP_PLANNED' ? [{ group, resting: day === 'SKIP_PLANNED', on: alsoPicks[group.id] ?? day === 'TODO' }] : []
        })
      : []
  const named = (g: Group) => `${g.emoji} ${g.name}`

  const mission = missionOfPath(info.date, path)
  const family = mission.family
  const special = mission.mode === 'SPECIAL_EVENT'
  const [autoSplit, setAutoSplit] = useState(true)
  // Rescue loads ride on the Regular workout only (Special Event can't carry a friend).
  const missionCarry = special ? 0 : carry
  const target = mission.requiredUnits + missionCarry
  const units = E.missionUnits(mission, values)
  const needToFinish = E.finishNeed(mission, special ? 0 : committedCarry)
  const canFinishNow = canFinish && editable && !log?.skip_planned && units >= needToFinish
  const clean = E.sanitizeWorkout(mission, values)
  const dirty = path !== savedPath || JSON.stringify(clean) !== JSON.stringify(E.sanitizeWorkout(mission, saved))
  // A Special Event is push-ups only: one row, nothing to split.
  const defs = mission.exercises
  const single = defs.length === 1
  const inFamily = (k: E.ExerciseKey) => defs.some((d) => d.key === k)
  const familyChecked = checked.filter(inFamily)

  const toggleBox = (key: E.ExerciseKey, on: boolean) => {
    const next = on ? [...checked, key] : checked.filter((k) => k !== key)
    const fam = next.filter(inFamily)
    setChecked(next)
    if (on) setValues(autoSplit ? E.autoFill(family, fam, target, values) : values)
    else setValues(autoSplit ? E.redistribute(family, { ...values, [key]: 0 }, fam, target) : { ...values, [key]: 0 })
  }

  const setOne = (key: E.ExerciseKey, raw: number) => {
    const value = Math.max(0, Math.min(99_999, raw))
    const next = checked.includes(key) ? checked : [...checked, key]
    const fam = next.filter(inFamily)
    if (value === 0 && fam.length > 1) return toggleBox(key, false)
    setChecked(next)
    setValues(autoSplit ? E.rebalance(family, values, fam, key, value, target) : { ...values, [key]: value })
  }

  const choosePath = (p: MissionPath) => {
    if (p === path) return
    const next = missionOfPath(info.date, p)
    setPath(p)
    const nextDefs = next.exercises
    const fam = checked.filter((k) => nextDefs.some((d) => d.key === k))
    const nextTarget = next.requiredUnits + (next.mode === 'REGULAR' ? carry : 0)
    if (autoSplit && fam.length) setValues(E.redistribute(next.family, values, fam, nextTarget))
    if (next.mode === 'SPECIAL_EVENT') {
      const only = next.exercises.length === 1 ? ` — ${next.exercises[0].label.toLowerCase()} only, no splitting` : ''
      notify(`Special Event! ${E.missionEquivalents(next)[0]}${only} = +3 reserved skips ⭐`, 'gold')
    }
  }

  const setAuto = (on: boolean) => {
    setAutoSplit(on)
    if (on && familyChecked.length) setValues(E.redistribute(family, values, familyChecked, target))
  }

  const save = (markFinished: boolean) =>
    run(
      () =>
        backend.logWorkout({
          groupId: snapshot.groupId,
          alsoGroupIds: markFinished ? alsoOptions.filter((x) => x.on).map((x) => x.group.id) : [],
          date: info.date,
          mode: mission.mode,
          values: clean,
          markFinished,
        }),
      (res) => {
        if (!markFinished) {
          return planning ? `Plan saved 💾 — finish it on ${E.formatWeekdayDate(info.date)}` : `Progress saved 💾 — finish any time before ${E.CUTOFF}`
        }
        celebrate()
        const also = otherGroups.filter((g) => res.also?.includes(g.id))
        const there = also.length ? ` Counted in ${also.map(named).join(' and ')} too — send your video there as well 📹` : ''
        if (res.specialBonus) return `SPECIAL EVENT CLEARED! +${res.specialBonus} reserved skips ⭐⭐⭐${there}`
        if (res.status === 'SPECIAL_CLEARED') return 'Special Event log updated ⭐'
        if (finished) return 'Log updated ✅'
        return forFun ? `Logged, just for fun 💪${there}` : `CLEARED! Great work 🎉${there}`
      },
    )

  const switcher = info.isSpecialEvent ? (
    <PathSwitcher
      info={info}
      path={path}
      onChange={choosePath}
      disabled={!editable || finished}
      specialBlocked={
        special
          ? undefined
          : forFun
            ? "You're out of the game, so the Special Event and its +3 skips are off."
            : carry > 0 || helping
              ? 'Helping a friend uses the Regular workout, so the Special Event is off.'
              : undefined
      }
      note={
        finished
          ? `Locked in: ${ownerName ?? 'you'} finished the ${special ? 'Special Event' : 'Regular workout'}${ownerName ? '' : ' today'}.`
          : ownerName
            ? `${ownerName}'s pick so far — it locks when they mark the day done.`
            : undefined
      }
    />
  ) : undefined

  return (
    <>
      <MissionCard
        info={info}
        mission={mission}
        units={units}
        carryUnits={missionCarry}
        carryNames={carryNames}
        isToday={info.date === today}
        switcher={switcher}
      />

      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-wide sm:text-xl">
            <span aria-hidden="true">{ownerName ? '👀' : '👉'}</span>{' '}
            {ownerName ? `${ownerName.toUpperCase()}'S WORKOUT` : planning ? 'WHAT ARE YOU PLANNING?' : 'WHAT ARE YOU DOING TODAY?'}
          </h2>
          {single ? (
            <span className="inline-flex shrink-0 items-center rounded-full border-2 border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-violet-700 uppercase">
              {defs[0].label} only · no split
            </span>
          ) : (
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
          )}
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
                      {d.unitHint && <span className="ml-1 text-sm text-ink-soft normal-case">({d.unitHint})</span>}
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
                    inputMode={inputModeOf(d.key)}
                    format={(v) => E.formatExerciseValue(d.key, v)}
                    parse={(raw) => E.parseExerciseInput(d.key, raw)}
                    onChange={(v) => setOne(d.key, v)}
                  />
                  <div
                    className={cx(
                      'w-[4.6rem] text-right font-display text-[15px] leading-tight font-semibold tabular-nums sm:w-24 sm:text-lg',
                      !on && 'text-ink-soft',
                    )}
                  >
                    = {E.formatUnits(family, rowUnits)}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>

        {alsoOptions.map(({ group, resting, on }) => (
          <div key={group.id} className="mt-3 rounded-2xl border-2 border-violet-200 bg-violet-50 px-3 py-2">
            <Toggle checked={on} onChange={(next) => setAlsoPicks({ ...alsoPicks, [group.id]: next })} label={<>Also count this for {named(group)}</>} />
            <p className="mt-0.5 text-xs font-bold text-violet-700">
              {resting
                ? on
                  ? 'This replaces the skip you scheduled there today, so you keep it.'
                  : `You scheduled a skip there today. At ${E.CUTOFF} this workout counts instead, so you keep it either way.`
                : on
                  ? 'One workout, done in both groups when you finish.'
                  : `Today stays open in ${group.name}. At ${E.CUTOFF} this workout counts there by itself.`}
            </p>
          </div>
        ))}

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
          {!ownerName && (
            <ChunkyButton
              size="lg"
              tone={special ? 'violet' : 'coral'}
              className="relative flex-1 overflow-hidden"
              disabled={!canFinishNow}
              onClick={() => void save(true)}
            >
              <span className="shine pointer-events-none absolute inset-0" />
              <span aria-hidden="true">{special ? '🌟' : '🎉'}</span>
              {finished ? 'UPDATE MY LOG' : special ? 'FINISHED! CLAIM +3 SKIPS' : forFun ? 'FINISHED! (JUST FOR FUN)' : 'FINISHED! MARK AS DONE'}
            </ChunkyButton>
          )}
          {activeGroup && (
          <div className={cx('flex justify-center', !ownerName && 'sm:justify-start')}>
            <Toggle
              checked={!!log?.video_posted}
              disabled={!canPostVideo}
              onChange={(next) =>
                void run(() => backend.setVideoPosted(snapshot.groupId, info.date, next), next ? 'Video check-in ✓ — thanks for the proof!' : undefined)
              }
              label={<>Sent video to Group&nbsp;Chat!</>}
            />
          </div>
          )}
        </div>

        {canFinish && editable && !canFinishNow && (
          <p className="mt-2 text-center text-sm font-bold text-ink-soft">
            {log?.skip_planned
              ? 'Untick the scheduled skip before finishing this workout.'
              : `${
                  single && family === 'STRENGTH'
                    ? `${E.formatPoints(Math.max(0, needToFinish - units))} ${defs[0].plural}`
                    : E.formatUnits(family, Math.max(0, needToFinish - units))
                } more to clear ${special ? 'the Special Event' : 'today'}${committedCarry > 0 && !special ? ' (incl. the friend you carried)' : ''}`}
          </p>
        )}

        {((!finished && editable) || special) && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {!finished && editable && (
              <button
                type="button"
                onClick={() => void save(false)}
                disabled={!dirty || units === 0}
                className="btn-press inline-flex items-center gap-1.5 rounded-full border-2 border-line-strong bg-white px-3.5 py-1.5 text-sm font-extrabold text-ink shadow-[0_3px_0_0_var(--color-line)] disabled:opacity-50"
              >
                <Save className="size-4" /> Save Partial Progress
              </button>
            )}
            {special && (
              <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-white bg-gradient-to-r from-violet-400 to-violet-500 px-4 py-2 font-display text-[15px] font-semibold tracking-wide text-white shadow-[0_4px_0_0_#7c3aed]">
                <Sparkles className="size-4 text-amber-200" />
                {log?.status === 'SPECIAL_CLEARED' ? '+3 RESERVED SKIPS EARNED!' : 'SPECIAL EVENT = +3 RESERVED SKIPS'}
              </span>
            )}
          </div>
        )}
      </section>
    </>
  )
}
