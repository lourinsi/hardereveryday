import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Confetti } from '../components/Confetti'
import { Toasts } from '../components/Toasts'
import { Splash } from '../components/Splash'
import type { DemoBackend } from '../lib/demoBackend'
import * as E from '../lib/harderEveryday'
import { membersOf, myGroups, personalSpace, scopeToGroup, stillIn, walletOf, withDayEdits, type DayPatch } from '../lib/selectors'
import type { Backend, World } from '../lib/types'
import {
  AppContext,
  readStoredGroup,
  readStoredPreview,
  storeGroup,
  storePreview,
  type AppState,
  type GroupSheetView,
  type TabId,
  type ToastMsg,
  type ToastTone,
} from './appContext'
import { ME_PARAM, historyState, parseRoute, routeHash, type Route, type RouteHistoryState } from './route'

// Module-level state: only one provider is mounted at a time.
let toastSeq = 0
let loadSeq = 0
let appliedSeq = 0
/** What the screen needs, for whichever reload comes next: these months, and video streaks up to this day. */
let needs: { months: readonly string[]; today: E.ISODate } = { months: [], today: E.CHALLENGE_START }
let dayEditSeq = 0
/** The last write per group, day and switch (skip, strength / cardio), so quick taps reach the server in order. These never reject. */
const dayWrites = new Map<string, Promise<void>>()

/** A change to a day shown before the server has it. Dropped once load number `settledBy` (or later) arrives. */
interface DayEdit {
  id: number
  /** The switch it came from, on one day in one group. A newer edit takes its place. */
  key: string
  groupId: string
  date: E.ISODate
  patch: DayPatch
  settledBy?: number
}

/** The real time, and the app's: the demo runs on its own clock, which Preview Date moves. */
const readClock = (demo: DemoBackend | null) => ({ real: Date.now(), now: demo ? demo.now() : Date.now() })

/** After the day has changed while the app was open, how long until it asks the server again: the two clocks can differ a little. */
const SECOND_SYNC_MS = 90_000

export function AppProvider({ backend, demo, children }: { backend: Backend; demo: DemoBackend | null; children: ReactNode }) {
  const [loaded, setLoaded] = useState<World | null>(null)
  const [dayEdits, setDayEdits] = useState<DayEdit[]>([])
  const world = useMemo(() => loaded && withDayEdits(loaded, dayEdits), [loaded, dayEdits])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [clock, setClock] = useState(() => readClock(demo))
  const nowMs = clock.now
  const realToday = E.getEffectiveToday(clock.real)
  const [storedPreview, setStoredPreview] = useState<E.ISODate | null>(() => (demo ? null : readStoredPreview()))
  const today = demo ? E.getEffectiveToday(nowMs) : (storedPreview ?? realToday)
  const previewDate = demo ? (today === realToday ? null : today) : storedPreview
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

  // The group on screen. A Calendar link names its own; otherwise it's the last one used on this device.
  const [groupPref, setGroupPref] = useState(() => parseRoute(window.location.hash).group ?? (demo ? null : readStoredGroup()))
  const [groupSheet, openGroupSheet] = useState<GroupSheetView | null>(null)
  const groups = useMemo(() => (world ? myGroups(world) : []), [world])
  const activeGroup = groups.find((g) => g.id === groupPref) ?? groups[0] ?? null
  const activeGroupId = activeGroup?.id ?? null
  const otherGroups = useMemo(() => groups.filter((g) => g.id !== activeGroupId), [groups, activeGroupId])
  /** The game on screen: a group's, or my "Just me" space while I'm in none. */
  const spaceId = activeGroupId ?? (world && personalSpace(world)?.id) ?? null
  const snapshot = useMemo(() => (world && spaceId ? scopeToGroup(world, spaceId) : null), [world, spaceId])
  const savingSkips = useMemo(
    () => new Set(dayEdits.filter((x) => 'skip_planned' in x.patch && x.settledBy === undefined && x.groupId === spaceId).map((x) => x.date)),
    [dayEdits, spaceId],
  )
  useEffect(() => {
    if (activeGroupId && !demo) storeGroup(activeGroupId)
  }, [demo, activeGroupId])
  const groupsRef = useRef(groups)
  useEffect(() => {
    groupsRef.current = groups
  }, [groups])

  // 1-second clock for countdowns (4:00 AM in Manila / launch).
  useEffect(() => {
    const t = setInterval(() => setClock(readClock(demo)), 1000)
    return () => clearInterval(t)
  }, [demo])

  const [popupMonth, setPopupMonth] = useState<number | null>(null)
  // The months the screen needs: around the day and its last two weeks, missed days that can still be sorted out, and
  // around the Calendar's (or its popup's) month (with its neighbours, so paging through it doesn't wait).
  const viewMonth = tab === 'calendar' ? (route.month ?? E.parseISODate(dateView ?? selectedDate).monthIndex) : null
  const needed = useMemo(() => {
    const days = [selectedDate, E.addDays(selectedDate, -13), today, E.addDays(today, -E.GRACE_DAYS - 1), ...(dateView ? [dateView] : [])]
    for (const m of [viewMonth, popupMonth]) {
      if (m !== null) days.push(...[-1, 0, 1].map((n) => E.toISODate(E.CHALLENGE_YEAR, Math.min(11, Math.max(0, m + n)), 1)))
    }
    return [...new Set(days.map((d) => E.yearMonthOf(E.clampToChallenge(d))))].sort()
  }, [selectedDate, today, dateView, viewMonth, popupMonth])
  useEffect(() => {
    needs = { months: needed, today }
  }, [needed, today])

  // Answers arrive in order; one that was overtaken anyway must not replace fresher data.
  const reload = useCallback(() => {
    const seq = ++loadSeq
    return backend.load(needs.months, needs.today).then(
      (next) => {
        if (seq < appliedSeq) return
        appliedSeq = seq
        setLoaded(next)
        setDayEdits((list) => (list.length ? list.filter((x) => x.settledBy === undefined || seq < x.settledBy) : list))
        setLoadError(null)
      },
      (err: unknown) => {
        if (seq === loadSeq) setLoadError(err instanceof Error ? err.message : String(err))
      },
    )
  }, [backend])

  useEffect(() => {
    void reload()
    return backend.subscribe(() => {
      if (demo) setClock(readClock(demo))
      void reload()
    })
  }, [backend, demo, reload])

  const isLoaded = useCallback((date: E.ISODate) => !loaded?.months || loaded.months.includes(E.yearMonthOf(date)), [loaded])
  const missingMonths = loaded?.months ? needed.filter((m) => !loaded.months?.includes(m)).join() : ''
  useEffect(() => {
    if (missingMonths) void reload()
  }, [missingMonths, reload])

  // When "today" changes (4:00 AM or Preview Date), jump the view and sync rules.
  const [syncedToday, setSyncedToday] = useState(today)
  if (syncedToday !== today) {
    setSyncedToday(today)
    setSelectedDate(E.clampToChallenge(today))
  }
  useEffect(() => {
    const sync = async () => {
      try {
        if (E.isInChallenge(today)) await backend.ensureWallets(E.yearMonthOf(today))
        // Server-side closing follows the real clock (never the preview date).
        if (realToday > E.CHALLENGE_START) await backend.closeOverdueDays()
        await reload()
      } catch (err) {
        console.warn('Daily sync failed', err)
      }
    }
    void sync()
    const justChanged = Date.now() - E.closesAt(E.addDays(realToday, -1)) < SECOND_SYNC_MS
    if (demo || !justChanged) return
    const again = setTimeout(() => void sync(), SECOND_SYNC_MS)
    return () => clearTimeout(again)
  }, [backend, demo, today, realToday, reload])

  // A group I just created or joined (or "Just me", after leaving the last one) has no skips for this month yet.
  const meId = loaded?.meId ?? null
  const needsWallet =
    !!snapshot && E.isInChallenge(today) && stillIn(snapshot, snapshot.meId) && !walletOf(snapshot, snapshot.meId, today).hasWallet
  useEffect(() => {
    if (!needsWallet) return
    backend.ensureWallets(E.yearMonthOf(today)).then(reload, (err: unknown) => console.warn('Adding skips failed', err))
  }, [needsWallet, spaceId, today, backend, reload])

  // Back / Forward (and hand-edited hashes) re-read the URL. Only popstate restores the grid's
  // scroll: hashchange can follow it a task later, after the restore has already run.
  useEffect(() => {
    // Back to a Calendar entry also goes back to the group it showed (unless I've left it since).
    const followGroup = () => {
      const { group } = parseRoute(window.location.hash)
      if (group && groupsRef.current.some((g) => g.id === group)) setGroupPref(group)
    }
    const onPop = () => {
      followGroup()
      const r = parseRoute(window.location.hash)
      const y = historyState().heScrollY
      restoreScroll.current = r.tab === 'calendar' && !r.date && y !== undefined ? y : null
      setHash(window.location.hash)
    }
    const onHash = () => {
      followGroup()
      setHash(window.location.hash)
    }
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

  const setPreviewDate = useCallback(
    (d: E.ISODate | null) => {
      if (demo) return demo.setToday(d)
      storePreview(d)
      setStoredPreview(d)
    },
    [demo],
  )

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
        // Anything else I do (finishing, resting) must reach the server after the days I just changed.
        await Promise.all(dayWrites.values())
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

  /** Show a one-tap change to a day of mine at once and save it in the background. `what` names it if saving fails. */
  const editDay = useCallback(
    (date: E.ISODate, patch: DayPatch, what: string, save: (groupId: string) => Promise<void>) => {
      const groupId = spaceId
      if (!groupId) return
      const key = [groupId, date, ...Object.keys(patch)].join('|')
      const id = ++dayEditSeq
      setDayEdits((list) => [...list.filter((x) => x.key !== key), { id, key, groupId, date, patch }])
      const write: Promise<void> = (dayWrites.get(key) ?? Promise.resolve())
        .then(() => save(groupId))
        .then(
          () => {
            const settledBy = loadSeq + 1
            setDayEdits((list) => list.map((x) => (x.id === id ? { ...x, settledBy } : x)))
          },
          (err: unknown) => {
            setDayEdits((list) => list.filter((x) => x.id !== id))
            // A newer tap on the same switch is already on its way: its result is the one that counts.
            if (dayWrites.get(key) !== write) return
            notify(`Couldn't save ${what} for ${E.formatShortDate(date)}: ${err instanceof Error ? err.message : String(err)}`, 'error')
          },
        )
        .then(() => {
          if (dayWrites.get(key) === write) dayWrites.delete(key)
          if (dayWrites.size === 0) void reload()
        })
      dayWrites.set(key, write)
    },
    [notify, reload, spaceId],
  )
  const setSkipPlanned = useCallback(
    (date: E.ISODate, planned: boolean) => editDay(date, { skip_planned: planned }, 'your skip', (g) => backend.setSkipPlanned(g, date, planned)),
    [backend, editDay],
  )
  const setDayType = useCallback(
    (date: E.ISODate, type: E.DayType) =>
      editDay(date, { day_type: type, mode: 'REGULAR' }, type === 'STRENGTH' ? 'strength' : 'cardio', (g) => backend.setDayType(g, date, type)),
    [backend, editDay],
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
  const friendParam = useCallback((id: string) => (id === meId ? ME_PARAM : id), [meId])

  const setCalendarView = useCallback(
    (view: { month?: number; personId?: string }) =>
      go(
        {
          tab: 'calendar',
          date: null,
          month: view.month ?? calendarMonth,
          friend: friendParam(view.personId ?? calendarPersonId),
          group: activeGroupId,
        },
        'replace',
        window.history.state as RouteHistoryState | null,
      ),
    [go, calendarMonth, calendarPersonId, friendParam, activeGroupId],
  )

  const openPersonCalendar = useCallback(
    (personId: string, date: E.ISODate = selectedDate) => {
      go({ tab: 'calendar', date: null, month: E.parseISODate(date).monthIndex, friend: friendParam(personId), group: activeGroupId }, 'push')
      window.scrollTo({ top: 0, behavior: 'instant' })
    },
    [go, selectedDate, friendParam, activeGroupId],
  )

  const openDateView = useCallback(
    (date: E.ISODate) => {
      const grid: Route = { tab: 'calendar', date: null, month: calendarMonth, friend: friendParam(calendarPersonId), group: activeGroupId }
      // Pin the grid's month, friend and scroll on its own entry, so Back lands exactly where you were.
      window.history.replaceState({ ...historyState(), heScrollY: window.scrollY } satisfies RouteHistoryState, '', routeHash(grid))
      go({ ...grid, date, month: null }, 'push', { heDateView: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
    },
    [go, calendarMonth, calendarPersonId, friendParam, activeGroupId],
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
    go({ tab: 'calendar', date: null, friend: cur.friend, month: E.parseISODate(cur.date).monthIndex, group: cur.group }, 'replace')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [go])

  const setTab = useCallback(
    (t: TabId) => {
      const cur = parseRoute(window.location.hash)
      // The Calendar tab stays lit inside a Date View; tapping it again goes back to the grid.
      if (t === 'calendar' && cur.tab === 'calendar' && cur.date) return closeDateView()
      if (t !== cur.tab) go({ tab: t, date: null, friend: null, month: null, group: activeGroupId }, 'push')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [go, closeDateView, activeGroupId],
  )

  const setActiveGroup = useCallback(
    (id: string) => {
      setGroupPref(id)
      const cur = parseRoute(window.location.hash)
      if (cur.tab !== 'calendar') return
      // Keep inspecting the same friend if they're in this group too, else fall back to my own calendar.
      const stays = !!world && membersOf(world, id).some((m) => m.user_id === calendarPersonId)
      go({ ...cur, group: id, friend: stays ? friendParam(calendarPersonId) : ME_PARAM }, 'replace', window.history.state as RouteHistoryState | null)
    },
    [go, world, calendarPersonId, friendParam],
  )

  // The server accepts today's date when it is the real challenge day, or while its
  // preview window is open (demo: always; Supabase: before launch or app_config.preview_mode).
  const serverAccepts = useCallback(
    (date: E.ISODate, allowLater: boolean) =>
      !!snapshot?.previewWindowOpen || date === realToday || (allowLater && date > realToday),
    [snapshot, realToday],
  )
  const isLive = useCallback((date: E.ISODate) => E.isInChallenge(date) && date === today && serverAccepts(date, false), [today, serverAccepts])
  const inGame = !!me && !E.isOut(me.status)
  const canLog = useCallback((date: E.ISODate) => inGame && isLive(date), [inGame, isLive])
  const canPlan = useCallback(
    (date: E.ISODate) => inGame && E.isInChallenge(date) && date >= today && serverAccepts(date, true),
    [inGame, today, serverAccepts],
  )

  const value = useMemo<AppState | null>(
    () =>
      snapshot && world && me
        ? {
            backend,
            demo,
            snapshot,
            world,
            groups,
            activeGroup,
            otherGroups,
            setActiveGroup,
            groupSheet,
            openGroupSheet,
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
            setPopupMonth,
            openPersonCalendar,
            dateView,
            openDateView,
            stepDateView,
            closeDateView,
            canLog,
            isLive,
            isLoaded,
            loadError,
            canPlan,
            notify,
            celebrate,
            run,
            busy,
            setSkipPlanned,
            savingSkips,
            setDayType,
            reload,
          }
        : null,
    [
      backend,
      demo,
      snapshot,
      world,
      groups,
      activeGroup,
      otherGroups,
      setActiveGroup,
      groupSheet,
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
      setPopupMonth,
      openPersonCalendar,
      dateView,
      openDateView,
      stepDateView,
      closeDateView,
      canLog,
      isLive,
      isLoaded,
      loadError,
      canPlan,
      notify,
      celebrate,
      run,
      busy,
      setSkipPlanned,
      savingSkips,
      setDayType,
      reload,
    ],
  )

  if (!value) {
    return (
      <Splash
        message={
          loadError
            ? `Couldn't load your group: ${loadError}`
            : loaded && !me
              ? 'Setting up your profile… (if this sticks, re-run supabase/schema.sql)'
              : 'Warming up…'
        }
        onRetry={loadError || (loaded && !me) ? () => void reload() : undefined}
        onSignOut={() => void backend.signOut()}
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
