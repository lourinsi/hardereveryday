import * as E from '../lib/harderEveryday'
import { TABS, type TabId } from './appContext'

/**
 * Where the app is, kept in the URL hash so static hosting needs no rewrites and the browser /
 * Android Back button walks the app's own history:
 *
 *   #today · #friends · #rules
 *   #calendar?month=1&friend=you&group=<id>           the Calendar grid (month 1–12, whose calendar)
 *   #calendar?date=2027-01-13&friend=leo&group=<id>   the full-page Date View opened from that grid
 */
export interface Route {
  tab: TabId
  /** Calendar only: the day open in the Date View. */
  date: E.ISODate | null
  /** Calendar only: whose calendar, as `you` or a profile id (null = you). */
  friend: string | null
  /** Calendar only: the month on screen, 0–11 (null = follow the selected date). */
  month: number | null
  /** Calendar only: the friend group on screen, so Back returns to the same one (null = keep the current group). */
  group: string | null
}

/** The `friend` value for the signed-in user. */
export const ME_PARAM = 'you'

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  const tab = (TABS as readonly string[]).includes(path) ? (path as TabId) : 'today'
  if (tab !== 'calendar') return { tab, date: null, friend: null, month: null, group: null }
  const q = new URLSearchParams(query)
  const date = q.get('date')
  const month = Number(q.get('month'))
  return {
    tab,
    date: date && E.isValidISODate(date) && E.isInChallenge(date) ? date : null,
    friend: q.get('friend') || null,
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month - 1 : null,
    group: q.get('group') || null,
  }
}

export function routeHash(r: Route): string {
  if (r.tab !== 'calendar') return `#${r.tab}`
  const q = new URLSearchParams()
  if (r.date) q.set('date', r.date)
  else if (r.month !== null) q.set('month', String(r.month + 1))
  if (r.friend) q.set('friend', r.friend)
  if (r.group) q.set('group', r.group)
  const s = q.toString()
  return s ? `#calendar?${s}` : '#calendar'
}

/** History-entry markers: a Date View pushed from the grid, the page's scroll to restore on Back, and open sheets (overlays.ts). */
export interface RouteHistoryState {
  heDateView?: true
  heScrollY?: number
  heOverlay?: number
}

export const historyState = (): RouteHistoryState => (window.history.state as RouteHistoryState | null) ?? {}
