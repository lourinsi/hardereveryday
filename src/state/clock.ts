import { createContext, useContext, useSyncExternalStore } from 'react'

/** The time, moving every second. It is kept apart from the rest of the app's state, so a tick only reaches what shows it. */
export interface Clock {
  /** The time at the last tick. */
  get: () => number
  tick: () => void
  subscribe: (onTick: () => void) => () => void
}

export function createClock(read: () => number): Clock {
  let now = read()
  const listeners = new Set<() => void>()
  return {
    get: () => now,
    tick: () => {
      now = read()
      for (const onTick of [...listeners]) onTick()
    },
    subscribe: (onTick) => {
      listeners.add(onTick)
      return () => void listeners.delete(onTick)
    },
  }
}

/** What `select` makes of the time (a number, text or yes / no). It renders again only when that changes. */
export const useClock = <T extends string | number | boolean | null | undefined>(clock: Clock, select: (nowMs: number) => T): T =>
  useSyncExternalStore(clock.subscribe, () => select(clock.get()))

export const ClockContext = createContext<Clock | null>(null)

const asIs = (nowMs: number) => nowMs

/** The time in milliseconds, every second. The demo has its own clock. */
export function useNow(): number
/** Something that follows from the time, such as whether it is evening. */
export function useNow<T extends string | number | boolean | null | undefined>(select: (nowMs: number) => T): T
export function useNow(select: (nowMs: number) => string | number | boolean | null | undefined = asIs) {
  const clock = useContext(ClockContext)
  if (!clock) throw new Error('useNow must be used inside <AppProvider>')
  return useClock(clock, select)
}
