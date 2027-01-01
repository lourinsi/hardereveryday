import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import * as E from '../lib/harderEveryday'
import { nameList } from '../lib/notifications'
import { findLogIn, helpingOn, isBeforeStart, lacksSkipsFor, missionIn, nameOf, reservedLoadOf, valuesOfLog } from '../lib/selectors'
import { useApp } from '../state/appContext'

/** How long a tap waits for a second one. */
const DOUBLE_MS = 300
/** How long a press takes to be a hold, and how far it can slip: further is a scroll. */
const HOLD_MS = 450
const SLIP_PX = 10

/** Keeps clicks that weren't meant for it away from what has just opened: for a moment, or else the one that ends a press. */
function swallowClicks(ms?: number) {
  const stop = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  const off = () => window.removeEventListener('click', stop, true)
  window.addEventListener('click', stop, true)
  if (ms !== undefined) {
    setTimeout(off, ms)
    return
  }
  // The click comes right after letting go.
  const released = () => {
    for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, released, true)
    setTimeout(off, 80)
  }
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, released, true)
}

interface DayTaps {
  onTap: (date: E.ISODate) => void
  onDoubleTap: (date: E.ISODate) => void
  onHold: (date: E.ISODate, el: HTMLElement) => void
}

/** What a day of the calendar listens to: a tap, two in a row, and holding it or a right-click. The keyboard's Enter is a tap, and its menu key a hold. */
export function useDayTaps(taps: DayTaps) {
  const latest = useRef(taps)
  useEffect(() => {
    latest.current = taps
  })
  const tapped = useRef<{ date: E.ISODate; timer: number } | null>(null)
  const pressed = useRef<{ x: number; y: number; timer: number } | null>(null)
  const letGo = () => {
    if (pressed.current) window.clearTimeout(pressed.current.timer)
    pressed.current = null
  }
  const forget = () => {
    const last = tapped.current
    if (last) window.clearTimeout(last.timer)
    tapped.current = null
    return last?.date
  }
  useEffect(
    () => () => {
      window.clearTimeout(tapped.current?.timer)
      window.clearTimeout(pressed.current?.timer)
    },
    [],
  )
  return (date: E.ISODate) => ({
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (e.detail === 0) return latest.current.onTap(date)
      if (forget() === date) return latest.current.onDoubleTap(date)
      const timer = window.setTimeout(() => {
        tapped.current = null
        // A second tap that comes too late would land on the day that has just opened.
        swallowClicks(250)
        latest.current.onTap(date)
      }, DOUBLE_MS)
      tapped.current = { date, timer }
    },
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      letGo()
      if (e.button !== 0) return
      const el = e.currentTarget
      const timer = window.setTimeout(() => {
        pressed.current = null
        forget()
        swallowClicks()
        if ('vibrate' in navigator) navigator.vibrate(12)
        latest.current.onHold(date, el)
      }, HOLD_MS)
      pressed.current = { x: e.clientX, y: e.clientY, timer }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const from = pressed.current
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLIP_PX) letGo()
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onPointerLeave: letGo,
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      e.preventDefault()
      letGo()
      latest.current.onHold(date, e.currentTarget)
    },
  })
}

/** What can be done with a day of mine without opening it. */
export function useQuickDay() {
  const { snapshot, me, today, canPlan, isLoaded, setSkipPlanned, setDayType, saveWorkout, unsavedWorkouts, notify, practice } = useApp()
  const logOf = (date: E.ISODate) => findLogIn(snapshot, me.id, date)
  /** Nothing is saved during the tour, so there is nothing to undo. */
  const said = (text: string, undo: () => void) => notify(text, 'info', practice ? undefined : { label: 'Undo', onClick: undo })

  /** One that still has to be done. */
  const canChange = (date: E.ISODate) => canPlan(date) && isLoaded(date) && !isBeforeStart(me, date) && (logOf(date)?.status ?? 'PENDING') === 'PENDING'

  const whyNoSkip = (date: E.ISODate): string | null => {
    const helping = helpingOn(snapshot, me.id, date)
    if (helping.length > 0) return `You’re helping ${nameList(helping.map((r) => nameOf(snapshot, r.target_user_id)))} that day`
    if (!lacksSkipsFor(snapshot, me.id, today, date)) return null
    return E.isBossDay(date) ? `Resting on a Boss Day takes ${E.BOSS_SKIP_COST} skips` : `No skips left for ${E.MONTH_NAMES[E.parseISODate(date).monthIndex]}`
  }

  /** What the day is now: a rest, only push-ups, only a run, or something else. */
  const kindOf = (date: E.ISODate): 'SKIP' | E.DayType | null => {
    const log = logOf(date)
    if (log?.skip_planned) return 'SKIP'
    const mission = missionIn(snapshot, me.id, date)
    if (mission.mode !== 'REGULAR') return null
    const values = valuesOfLog(log)
    const [first, ...more] = E.ALL_EXERCISES.filter((d) => values[d.key] > 0)
    if (!first) return mission.family
    return more.length === 0 && E.exercisesFor(first.family)[0] === first ? first.family : null
  }

  /** Rest that day, or not after all. */
  const toggleSkip = (date: E.ISODate) => {
    const was = !!logOf(date)?.skip_planned
    const why = was ? null : whyNoSkip(date)
    if (why) return notify(`🚫 ${why}`, 'error')
    setSkipPlanned(date, !was)
    said(`${E.formatShortDate(date)}: ${was ? '💪 back to work' : '😴 skip'}`, () => setSkipPlanned(date, was))
  }

  /** Only push-ups, or only a run. A workout already there makes way for it, the part for a friend included. */
  const swapTo = (date: E.ISODate, type: E.DayType) => {
    const log = logOf(date)
    const before = { mission: missionIn(snapshot, me.id, date), values: valuesOfLog(log), skip: !!log?.skip_planned }
    const filled = E.workoutUnits(before.values) > 0
    const mission = E.missionFor(date, type)
    const need = E.finishNeed(mission, (log?.rescue_carry_units ?? 0) + reservedLoadOf(snapshot, me.id, date))
    // A workout carries the day's kind with it, also one that is still waiting to be saved.
    const put = (m: E.Mission, v: E.WorkoutValues) =>
      filled || m.mode !== 'REGULAR' || unsavedWorkouts.has(date) ? saveWorkout(date, m, v) : setDayType(date, m.family)
    if (before.skip) setSkipPlanned(date, false)
    put(mission, filled ? E.autoFill(mission.exercises, [mission.exercises[0].key], need) : before.values)
    said(`${E.formatShortDate(date)}: ${type === 'STRENGTH' ? '💪' : '🏃'} ${E.targetText(type, mission.target)}`, () => {
      put(before.mission, before.values)
      if (before.skip) setSkipPlanned(date, true)
    })
  }

  return { canChange, whyNoSkip, kindOf, toggleSkip, swapTo }
}
