import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Confetti } from '../components/Confetti'
import { Toasts } from '../components/Toasts'
import { Splash } from '../components/Splash'
import type { DemoBackend } from '../lib/demoBackend'
import * as E from '../lib/harderEveryday'
import type { Backend, Snapshot } from '../lib/types'
import {
  AppContext,
  PREVIEW_STORAGE_KEY,
  readStoredPreview,
  type AppState,
  type TabId,
  type ToastMsg,
  type ToastTone,
} from './appContext'
import { ME_PARAM, historyState, parseRoute, routeHash, type Route, type RouteHistoryState } from './route'

// Module-level counters: only one provider is mounted at a time.
let toastSeq = 0
let loadSeq = 0

export function AppProvider({ backend, demo, children }: { backend: Backend; demo: DemoBackend | null; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [previewDate, setPreviewState] = useState<E.ISODate | null>(readStoredPreview)
  const realToday = E.manilaToday(nowMs)
  const today = previewDate ?? realToday
  const [selectedDate, setSelectedDate] = useState<E.ISODate>(() => E.clampToChallenge(today))
  const [hash, setHash] = useState(() => window.location.hash)
  const route = useMemo(() => parseRoute(hash), [hash])
  const tab = route.tab
  const dateView = route.date
  /** Grid scroll to put back once Back has returned from a Date View and the grid has rendered. */
  const restoreScroll = useRef<number | null>(null)
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const [confettiKey, setConfettiKey] = useState(0)
  const [busy, setBusy] = useState(false)

  // 1-second clock for countdowns (Manila midnight / launch).
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  // Only the newest load may apply, so a slow older response never overwrites fresher data.
  const reload = useCallback(() => {
    const seq = ++loadSeq
    return backend.load().then(
      (snap) => {
        if (seq !== loadSeq) return
        setSnapshot(snap)
        setLoadError(null)
      },
      (err: unknown) => {
        if (seq === loadSeq) setLoadError(err instanceof Error ? err.message : String(err))
      },
    )
  }, [backend])

  useEffect(() => {
    void reload()
    return backend.subscribe(() => void reload())
  }, [backend, reload])

  // When "today" changes (midnight or Preview Date), jump the view and sync rules.
  const [syncedToday, setSyncedToday] = useState(today)
  if (syncedToday !== today) {
    setSyncedToday(today)
    setSelectedDate(E.clampToChallenge(today))
  }
  useEffect(() => {
    if (demo) {
      demo.setToday(today)
      return
    }
    void (async () => {
      try {
        if (E.isInChallenge(today)) await backend.ensureWallets(E.yearMonthOf(today))
        // Server-side closing follows the real Manila date (never the preview date).
        if (realToday > E.CHALLENGE_START) await backend.closeOverdueDays()
        await reload()
      } catch (err) {
        console.warn('Daily sync failed', err)
      }
    })()
  }, [backend, demo, today, realToday, reload])

  // Back / Forward (and hand-edited hashes) re-read the URL. Only popstate restores the grid's
  // scroll: hashchange can follow it a task later, after the restore has already run.
  useEffect(() => {
    const onPop = () => {
      const r = parseRoute(window.location.hash)
      const y = historyState().heScrollY
      restoreScroll.current = r.tab === 'calendar' && !r.date && y !== undefined ? y : null
      setHash(window.location.hash)
    }
    const onHash = () => setHash(window.location.hash)
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])
  useLayoutEffect(() => {
    if (restoreScroll.current === null) return
    window.scrollTo({ top: restoreScroll.current, behavior: 'instant' })
    restoreScroll.current = null
  }, [hash])

  const go = useCallback((next: Route, mode: 'push' | 'replace', state: RouteHistoryState | null = null) => {
    if (mode === 'push') window.history.pushState(state, '', routeHash(next))
    else window.history.replaceState(state, '', routeHash(next))
    setHash(window.location.hash)
  }, [])

  const setPreviewDate = useCallback((d: E.ISODate | null) => {
    try {
      if (d) localStorage.setItem(PREVIEW_STORAGE_KEY, d)
      else localStorage.removeItem(PREVIEW_STORAGE_KEY)
    } catch {
      /* ignore */
    }
    setPreviewState(d)
  }, [])

  const notify = useCallback((text: string, tone: ToastTone = 'info') => {
    const id = ++toastSeq
    setToasts((list) => [...list.slice(-2), { id, text, tone }])
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === 'error' ? 5000 : 3200)
  }, [])

  const celebrate = useCallback(() => setConfettiKey((k) => k + 1), [])

  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string | ((result: T) => string | undefined)) => {
      setBusy(true)
      try {
        const result = await fn()
        const msg = typeof success === 'function' ? success(result) : success
        if (msg) notify(msg, 'success')
        await reload()
        return result
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error')
        return undefined
      } finally {
        setBusy(false)
      }
    },
    [notify, reload],
  )

  const me = snapshot?.profiles.find((p) => p.id === snapshot.meId) ?? null

  // Calendar grid state lives in the URL, so Back from a Date View (or a reload) restores it.
  const calendarMonth = route.month ?? E.parseISODate(dateView ?? selectedDate).monthIndex
  const calendarPersonId = useMemo(() => {
    if (!snapshot || !me) return ''
    const f = route.friend?.trim().toLowerCase()
    if (!f || f === ME_PARAM) return me.id
    const p =
      snapshot.profiles.find((x) => x.id.toLowerCase() === f) ?? snapshot.profiles.find((x) => x.display_name.trim().toLowerCase() === f)
    return p?.id ?? me.id
  }, [snapshot, me, route.friend])
  const meId = me?.id
  const friendParam = useCallback((id: string) => (id === meId ? ME_PARAM : id), [meId])

  const setCalendarView = useCallback(
    (view: { month?: number; personId?: string }) =>
      go(
        { tab: 'calendar', date: null, month: view.month ?? calendarMonth, friend: friendParam(view.personId ?? calendarPersonId) },
        'replace',
        window.history.state as RouteHistoryState | null,
      ),
    [go, calendarMonth, calendarPersonId, friendParam],
  )

  const openDateView = useCallback(
    (date: E.ISODate) => {
      const grid: Route = { tab: 'calendar', date: null, month: calendarMonth, friend: friendParam(calendarPersonId) }
      // Pin the grid's month, friend and scroll on its own entry, so Back lands exactly where you were.
      window.history.replaceState({ ...historyState(), heScrollY: window.scrollY } satisfies RouteHistoryState, '', routeHash(grid))
      go({ ...grid, date, month: null }, 'push', { heDateView: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
    },
    [go, calendarMonth, calendarPersonId, friendParam],
  )

  const stepDateView = useCallback(
    (date: E.ISODate) => {
      const cur = parseRoute(window.location.hash)
      if (cur.date) go({ ...cur, date }, 'replace', window.history.state as RouteHistoryState | null)
    },
    [go],
  )

  const closeDateView = useCallback(() => {
    const cur = parseRoute(window.location.hash)
    if (!cur.date) return
    if (historyState().heDateView) {
      window.history.back()
      return
    }
    // Opened straight from a link or bookmark: there is no grid entry behind it, so this one becomes the grid.
    go({ tab: 'calendar', date: null, friend: cur.friend, month: E.parseISODate(cur.date).monthIndex }, 'replace')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [go])

  const setTab = useCallback(
    (t: TabId) => {
      const cur = parseRoute(window.location.hash)
      // The Calendar tab stays lit inside a Date View; tapping it again goes back to the grid.
      if (t === 'calendar' && cur.tab === 'calendar' && cur.date) return closeDateView()
      if (t !== cur.tab) go({ tab: t, date: null, friend: null, month: null }, 'push')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [go, closeDateView],
  )

  // The server accepts the effective date when it is the real Manila date, or while its
  // preview window is open (demo: always; Supabase: before launch or app_config.preview_mode).
  const serverAccepts = useCallback(
    (date: E.ISODate, allowLater: boolean) =>
      !!snapshot?.previewWindowOpen || date === realToday || (allowLater && date > realToday),
    [snapshot, realToday],
  )
  const canLog = useCallback(
    (date: E.ISODate) =>
      !!snapshot && me?.status === 'ACTIVE' && E.isInChallenge(date) && date === today && serverAccepts(date, false),
    [snapshot, me, today, serverAccepts],
  )
  const canPlan = useCallback(
    (date: E.ISODate) =>
      !!snapshot && me?.status === 'ACTIVE' && E.isInChallenge(date) && date >= today && serverAccepts(date, true),
    [snapshot, me, today, serverAccepts],
  )

  const value = useMemo<AppState | null>(
    () =>
      snapshot && me
        ? {
            backend,
            demo,
            snapshot,
            me,
            realToday,
            today,
            previewDate,
            setPreviewDate,
            selectedDate,
            setSelectedDate,
            nowMs,
            tab,
            setTab,
            calendarMonth,
            calendarPersonId,
            setCalendarView,
            dateView,
            openDateView,
            stepDateView,
            closeDateView,
            canLog,
            canPlan,
            notify,
            celebrate,
            run,
            busy,
            reload,
          }
        : null,
    [
      backend,
      demo,
      snapshot,
      me,
      realToday,
      today,
      previewDate,
      setPreviewDate,
      selectedDate,
      nowMs,
      tab,
      setTab,
      calendarMonth,
      calendarPersonId,
      setCalendarView,
      dateView,
      openDateView,
      stepDateView,
      closeDateView,
      canLog,
      canPlan,
      notify,
      celebrate,
      run,
      busy,
      reload,
    ],
  )

  if (!value) {
    return (
      <Splash
        message={
          loadError
            ? `Couldn't load your group: ${loadError}`
            : snapshot && !me
              ? 'Setting up your profile… (if this sticks, re-run supabase/schema.sql)'
              : 'Warming up…'
        }
        onRetry={loadError || (snapshot && !me) ? () => void reload() : undefined}
        onSignOut={backend.mode === 'supabase' ? () => void backend.signOut() : undefined}
      />
    )
  }

  return (
    <AppContext.Provider value={value}>
      {children}
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((l) => l.filter((t) => t.id !== id))} />
      <Confetti burstKey={confettiKey} />
    </AppContext.Provider>
  )
}
