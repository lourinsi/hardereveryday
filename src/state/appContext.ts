import { createContext, useContext } from 'react'
import type { DemoBackend } from '../lib/demoBackend'
import type { ISODate } from '../lib/harderEveryday'
import type { Backend, Profile, Snapshot } from '../lib/types'

export type TabId = 'today' | 'calendar' | 'friends' | 'rules'
export const TABS: readonly TabId[] = ['today', 'calendar', 'friends', 'rules']

export type ToastTone = 'success' | 'error' | 'info' | 'gold'
export interface ToastMsg {
  id: number
  text: string
  tone: ToastTone
}

export interface AppState {
  backend: Backend
  demo: DemoBackend | null
  snapshot: Snapshot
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
  /** True when the signed-in user may finish / skip / post video on `date` right now (date is "today"). */
  canLog: (date: ISODate) => boolean
  /** True when the user may save workout progress or schedule a skip on `date` (today or later). */
  canPlan: (date: ISODate) => boolean
  notify: (text: string, tone?: ToastTone) => void
  celebrate: () => void
  /** Run a backend action with busy state, toasts and a reload. */
  run: <T>(fn: () => Promise<T>, success?: string | ((result: T) => string | undefined)) => Promise<T | undefined>
  busy: boolean
  reload: () => Promise<void>
}

export const AppContext = createContext<AppState | null>(null)

export function useApp(): AppState {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>')
  return ctx
}

export const PREVIEW_STORAGE_KEY = 'he.previewDate'

export function readStoredPreview(): ISODate | null {
  try {
    const v = localStorage.getItem(PREVIEW_STORAGE_KEY)
    return v && /^2027-\d{2}-\d{2}$/.test(v) ? v : null
  } catch {
    return null
  }
}
