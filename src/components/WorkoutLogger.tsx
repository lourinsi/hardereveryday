import { Check, Link2, Link2Off, Pencil, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { valuesOfLog } from '../lib/selectors'
import type { DailyLog } from '../lib/types'
import { useApp } from '../state/appContext'
import { ExerciseEmoji } from './ExerciseEmoji'
import { ExerciseIcon } from './ExerciseIcon'
import { Mascot } from './Mascot'
import { MissionCard, PathSwitcher } from './MissionCard'
import { missionOfPath, pathOfMission, type MissionPath } from './missionPath'
import { Stepper } from './Stepper'
import { ChunkyButton, Pill } from './ui'
import { UndoSheet } from './UndoSheet'
// PICTURE/VIDEO OFF: import { VideoToggle } from './VideoToggle'

const checkedFrom = (v: E.WorkoutValues) => E.ALL_EXERCISES.filter((d) => v[d.key] > 0).map((d) => d.key)
const inputModeOf = (key: E.ExerciseKey) => (key === 'distanceTenths' ? 'decimal' : key === 'plankSeconds' ? 'text' : 'numeric')

/** Names short enough for a tile, and for the row below it. */
const TILE: Partial<Record<E.ExerciseKey, string>> = { jumps: 'Rope / Jacks' }
const ROW: Partial<Record<E.ExerciseKey, { name?: string; unit?: string }>> = {
  distanceTenths: { unit: 'km' },
  plankSeconds: { unit: 'min:sec' },
  jumps: { name: 'Jumps' },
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

/** In place of a save button: how the saving goes, or else `hint`. */
function SaveStatus({ state, hint }: { state?: 'SAVING' | 'OFFLINE'; hint: string }) {
  const { guest, practice } = useApp()
  if (practice) return null
  const warning = guest?.temporary
    ? '⚠️ This browser can’t save: a reload clears it.'
    : state === 'OFFLINE'
      ? '📴 No connection, so this isn’t saved yet. Keep the app open.'
      : null
  return (
    <p role="status" className={cx('mt-3 text-center text-[13px] font-bold', warning ? 'text-sos-ink' : 'text-ink-soft')}>
      {warning ?? (state === 'SAVING' ? 'Saving…' : hint)}
    </p>
  )
}

/** A finished day in one card: what was done, and for my own the way to change that or take it back. */
function DoneCard({
  info,
  log,
  exercises,
  carry,
  ownerName,
  forFun,
  onEdit,
  onUndo,
}: {
  info: E.DayInfo
  log: DailyLog
  /** What was done, each with its number. */
  exercises: readonly { def: E.ExerciseDef; n: number }[]
  /** "18 pts": how much of it was a friend's workout. */
  carry?: string
  ownerName?: string
  forFun: boolean
  /** Left out where nothing can be changed. */
  onEdit?: () => void
  onUndo?: () => void
}) {
  const special = log.status === 'SPECIAL_CLEARED'
  const title = special
    ? 'Special Event cleared!'
    : ownerName
      ? `${ownerName} did it!`
      : forFun
        ? 'Done, just for fun!'
        : log.resolved_via === 'grace_self'
          ? 'Done, a little late!'
          : `Day ${info.dayOfYear} done!`
  return (
    <section
      data-tour="finish"
      className={cx(
        'relative flex flex-col items-center gap-3 overflow-hidden rounded-[1.75rem] border-[3px] border-white bg-gradient-to-b p-5 text-center',
        special
          ? 'from-violet-100 to-violet-200 shadow-[0_5px_0_0_#a78bfa,0_18px_30px_-20px_rgba(91,33,182,0.55)]'
          : 'from-mint-wash to-emerald-100 shadow-[0_5px_0_0_#86efac,0_18px_30px_-20px_rgba(22,101,52,0.5)]',
      )}
    >
      <div className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-white/40" />
      <div className="pointer-events-none absolute -bottom-12 -left-12 size-36 rounded-full bg-white/30" />
      <Mascot mood="party" className="size-28 animate-bob" />
      <h2 className={cx('sticker relative font-display text-3xl leading-tight font-bold', special ? 'text-violet-500' : 'text-mint-deep')}>{title}</h2>
      {special && <Pill tone="amber">+{E.SPECIAL_EVENT_BONUS} 🪙</Pill>}
      {exercises.length > 0 && (
        <ul className="relative flex flex-wrap justify-center gap-2">
          {exercises.map(({ def, n }) => (
            <li key={def.key} className="flex items-center gap-1.5 rounded-full bg-white/85 px-3.5 py-1 font-display text-lg font-semibold">
              <span aria-hidden="true">
                <ExerciseEmoji kind={def.key} />
              </span>
              {E.exerciseText(def, n)}
            </li>
          ))}
        </ul>
      )}
      {carry && <p className="relative text-sm font-bold text-violet-700">🤝 {carry} for a friend</p>}
      {(log.grace_note || log.note) && (
        <p className="relative text-sm font-semibold text-ink-soft">{[log.grace_note && `“${log.grace_note}”`, log.note].filter(Boolean).join(' · ')}</p>
      )}
      {(onEdit || onUndo) && (
        <div className="relative flex gap-2">
          {onEdit && (
            <ChunkyButton tone="white" size="sm" onClick={onEdit}>
              <Pencil className="size-4" strokeWidth={3} /> Edit
            </ChunkyButton>
          )}
          {onUndo && (
            <ChunkyButton tone="white" size="sm" onClick={onUndo}>
              <Undo2 className="size-4" strokeWidth={3} /> Undo
            </ChunkyButton>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * Mission card + exercise tiles with the auto-balancer + action row. Owns the path and workout values on screen. Until the
 * day is finished every change is saved by itself, so the calendar follows. A finished workout is locked and becomes one card: Edit
 * opens it and Save changes keeps what was changed, and Undo takes the FINISHED back, on any day however long ago. Remount it (via `key`) per date; within a day it adopts stored values only when
 * they change underneath (another device, time-travel autopilot), so nothing here wipes edits.
 * All six exercises count on a Regular day, its own kind first, which is picked already: tap the ones you do, and each gets a row for its number.
 * With `ownerName` it shows a friend's log, read-only (no Finish button).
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
  early = false,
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
  /** A day from before I joined: no Special Event, as that pays skips. */
  early?: boolean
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
  const [entered, setValues] = useState<E.WorkoutValues>(draft?.values ?? saved)
  const [ticked, setChecked] = useState<E.ExerciseKey[]>(() => draft?.checked ?? checkedFrom(saved))
  /** I have picked something here, or taken it away. */
  const [touched, setTouched] = useState(false)
  const [synced, setSynced] = useState({ path: savedPath, sig: savedSig })
  if (savedPath !== synced.path || savedSig !== synced.sig) {
    setSynced({ path: savedPath, sig: savedSig })
    if (savedPath !== synced.path) setPath(savedPath)
    if (savedSig !== synced.sig && savedSig !== JSON.stringify(E.sanitizeWorkout(missionOfPath(info.date, path), entered))) {
      setValues(saved)
      setChecked(checkedFrom(saved))
      setTouched(false)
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
  // A Special Event is push-ups only: one row, nothing to pick or to split.
  const defs = mission.exercises
  const single = defs.length === 1
  /**
   * Until I pick something myself, the day's own exercise is picked for all of it: push-ups, or the run on a cardio day. Only on screen:
   * nothing is saved before I change it or tap FINISHED, so to friends and in the reminders the day is as open as it really is.
   */
  const byDefault = open && !finished && !touched && checkedFrom(saved).length === 0
  const checked = byDefault ? [defs[0].key] : ticked
  const values = byDefault ? E.autoFill(defs, checked, target, saved) : entered
  const units = E.missionUnits(mission, values)
  const needToFinish = E.finishNeed(mission, special ? 0 : committedLoad)
  const clean = E.sanitizeWorkout(mission, values)
  const dirty = !byDefault && (path !== savedPath || JSON.stringify(clean) !== JSON.stringify(E.sanitizeWorkout(mission, saved)))
  const enough = units >= needToFinish
  const canFinishNow = enough && (finished ? changing && dirty : canFinish && editable && !log?.skip_planned)
  useEffect(() => {
    if (!keepsDraft) return
    if (dirty) drafts.set(draftKey, { path, values: entered, checked: ticked, autoSplit, base })
    else drafts.delete(draftKey)
  }, [keepsDraft, dirty, draftKey, path, entered, ticked, autoSplit, base])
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
    setTouched(true)
    setChecked(next)
    if (on) change(autoSplit ? E.autoFill(defs, boxes, target, values) : values)
    else change(autoSplit ? E.redistribute(defs, { ...values, [key]: 0 }, boxes, target) : { ...values, [key]: 0 })
  }

  const setOne = (key: E.ExerciseKey, raw: number) => {
    const value = Math.max(0, Math.min(99_999, raw))
    const next = checked.includes(key) ? checked : [...checked, key]
    const boxes = next.filter(counts)
    if (value === 0 && boxes.length > 1) return toggleBox(key, false)
    setTouched(true)
    setChecked(next)
    change(autoSplit ? E.rebalance(defs, values, boxes, key, value, target) : { ...values, [key]: value })
  }

  const choosePath = (p: MissionPath) => {
    if (p === path) return
    const next = missionOfPath(info.date, p)
    setPath(p)
    // Only what I ticked myself goes along. Without any, the new kind of day comes with its own exercise picked.
    const boxes = ticked.filter((k) => next.exercises.some((d) => d.key === k))
    if (boxes.length === 0) setTouched(false)
    // Strength or cardio weighs the same, so that stays as it is. Only the Special Event has a target of its own.
    if (next.mode === mission.mode) {
      // A workout still waiting to be saved carries the day's kind with it. A finished one waits for Save changes.
      if (!autosaves || unsavedWorkouts.has(info.date)) change(entered, next)
      else setDayType(info.date, next.family)
    } else {
      const nextTarget = E.finishNeed(next, next.mode === 'REGULAR' ? load : 0)
      change(autoSplit && boxes.length ? E.redistribute(next.exercises, entered, boxes, nextTarget) : entered, next)
    }
    if (next.mode === 'SPECIAL_EVENT') {
      const only = next.exercises.length === 1 ? `, ${next.exercises[0].plural} only` : ''
      notify(`⭐ Special Event${only}: worth +${E.SPECIAL_EVENT_BONUS} 🪙`, 'gold')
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
        if (res.specialBonus) return `⭐ SPECIAL EVENT CLEARED! +${res.specialBonus} 🪙`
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

  if (finished && !changing && log) {
    return (
      <>
        <DoneCard
          info={info}
          log={log}
          exercises={savedMission.exercises.filter((d) => saved[d.key] > 0).map((def) => ({ def, n: saved[def.key] }))}
          carry={committedLoad > 0 ? E.formatLoad(family, committedLoad) : undefined}
          ownerName={ownerName}
          forFun={forFun}
          onEdit={editable ? () => setEditing(true) : undefined}
          onUndo={editable ? () => setUndoing(true) : undefined}
        />
        {/* PICTURE/VIDEO OFF
        {activeGroup && <VideoToggle date={info.date} log={log} disabled={!canPostVideo} />}
        */}
        {undoing && <UndoSheet date={info.date} onClose={() => setUndoing(false)} />}
      </>
    )
  }

  // Changing between a Regular workout and the Special Event takes an Undo first, as that one pays skips.
  const switcher = (info.isSpecialEvent || open) && (
    <PathSwitcher
      info={info}
      path={path}
      onChange={choosePath}
      disabled={!open || (finished && special)}
      specialBlocked={
        special || !info.isSpecialEvent || !open
          ? undefined
          : changing
            ? 'Undo this workout first to do the Special Event.'
            : early
              ? 'The Special Event was only on the day itself.'
              : forFun
                ? 'You’re out of the game, so the Special Event is off.'
                : load > 0 || helping
                  ? 'You’re helping a friend, so the Special Event is off.'
                  : undefined
      }
    />
  )
  const left = Math.max(0, needToFinish - units)
  const toGo = single && family === 'STRENGTH' ? `${E.formatPoints(left)} ${left === E.UNITS_PER_POINT ? defs[0].singular : defs[0].plural} to go` : `${E.formatUnits(family, left)} to go`
  const rows = defs.filter((d) => values[d.key] > 0 || (open && (single || checked.includes(d.key))))

  return (
    <>
      {/* The stars count what is logged. A day nobody has touched must not look done. */}
      <MissionCard mission={mission} units={byDefault ? 0 : units} carryUnits={target - mission.requiredUnits} carryNames={carryNames} switcher={switcher} />

      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex min-h-8 items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold sm:text-xl">
            {ownerName ? `👀 ${ownerName}’s workout` : changing ? '✏️ What did you do?' : single ? `⭐ ${defs[0].label} only` : open ? '👉 Pick your workout' : '💪 Your workout'}
          </h2>
          {open && !single && countedBoxes.length > 1 && (
            <button
              type="button"
              aria-pressed={autoSplit}
              onClick={() => setAuto(!autoSplit)}
              className={cx(
                'inline-flex shrink-0 items-center gap-1 rounded-full border-2 px-2.5 py-1 text-xs font-extrabold transition-colors',
                autoSplit ? 'border-sky-pop/40 bg-sky-wash text-sky-ink' : 'border-line bg-cream text-ink-soft',
              )}
              title={autoSplit ? 'Change one, and the others follow' : 'Each number is on its own'}
            >
              {autoSplit ? <Link2 className="size-3.5" /> : <Link2Off className="size-3.5" />}
              Auto-split {autoSplit ? 'on' : 'off'}
            </button>
          )}
        </div>

        <div data-tour="workout">
          {open && !single && (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {defs.map((d) => {
                const on = checked.includes(d.key)
                return (
                  <button
                    key={d.key}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={d.label}
                    onClick={() => toggleBox(d.key, !on)}
                    className={cx(
                      'btn-press relative flex flex-col items-center gap-0.5 rounded-2xl border-[3px] px-0.5 pt-1.5 pb-2 font-display text-sm leading-tight font-semibold transition-colors',
                      on ? 'border-sky-pop bg-sky-wash text-sky-ink shadow-[0_3px_0_0_#60a5fa]' : 'border-line bg-cream/60 text-ink-soft shadow-[0_3px_0_0_var(--color-line)]',
                    )}
                  >
                    <ExerciseIcon kind={d.key} className="size-14" />
                    {TILE[d.key] ?? d.label}
                    {on && (
                      <span className="absolute -top-2 -right-1.5 grid size-6 animate-pop place-items-center rounded-full border-2 border-white bg-sky-pop text-white shadow-sm">
                        <Check className="size-3.5" strokeWidth={4} />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
          {rows.length > 0 ? (
            <ul className={cx('space-y-2', open && !single && 'mt-4')}>
              {rows.map((d) => (
                <li key={d.key} className="flex items-center gap-2.5">
                  <span aria-hidden="true">
                    <ExerciseEmoji kind={d.key} className="text-2xl" />
                  </span>
                  {open ? (
                    <>
                      <span className="min-w-0 flex-1 font-display text-base leading-tight font-semibold">
                        {ROW[d.key]?.name ?? d.label}
                        {ROW[d.key]?.unit && <span className="ml-1 text-sm whitespace-nowrap text-ink-soft">{ROW[d.key]?.unit}</span>}
                      </span>
                      <Stepper
                        value={values[d.key]}
                        step={d.step}
                        label={d.label}
                        inputMode={inputModeOf(d.key)}
                        format={(v) => E.formatExerciseValue(d.key, v)}
                        parse={(raw) => E.parseExerciseInput(d.key, raw)}
                        onChange={(v) => setOne(d.key, v)}
                      />
                    </>
                  ) : (
                    <span className="font-display text-lg font-semibold">{E.exerciseText(d, values[d.key])}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            !open && <p className="text-sm font-bold text-ink-soft">Nothing yet.</p>
          )}
        </div>

        {!ownerName && (canFinish || changing) && (
          <div data-tour="finish" className="mt-4 flex gap-2">
            <ChunkyButton
              size="lg"
              tone={!canFinishNow ? 'white' : special ? 'violet' : 'coral'}
              className="relative flex-1 overflow-hidden"
              disabled={busy || !canFinishNow}
              onClick={() => void finish()}
            >
              {canFinishNow && <span className="shine pointer-events-none absolute inset-0" />}
              {!enough
                ? units > 0 || countedBoxes.length > 0
                  ? toGo
                  : '👆 Pick one'
                : changing
                  ? '💾 Save changes'
                  : special
                    ? `🌟 FINISHED! +${E.SPECIAL_EVENT_BONUS} 🪙`
                    : '🎉 FINISHED!'}
            </ChunkyButton>
            {changing && (
              <ChunkyButton tone="white" onClick={discard}>
                Cancel
              </ChunkyButton>
            )}
          </div>
        )}
        {planning && autosaves && (
          <p className="mt-4 rounded-2xl border-2 border-dashed border-sky-pop/50 bg-sky-wash px-3 py-2.5 text-center text-sm font-bold text-sky-ink">
            🔭 {!byDefault && countedBoxes.length > 0 ? 'Planned!' : 'Plan ahead.'} Tap FINISHED on {E.formatShortDate(info.date)}.
          </p>
        )}
        {autosaves && (unsavedWorkouts.has(info.date) || (byDefault ? canFinishNow && !forFun : units > 0)) && (
          <SaveStatus state={unsavedWorkouts.get(info.date)} hint={canFinishNow && !forFun ? 'Your day counts once you tap it 👆' : '✓ Saved'} />
        )}
      </section>
    </>
  )
}
