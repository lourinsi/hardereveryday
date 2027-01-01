import { createContext, useContext } from 'react'
import type { DemoBackend } from '../lib/demoBackend'
import type { DayType, ISODate, Mission, WorkoutValues } from '../lib/harderEveryday'
import type { Practice } from '../lib/practice'
import type { Backend, Group, Profile, Snapshot, World } from '../lib/types'

export type TabId = 'today' | 'calendar' | 'friends' | 'rules'
export const TABS: readonly TabId[] = ['today', 'calendar', 'friends', 'rules']

export type ToastTone = 'success' | 'error' | 'info' | 'gold'
/** A button in a toast: Undo, say. */
export interface ToastAction {
  label: string
  onClick: () => void
}
export interface ToastMsg {
  id: number
  text: string
  tone: ToastTone
  action?: ToastAction
}

/** The group sheet: invite + members + settings of the active group, or creating / joining another one. */
export type GroupSheetView = 'manage' | 'create' | 'join'
export type AuthMode = 'signin' | 'signup'

export interface AppState {
  backend: Backend
  demo: DemoBackend | null
  guest: { openAuth: (mode: AuthMode) => void; temporary: boolean } | null
  /** The group on screen: its members, with the one game each of them plays in all their groups (or just mine, in "Just me"). */
  snapshot: Snapshot
  /** Everything loaded from all my groups, for the few places that look beyond the one on screen. */
  world: World
  /** My friend groups, in the order I joined them. */
  groups: Group[]
  /** The group on screen (null = I'm in none, so I'm playing my "Just me" space). */
  activeGroup: Group | null
  setActiveGroup: (id: string) => void
  groupSheet: GroupSheetView | null
  openGroupSheet: (view: GroupSheetView | null) => void
  /** The guided tour was asked for again (it opens by itself the first time). */
  tourAgain: boolean
  setTourAgain: (on: boolean) => void
  /** What has been tried out during the guided tour. While it isn't null, nothing I do is saved. */
  practice: Practice | null
  setPractice: (practice: Practice | null) => void
  /** Me, with my skips: the same in every group. I'm only out here once I'm out of all of them; my row in `snapshot.profiles` says it for the one on screen. */
  me: Profile
  /** The challenge day that closes next: it changes at 4:00 AM in Manila, not at midnight (isLive). In the demo, the day it was moved to (Preview Date). */
  today: ISODate
  selectedDate: ISODate
  setSelectedDate: (d: ISODate) => void
  tab: TabId
  /** `replace`: in place of the page on screen, so Back doesn't return to it. */
  setTab: (t: TabId, mode?: 'push' | 'replace') => void
  /** Calendar grid: the month on screen (0–11) and whose calendar it is. Mirrored in the URL hash. */
  calendarMonth: number
  calendarPersonId: string
  /** Change the grid's month or friend pill in place (replaces the history entry). */
  setCalendarView: (view: { month?: number; personId?: string }) => void
  /** Open someone's Calendar grid from another tab, on the month of the selected date. */
  openPersonCalendar: (personId: string, date?: ISODate) => void
  /** The month (0–11) a popup is on (the day bar's calendar, Help a friend), so its days get loaded; null once closed. */
  setPopupMonth: (month: number | null) => void
  /** The day open in the Calendar's full-page Date View (`#calendar?date=…`), else null. */
  dateView: ISODate | null
  /** Open a day from the grid: pushes a history entry, so Back returns to the grid. */
  openDateView: (date: ISODate) => void
  /** Prev / next day inside the Date View: replaces the entry, so Back still goes straight to the grid. */
  stepDateView: (date: ISODate) => void
  /** ← Calendar: back to the exact month and friend the day was opened from. */
  closeDateView: () => void
  /** True when the player may finish / skip / post video on `date` right now (date is "today"). */
  canLog: (date: ISODate) => boolean
  /** True when `date` is today and open for logging, whether or not I'm still in the game. */
  isLive: (date: ISODate) => boolean
  /** False while that month's logs are still on their way. */
  isLoaded: (date: ISODate) => boolean
  /** Why the last load failed, if it did. It keeps trying by itself. */
  loadError: string | null
  /** When the last load that worked was asked for. */
  loadedAt: number
  /** Whether friends' changes arrive by themselves right now. Without that it asks once a minute. */
  live: boolean
  /** True when the user may save workout progress or schedule a skip on `date` (today or later). */
  canPlan: (date: ISODate) => boolean
  notify: (text: string, tone?: ToastTone, action?: ToastAction) => void
  celebrate: () => void
  /** Run a backend action with busy state, toasts and a reload. */
  run: <T>(fn: () => Promise<T>, success?: string | ((result: T) => string | undefined)) => Promise<T | undefined>
  busy: boolean
  /** Schedule or cancel a skip. Shows at once and saves in the background; undone with a message if saving fails. */
  setSkipPlanned: (date: ISODate, planned: boolean) => void
  /** Days whose scheduled-skip change is still on its way to the server. */
  savingSkips: ReadonlySet<ISODate>
  /** Make one of my days strength or cardio. Shows at once, on the calendar too, and saves in the background like a skip. */
  setDayType: (date: ISODate, type: DayType) => void
  /** Keep the workout of an unfinished day of mine as it is being filled in: shows at once and saves in the background. */
  saveWorkout: (date: ISODate, mission: Mission, values: WorkoutValues) => void
  /** Days whose workout hasn't reached the server: on its way, or waiting for a connection. */
  unsavedWorkouts: ReadonlyMap<ISODate, 'SAVING' | 'OFFLINE'>
  reload: () => Promise<void>
}

export const AppContext = createContext<AppState | null>(null)

export function useApp(): AppState {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>')
  return ctx
}

// Remembered on this device for real accounts only: Demo Mode saves nothing.
const ACTIVE_GROUP_KEY = 'he.activeGroup.supabase'

export function readStoredGroup(): string | null {
  try {
    return localStorage.getItem(ACTIVE_GROUP_KEY)
  } catch {
    return null
  }
}

export function storeGroup(id: string) {
  try {
    localStorage.setItem(ACTIVE_GROUP_KEY, id)
  } catch {
    /* ignore */
  }
}

const bellKey = (userId: string) => `he.bellSeen.${userId}`

/** Reminders in the bell I have already looked at. News is marked as read on the server instead. */
export function readSeenReminders(userId: string): string[] {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(bellKey(userId)) ?? '[]')
    return Array.isArray(keys) ? keys.map(String) : []
  } catch {
    return []
  }
}

export function storeSeenReminders(userId: string, keys: readonly string[]) {
  try {
    localStorage.setItem(bellKey(userId), JSON.stringify(keys))
  } catch {
    /* ignore */
  }
}

const welcomeKey = (userId: string) => `he.welcomed.${userId}`

/** The word about emails shows once for each account on each device. */
export function readWelcomed(userId: string): boolean {
  try {
    return localStorage.getItem(welcomeKey(userId)) !== null
  } catch {
    // Without storage it would come back on every visit.
    return true
  }
}

export function storeWelcomed(userId: string) {
  try {
    localStorage.setItem(welcomeKey(userId), '1')
  } catch {
    /* ignore */
  }
}

const tourKey = (userId: string) => `he.toured.${userId}`
/** The demo keeps nothing on the device: there it lasts as long as the tab. */
const tourStorage = (demo: boolean) => (demo ? sessionStorage : localStorage)

/** Whoever isn't signed in (ME in guestBackend.ts). */
const GUEST = 'guest'

/**
 * The guided tour opens by itself the first time the app is opened on a device, signed in or not. Whoever has seen it doesn't get it again for
 * signing up, or for signing out.
 */
export function readToured(userId: string, demo: boolean): boolean {
  try {
    if (tourStorage(demo).getItem(tourKey(userId)) !== null) return true
    return userId === GUEST ? Object.keys(localStorage).some((key) => key.startsWith(tourKey(''))) : localStorage.getItem(tourKey(GUEST)) !== null
  } catch {
    // Without storage it would come back on every visit.
    return true
  }
}

export function storeToured(userId: string, demo: boolean) {
  try {
    tourStorage(demo).setItem(tourKey(userId), '1')
  } catch {
    /* ignore */
  }
}

const guestImportKey = (userId: string) => `he.guestImportDismissed.${userId}`

/** The fingerprint of guest progress this account chose to keep separate. */
export function readGuestImportDismissed(userId: string): string | null {
  try {
    return localStorage.getItem(guestImportKey(userId))
  } catch {
    return null
  }
}

export function storeGuestImportDismissed(userId: string, fingerprint: string) {
  try {
    localStorage.setItem(guestImportKey(userId), fingerprint)
  } catch {
    /* ignore */
  }
}

export function clearGuestImportDismissed(userId: string) {
  try {
    localStorage.removeItem(guestImportKey(userId))
  } catch {
    /* ignore */
  }
}
