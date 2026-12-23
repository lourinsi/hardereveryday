import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Confetti } from '../components/Confetti'
import { Toasts } from '../components/Toasts'
import { Splash } from '../components/Splash'
import type { DemoBackend } from '../lib/demoBackend'
import * as E from '../lib/harderEveryday'
import type { Backend, Snapshot } from '../lib/types'
import {
  AppContext,
  PREVIEW_STORAGE_KEY,
  TABS,
  readStoredPreview,
  type AppState,
  type TabId,
  type ToastMsg,
  type ToastTone,
} from './appContext'

// Module-level counters: only one provider is mounted at a time.
let toastSeq = 0
let loadSeq = 0

function tabFromHash(): TabId {
  const h = window.location.hash.replace('#', '') as TabId
  return TABS.includes(h) ? h : 'today'
}

export function AppProvider({ backend, demo, children }: { backend: Backend; demo: DemoBackend | null; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [previewDate, setPreviewState] = useState<E.ISODate | null>(readStoredPreview)
  const realToday = E.manilaToday(nowMs)
  const today = previewDate ?? realToday
  const [selectedDate, setSelectedDate] = useState<E.ISODate>(() => E.clampToChallenge(today))
  const [tab, setTabState] = useState<TabId>(tabFromHash)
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

  useEffect(() => {
    const onHash = () => setTabState(tabFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const setTab = useCallback((t: TabId) => {
    setTabState(t)
    if (window.location.hash !== `#${t}`) window.history.pushState(null, '', `#${t}`)
    window.scrollTo({ top: 0, behavior: 'smooth' })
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
            canLog,
            canPlan,
            notify,
            celebrate,
            run,
            busy,
            reload,
          }
        : null,
    [backend, demo, snapshot, me, realToday, today, previewDate, setPreviewDate, selectedDate, nowMs, tab, setTab, canLog, canPlan, notify, celebrate, run, busy, reload],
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
