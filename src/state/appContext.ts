import { createContext, useContext } from 'react'
import type { DemoBackend } from '../lib/demoBackend'
import type { ISODate } from '../lib/harderEveryday'
import type { Backend, Group, Profile, Snapshot, World } from '../lib/types'

export type TabId = 'today' | 'calendar' | 'friends' | 'rules'
export const TABS: readonly TabId[] = ['today', 'calendar', 'friends', 'rules']

export type ToastTone = 'success' | 'error' | 'info' | 'gold'
export interface ToastMsg {
  id: number
  text: string
  tone: ToastTone
}

/** The group sheet: invite + members + settings of the active group, or creating / joining another one. */
export type GroupSheetView = 'manage' | 'create' | 'join'

export interface AppState {
  backend: Backend
  demo: DemoBackend | null
  /** The game on screen: one group's members, logs, skips and rescues (or just mine, in "Just me"). */
  snapshot: Snapshot
  /** Everything loaded from all my groups, for the few places that look beyond the one on screen. */
  world: World
  /** My friend groups, in the order I joined them. */
  groups: Group[]
  /** The group on screen (null = I'm in none, so I'm playing my "Just me" space). */
  activeGroup: Group | null
  /** My other friend groups. */
  otherGroups: Group[]
  setActiveGroup: (id: string) => void
  groupSheet: GroupSheetView | null
  openGroupSheet: (view: GroupSheetView | null) => void
  /** Me, with my status and skips in the group on screen. */
  me: Profile
  /** Real calendar date in Asia/Manila. */
  realToday: ISODate
  /** Preview Date if set, else realToday. Drives every rule in the UI. */
  today: ISODate
  previewDate: ISODate | null
  setPreviewDate: (d: ISODate | null) => void
  selectedDate: ISODate
  setSelectedDate: (d: ISODate) => void
  nowMs: number
  tab: TabId
  setTab: (t: TabId) => void
  /** Calendar grid: the month on screen (0–11) and whose calendar it is. Mirrored in the URL hash. */
  calendarMonth: number
  calendarPersonId: string
  /** Change the grid's month or friend pill in place (replaces the history entry). */
  setCalendarView: (view: { month?: number; personId?: string }) => void
  /** The day open in the Calendar's full-page Date View (`#calendar?date=…`), else null. */
  dateView: ISODate | null
  /** Open a day from the grid: pushes a history entry, so Back returns to the grid. */
  openDateView: (date: ISODate) => void
  /** Prev / next day inside the Date View: replaces the entry, so Back still goes straight to the grid. */
  stepDateView: (date: ISODate) => void
  /** ← Calendar: back to the exact month and friend the day was opened from. */
  closeDateView: () => void
  /** True when the signed-in user may finish / skip / post video on `date` right now (date is "today"). */
  canLog: (date: ISODate) => boolean
  /** True when `date` is today and open for logging, whether or not I'm still in this group's game. */
  isLive: (date: ISODate) => boolean
  /** False while that month's logs are still on their way. */
  isLoaded: (date: ISODate) => boolean
  /** Why the last load failed, if it did. */
  loadError: string | null
  /** True when the user may save workout progress or schedule a skip on `date` (today or later). */
  canPlan: (date: ISODate) => boolean
  notify: (text: string, tone?: ToastTone) => void
  celebrate: () => void
  /** Run a backend action with busy state, toasts and a reload. */
  run: <T>(fn: () => Promise<T>, success?: string | ((result: T) => string | undefined)) => Promise<T | undefined>
  busy: boolean
  /** Schedule or cancel a skip. Shows at once and saves in the background; undone with a message if saving fails. */
  setSkipPlanned: (date: ISODate, planned: boolean) => void
  /** Days in this group whose scheduled-skip change is still on its way to the server. */
  savingSkips: ReadonlySet<ISODate>
  reload: () => Promise<void>
}

export const AppContext = createContext<AppState | null>(null)

export function useApp(): AppState {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>')
  return ctx
}

/** Demo Mode keeps its own Preview date, so one picked there never follows you into your real account. */
export const previewStorageKey = (mode: Backend['mode']) => (mode === 'demo' ? 'he.previewDate.demo' : 'he.previewDate')

/** Kept apart per mode: demo group ids mean nothing on Supabase and vice versa. */
const activeGroupKey = (mode: Backend['mode']) => `he.activeGroup.${mode}`

export function readStoredGroup(mode: Backend['mode']): string | null {
  try {
    return localStorage.getItem(activeGroupKey(mode))
  } catch {
    return null
  }
}

export function storeGroup(mode: Backend['mode'], id: string) {
  try {
    localStorage.setItem(activeGroupKey(mode), id)
  } catch {
    /* ignore */
  }
}

export function readStoredPreview(mode: Backend['mode']): ISODate | null {
  try {
    const v = localStorage.getItem(previewStorageKey(mode))
    return v && /^2027-\d{2}-\d{2}$/.test(v) ? v : null
  } catch {
    return null
  }
}
