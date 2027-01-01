import { ChevronDown, Link2, Link2Off, Pencil, Sparkles, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { valuesOfLog } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { ExerciseIcon } from './ExerciseIcon'
import { MissionCard, PathSwitcher } from './MissionCard'
import { missionOfPath, pathOfMission, type MissionPath } from './missionPath'
import { Stepper } from './Stepper'
import { Checkbox, ChunkyButton } from './ui'
import { UndoSheet } from './UndoSheet'
// PICTURE/VIDEO OFF: import { VideoToggle } from './VideoToggle'

const checkedFrom = (v: E.WorkoutValues) => E.ALL_EXERCISES.filter((d) => v[d.key] > 0).map((d) => d.key)
const inputModeOf = (key: E.ExerciseKey) => (key === 'distanceTenths' ? 'decimal' : key === 'plankSeconds' ? 'text' : 'numeric')

/** What the button under the day's own exercises adds: the other kind. */
const MIX_IN: Record<E.DayType, { icon: string; name: string; rate: string }> = {
  STRENGTH: { icon: '💪', name: 'strength', rate: '1 push-up = 0.1 km' },
  CARDIO_CORE: { icon: '🏃', name: 'cardio', rate: '0.1 km = 1 push-up' },
}

/** Changes to a finished workout that I haven't saved, per day: they are still there after a look at another page, unless what is saved has changed. */
interface Draft {
  path: MissionPath
  values: E.WorkoutValues
  checked: E.ExerciseKey[]
  autoSplit: boolean
  /** What was saved then. */
  base: string
}
const drafts = new Map<string, Draft>()

/** In place of a save button. `next`: what is left to do, since saved isn't finished. */
function SaveStatus({ state, next }: { state?: 'SAVING' | 'OFFLINE'; next?: string }) {
  const { guest, practice } = useApp()
  if (practice) return null
  if (guest?.temporary) {
    return <p role="status" className="mt-3 text-center text-xs font-bold text-sos-ink">Unsaved changes will be lost on reload. {next}</p>
  }
  return (
    <p role="status" className={cx('mt-3 text-center text-xs font-bold', state === 'OFFLINE' ? 'text-sos-ink' : 'text-ink-soft')}>
      {state === 'OFFLINE'
        ? "📴 No connection, so this isn't saved yet. Keep the app open: it saves once you're back online."
        : [`💾 ${state === 'SAVING' ? 'Saving…' : 'Changes save by themselves.'}`, next].filter(Boolean).join(' ')}
    </p>
  )
}

/**
 * Mission card + checkbox auto-balancer + action row. Owns the path and workout values on screen. Until the
 * day is finished every change is saved by itself, so the calendar follows. A finished workout is locked: Edit opens it
 * and Save changes keeps what was changed, and Undo takes the FINISHED back, on any day however long ago. Remount it (via `key`) per date; within a day it adopts stored values only when
 * they change underneath (another device, time-travel autopilot), so nothing here wipes edits.
 * All six exercises count on a Regular day: its own kind is listed first, and the other
 * one opens below it. With `ownerName` it shows a friend's log, read-only (no Finish button).
 * `forFun`: I'm out of the game, so finishing only counts for me.
 */
export function WorkoutLogger({
  info,
  log,
  savedMission,
  reservedLoad,
  carryNames,
  helping,
  editable,
  canFinish,
  // PICTURE/VIDEO OFF: canPostVideo,
  forFun = false,
  ownerName,
}: {
  info: E.DayInfo
  log: DailyLog | undefined
  /** What the day is on the calendar: strength, cardio or the Special Event. */
  savedMission: E.Mission
  /** Promised to friends that day and still to be done (E.loadUnits). */
  reservedLoad: number
  carryNames: string[]
  /** Helping a friend that day, or offering to: that takes the Regular workout. */
  helping: boolean
  editable: boolean
  canFinish: boolean
  // PICTURE/VIDEO OFF: it can still be ticked off after the day itself.
  // canPostVideo: boolean
  forFun?: boolean
  /** Whose log this is, when it isn't yours: shown read-only. */
  ownerName?: string
}) {
  const { backend, run, busy, notify, celebrate, today, isLive, snapshot, setDayType, saveWorkout, unsavedWorkouts, practice } = useApp()
  const keepsDraft = editable && !practice
  const planning = info.date > today && !isLive(info.date)
  const committedLoad = log?.rescue_carry_units ?? 0
  const load = committedLoad + reservedLoad
  const finished = E.isWorkoutDone(log?.status)
  const saved = valuesOfLog(log)
  const savedPath = pathOfMission(savedMission)
  const savedSig = JSON.stringify(saved)
  const draftKey = [snapshot.meId, info.date].join('|')
  const base = `${savedPath}|${savedSig}`
  const [draft] = useState(() => {
    const kept = keepsDraft ? drafts.get(draftKey) : undefined
    return kept?.base === base ? kept : undefined
  })
  const [path, setPath] = useState<MissionPath>(draft?.path ?? savedPath)
  const [values, setValues] = useState<E.WorkoutValues>(draft?.values ?? saved)
  const [checked, setChecked] = useState<E.ExerciseKey[]>(() => draft?.checked ?? checkedFrom(saved))
  const [synced, setSynced] = useState({ path: savedPath, sig: savedSig })
  if (savedPath !== synced.path || savedSig !== synced.sig) {
    setSynced({ path: savedPath, sig: savedSig })
    if (savedPath !== synced.path) setPath(savedPath)
    if (savedSig !== synced.sig && savedSig !== JSON.stringify(E.sanitizeWorkout(missionOfPath(info.date, path), values))) {
      setValues(saved)
      setChecked(checkedFrom(saved))
    }
  }

  /** A finished workout is being changed. */
  const [editing, setEditing] = useState(!!draft)
  const [undoing, setUndoing] = useState(false)
  const changing = editing && finished && editable
  /** The boxes can be ticked. */
  const open = editable && (!finished || editing)

  const mission = missionOfPath(info.date, path)
  const family = mission.family
  const special = mission.mode === 'SPECIAL_EVENT'
  const [autoSplit, setAutoSplit] = useState(draft?.autoSplit ?? true)
  // Rescue loads ride on the Regular workout only (Special Event can't carry a friend).
  const target = E.finishNeed(mission, special ? 0 : load)
  const units = E.missionUnits(mission, values)
  const needToFinish = E.finishNeed(mission, special ? 0 : committedLoad)
  const clean = E.sanitizeWorkout(mission, values)
  const dirty = path !== savedPath || JSON.stringify(clean) !== JSON.stringify(E.sanitizeWorkout(mission, saved))
  const enough = units >= needToFinish
  const canFinishNow = enough && (finished ? changing && dirty : canFinish && editable && !log?.skip_planned)
  useEffect(() => {
    if (!keepsDraft) return
    if (dirty) drafts.set(draftKey, { path, values, checked, autoSplit, base })
    else drafts.delete(draftKey)
  }, [keepsDraft, dirty, draftKey, path, values, checked, autoSplit, base])
  // A Special Event is push-ups only: one row, nothing to split.
  const defs = mission.exercises
  const single = defs.length === 1
  const own = defs.filter((d) => d.family === family)
  const others = defs.filter((d) => d.family !== family)
  /** Something of the other kind is in there already, so it can't be folded away. */
  const mixing = others.some((d) => checked.includes(d.key) || values[d.key] > 0)
  const [mixOpen, setMixOpen] = useState(false)
  const counts = (k: E.ExerciseKey) => defs.some((d) => d.key === k)
  const countedBoxes = checked.filter(counts)

  const autosaves = editable && !finished
  /** New numbers from me: on screen at once, and saved unless the day is finished. */
  const change = (next: E.WorkoutValues, on: E.Mission = mission) => {
    setValues(next)
    if (!autosaves) return
    const kept = E.sanitizeWorkout(on, next)
    if (on !== mission || JSON.stringify(kept) !== savedSig) saveWorkout(info.date, on, kept)
  }

  const toggleBox = (key: E.ExerciseKey, on: boolean) => {
    const next = on ? [...checked, key] : checked.filter((k) => k !== key)
    const boxes = next.filter(counts)
    setChecked(next)
    if (on) change(autoSplit ? E.autoFill(defs, boxes, target, values) : values)
    else change(autoSplit ? E.redistribute(defs, { ...values, [key]: 0 }, boxes, target) : { ...values, [key]: 0 })
  }

  const setOne = (key: E.ExerciseKey, raw: number) => {
    const value = Math.max(0, Math.min(99_999, raw))
    const next = checked.includes(key) ? checked : [...checked, key]
    const boxes = next.filter(counts)
    if (value === 0 && boxes.length > 1) return toggleBox(key, false)
    setChecked(next)
    change(autoSplit ? E.rebalance(defs, values, boxes, key, value, target) : { ...values, [key]: value })
  }

  const choosePath = (p: MissionPath) => {
    if (p === path) return
    const next = missionOfPath(info.date, p)
    setPath(p)
    // Strength or cardio weighs the same, so what's ticked stays as it is. Only the Special Event has a target of its own.
    if (next.mode === mission.mode) {
      // A workout still waiting to be saved carries the day's kind with it. A finished one waits for Save changes.
      if (!autosaves || unsavedWorkouts.has(info.date)) change(values, next)
      else setDayType(info.date, next.family)
    } else {
      const boxes = checked.filter((k) => next.exercises.some((d) => d.key === k))
      const nextTarget = E.finishNeed(next, next.mode === 'REGULAR' ? load : 0)
      change(autoSplit && boxes.length ? E.redistribute(next.exercises, values, boxes, nextTarget) : values, next)
    }
    if (next.mode === 'SPECIAL_EVENT') {
      const only = next.exercises.length === 1 ? ` — ${next.exercises[0].label.toLowerCase()} only, no splitting` : ''
      notify(`Special Event! ${E.missionEquivalents(next)[0]}${only} = +3 reserved skips ⭐`, 'gold')
    }
  }

  const setAuto = (on: boolean) => {
    setAutoSplit(on)
    if (on && countedBoxes.length) change(E.redistribute(defs, values, countedBoxes, target))
  }

  const finish = () =>
    run(
      () =>
        backend.logWorkout({
          groupId: snapshot.groupId,
          date: info.date,
          type: mission.family,
          mode: mission.mode,
          values: clean,
          markFinished: true,
        }),
      (res) => {
        if (finished) return 'Changes saved ✅'
        celebrate()
        if (res.specialBonus) return `SPECIAL EVENT CLEARED! +${res.specialBonus} reserved skips ⭐⭐⭐`
        return forFun ? 'Logged, just for fun 💪' : 'CLEARED! Great work 🎉'
      },
    ).then((res) => res && setEditing(false))

  /** Back to what is saved. */
  const discard = () => {
    setPath(savedPath)
    setValues(saved)
    setChecked(checkedFrom(saved))
    setEditing(false)
  }

  // On a normal day there is nothing left to choose once it is finished, or on a friend's. Changing between a Regular workout and the
  // Special Event takes an Undo first, as that one pays skips.
  const switcher = info.isSpecialEvent || open ? (
    <PathSwitcher
      info={info}
      path={path}
      onChange={choosePath}
      disabled={!open || (finished && special)}
      specialBlocked={
        special || !info.isSpecialEvent || (finished && !changing)
          ? undefined
          : changing
            ? 'To do the Special Event instead, undo this workout first.'
          : forFun
            ? "You're out of the game, so the Special Event and its +3 skips are off."
            : load > 0 || helping
              ? 'Helping a friend uses the Regular workout, so the Special Event is off.'
              : undefined
      }
      note={
        finished
          ? changing && !special
            ? 'Strength or cardio: this is how your calendar shows it.'
            : `Locked in: ${ownerName ?? 'you'} finished the ${special ? 'Special Event' : 'Regular workout'}.`
          : ownerName
            ? `${ownerName}'s pick so far.`
            : undefined
      }
    />
  ) : undefined

  const row = (d: E.ExerciseDef) => {
    const on = checked.includes(d.key)
    const value = values[d.key]
    return (
      <li key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <div className="flex min-w-0 flex-[1_1_13rem] items-center gap-2.5">
          <Checkbox checked={on} onChange={(next) => toggleBox(d.key, next)} label={d.label} disabled={!open} />
          <ExerciseIcon kind={d.key} className={cx(!on && 'opacity-70')} />
          <div className="min-w-0">
            <div className="font-display text-lg leading-tight font-semibold uppercase">
              {d.label}
              {d.unitHint && <span className="ml-1 text-sm text-ink-soft normal-case">({d.unitHint})</span>}
            </div>
            <div className="text-[13px] font-semibold text-ink-soft">({d.rate[family]})</div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2.5">
          <Stepper
            value={value}
            step={d.step}
            label={d.label}
            dim={!on}
            disabled={!open}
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
            = {E.formatUnits(family, value * d.unitValue)}
          </div>
        </div>
      </li>
    )
  }
  const mix = others.length > 0 && (open || mixing) ? MIX_IN[others[0].family] : null
  const showMix = mixing || mixOpen

  return (
    <>
      <MissionCard
        info={info}
        mission={mission}
        units={units}
        carryUnits={target - mission.requiredUnits}
        carryNames={carryNames}
        isToday={info.date === today}
        switcher={switcher}
      />

      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-wide sm:text-xl">
            <span aria-hidden="true">{ownerName ? '👀' : '👉'}</span>{' '}
            {ownerName ? `${ownerName.toUpperCase()}'S WORKOUT` : changing ? 'CHANGE WHAT YOU DID' : finished ? 'WHAT YOU DID' : planning ? 'WHAT ARE YOU PLANNING?' : 'WHAT ARE YOU DOING TODAY?'}
          </h2>
          {single ? (
            <span className="inline-flex shrink-0 items-center rounded-full border-2 border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-violet-700 uppercase">
              {defs[0].label} only · no split
            </span>
          ) : (
          <button
            type="button"
            onClick={() => setAuto(!autoSplit)}
            disabled={!open}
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

        <div data-tour="workout">
        <ul className="divide-y-2 divide-dashed divide-line">{own.map(row)}</ul>
        {mix && (
          <>
            <button
              type="button"
              aria-expanded={showMix}
              disabled={mixing}
              onClick={() => setMixOpen(!mixOpen)}
              className="mt-1 flex w-full items-center gap-2 rounded-2xl border-2 border-dashed border-sky-pop/50 bg-sky-wash px-3 py-2 text-left"
            >
              <span aria-hidden="true">{mix.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="font-display text-base leading-tight font-semibold text-sky-ink">
                  {showMix ? `Mixed with ${mix.name}` : `Mix in ${mix.name}`}
                </span>
                <span className="block text-xs font-bold text-ink-soft">{mix.rate}</span>
              </span>
              {!mixing && <ChevronDown className={cx('size-5 shrink-0 text-sky-ink transition-transform', showMix && 'rotate-180')} />}
            </button>
            {showMix && <ul className="divide-y-2 divide-dashed divide-line">{others.map(row)}</ul>}
          </>
        )}
        </div>

        <div data-tour="finish" className="mt-3 flex flex-col gap-3 empty:hidden sm:flex-row sm:items-center">
          {finished && !changing && editable && (
            <div className="flex flex-1 gap-2">
              <ChunkyButton tone="white" className="flex-1" onClick={() => setEditing(true)}>
                <Pencil className="size-4" strokeWidth={3} /> Edit
              </ChunkyButton>
              <ChunkyButton tone="white" className="flex-1" onClick={() => setUndoing(true)}>
                <Undo2 className="size-4" strokeWidth={3} /> Undo
              </ChunkyButton>
            </div>
          )}
          {!ownerName && (!finished || changing) && (
            <ChunkyButton
              size="lg"
              tone={special ? 'violet' : 'coral'}
              className="relative flex-1 overflow-hidden"
              disabled={busy || !canFinishNow}
              onClick={() => void finish()}
            >
              {canFinishNow && <span className="shine pointer-events-none absolute inset-0" />}
              <span aria-hidden="true">{changing ? '💾' : special ? '🌟' : '🎉'}</span>
              {changing ? 'SAVE CHANGES' : special ? 'FINISHED! CLAIM +3 SKIPS' : forFun ? 'FINISHED! (JUST FOR FUN)' : 'FINISHED! MARK AS DONE'}
            </ChunkyButton>
          )}
          {changing && (
            <ChunkyButton tone="white" onClick={discard}>
              Cancel
            </ChunkyButton>
          )}
          {/* PICTURE/VIDEO OFF
          {activeGroup && (
          <div className={cx('flex justify-center', !ownerName && 'sm:justify-start')}>
            <VideoToggle date={info.date} log={log} disabled={!canPostVideo} />
          </div>
          )}
          */}
        </div>

        {undoing && finished && <UndoSheet date={info.date} onClose={() => setUndoing(false)} />}

        {(finished ? changing && !enough : canFinish && editable && !canFinishNow) && (
          <p className="mt-2 text-center text-sm font-bold text-ink-soft">
            {log?.skip_planned
              ? 'Untick the skip before finishing this workout.'
              : `${
                  single && family === 'STRENGTH'
                    ? `${E.formatPoints(Math.max(0, needToFinish - units))} ${defs[0].plural}`
                    : E.formatUnits(family, Math.max(0, needToFinish - units))
                } more to clear ${special ? 'the Special Event' : info.date === today ? 'today' : 'this day'}${committedLoad > 0 && !special ? ' (incl. the friend you carried)' : ''}`}
          </p>
        )}

        {autosaves && (
          <SaveStatus
            state={unsavedWorkouts.get(info.date)}
            next={forFun ? undefined : `${planning ? 'This is only a plan: the' : 'The'} day counts once you ${planning ? 'do it and ' : ''}tap FINISHED${planning ? ' on the day' : ''}.`}
          />
        )}

        {special && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-white bg-gradient-to-r from-violet-400 to-violet-500 px-4 py-2 font-display text-[15px] font-semibold tracking-wide text-white shadow-[0_4px_0_0_#7c3aed]">
              <Sparkles className="size-4 text-amber-200" />
              {log?.status === 'SPECIAL_CLEARED' ? '+3 RESERVED SKIPS EARNED!' : 'SPECIAL EVENT = +3 RESERVED SKIPS'}
            </span>
          </div>
        )}
      </section>
    </>
  )
}
