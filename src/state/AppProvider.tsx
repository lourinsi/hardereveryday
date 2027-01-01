import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Confetti } from '../components/Confetti'
import { Toasts } from '../components/Toasts'
import { Splash } from '../components/Splash'
import type { DemoBackend } from '../lib/demoBackend'
import * as E from '../lib/harderEveryday'
import { capital } from '../lib/notifications'
import { practiceBackend, withPractice, type Practice } from '../lib/practice'
import { membersOf, myGroups, personalSpace, scopeToGroup, withDayEdits, workoutPatch, type DayPatch } from '../lib/selectors'
import { OfflineError, type Backend, type DailyLog, type World } from '../lib/types'
import {
  AppContext,
  readStoredGroup,
  storeGroup,
  type AppState,
  type AuthMode,
  type GroupSheetView,
  type TabId,
  type ToastMsg,
  type ToastTone,
} from './appContext'
import { ClockContext, createClock, useClock } from './clock'
import { navigate } from './overlays'
import { ME_PARAM, historyState, parseRoute, routeHash, type Route, type RouteHistoryState } from './route'

let toastSeq = 0
let dayEditSeq = 0

/** A change to a day shown before the server has it. Dropped once load number `settledBy` (or later) arrives. */
interface DayEdit {
  id: number
  /** The kind of change, on one day in one group. A newer edit takes its place. */
  key: string
  groupId: string
  date: E.ISODate
  patch: DayPatch
  /** Names it if saving fails. */
  what: string
  save: () => Promise<unknown>
  /** Without a connection it stays on screen and is sent again, instead of being undone. */
  keep: boolean
  offline?: boolean
  settledBy?: number
}

/** How long a workout waits for the next tap, so a run of them is saved once. */
const TYPING_MS = 500
/** That pause, cut short when the app goes to the background. */
const pauseInTyping = () =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', done)
      resolve()
    }
    const timer = setTimeout(done, TYPING_MS)
    document.addEventListener('visibilitychange', done)
  })

/** The time. The demo runs on its own clock, which Preview Date moves. */
const readClock = (demo: DemoBackend | null) => (demo ? demo.now() : Date.now())

/** After the day has changed while the app was open, how long until it asks the server again: the two clocks can differ a little. */
const SECOND_SYNC_MS = 90_000
/** Back in the app, what is on screen is asked for again when it is older than this. */
const STALE_MS = 20_000
/** How often it asks again after a load that failed, and while there is no live connection. */
const RETRY_MS = 15_000
const POLL_MS = 60_000

interface ProviderProps {
  backend: Backend
  demo: DemoBackend | null
  openAuth?: (mode: AuthMode) => void
  children: ReactNode
}

export function AppProvider({ backend, demo, openAuth, children }: ProviderProps) {
  // A sign-in or sign-out can replace this provider while the previous one's writes are still in flight.
  const requests = useRef({ active: true, loadSeq: 0, appliedSeq: 0, lastAsked: 0, running: 0, reloadOwed: false })
  /** The latest write per day and kind (skip, type, workout), queued in order per day. */
  const [dayWrites] = useState(() => new Map<string, Promise<void>>())
  const [dayQueues] = useState(() => new Map<string, Promise<void>>())
  useEffect(() => {
    const state = requests.current
    state.active = true
    return () => {
      state.active = false
    }
  }, [])
  const remote = backend.mode === 'supabase'
  const [loaded, setLoaded] = useState<World | null>(null)
  const [dayEdits, setDayEdits] = useState<DayEdit[]>([])
  const edited = useMemo(() => loaded && withDayEdits(loaded, dayEdits), [loaded, dayEdits])
  const [practice, setPractice] = useState<Practice | null>(null)
  const practising = practice !== null
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadedAt, setLoadedAt] = useState(0)
  const [live, setLive] = useState(true)
  const [clock] = useState(() => createClock(() => readClock(demo)))
  const today = useClock(clock, E.getEffectiveToday)
  /** The newest day that is open: from midnight to 4:00 AM, the one after `today`. */
  const newest = useClock(clock, E.manilaDate)
  const [selectedDate, setSelectedDate] = useState<E.ISODate>(() => E.clampToChallenge(today))
  const [hash, setHash] = useState(() => window.location.hash)
  const shownHash = useRef(hash)
  const route = useMemo(() => parseRoute(hash), [hash])
  const tab = route.tab
  const dateView = route.date
  /** Scroll to put back once Back has returned to a page and it has rendered. */
  const restoreScroll = useRef<number | null>(null)
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const [confettiKey, setConfettiKey] = useState(0)
  const [busy, setBusy] = useState(false)

  // The group on screen. A Calendar link names its own; otherwise it's the last one used on this device.
  const [groupPref, setGroupPref] = useState(() => parseRoute(window.location.hash).group ?? (remote ? readStoredGroup() : null))
  const [groupSheet, openGroupSheet] = useState<GroupSheetView | null>(null)
  const [tourAgain, setTourAgain] = useState(false)
  const groups = useMemo(() => (edited ? myGroups(edited) : []), [edited])
  const activeGroup = groups.find((g) => g.id === groupPref) ?? groups[0] ?? null
  const activeGroupId = activeGroup?.id ?? null
  const otherGroups = useMemo(() => groups.filter((g) => g.id !== activeGroupId), [groups, activeGroupId])
  /** The game on screen: a group's, or my "Just me" space while I'm in none. */
  const spaceId = activeGroupId ?? (edited && personalSpace(edited)?.id) ?? null
  const world = useMemo(() => (edited && practice && spaceId ? withPractice(edited, spaceId, practice) : edited), [edited, practice, spaceId])
  const snapshot = useMemo(() => (world && spaceId ? scopeToGroup(world, spaceId) : null), [world, spaceId])
  const practise = useCallback(
    (date: E.ISODate, patch: Partial<DailyLog>) => setPractice((p) => p && { ...p, [date]: { ...p[date], ...patch } }),
    [],
  )
  /** The backend the pages get: during the tour, one that saves nothing. */
  const pageBackend = useMemo(
    () => (practising ? practiceBackend(backend, () => snapshot, practise) : backend),
    [practising, backend, snapshot, practise],
  )
  const savingSkips = useMemo(
    () => new Set(dayEdits.filter((x) => 'skip_planned' in x.patch && x.settledBy === undefined && x.groupId === spaceId).map((x) => x.date)),
    [dayEdits, spaceId],
  )
  const unsavedWorkouts = useMemo(
    () =>
      new Map(
        dayEdits
          .filter((x) => 'pushups' in x.patch && x.settledBy === undefined && x.groupId === spaceId)
          .map((x) => [x.date, x.offline ? 'OFFLINE' : 'SAVING'] as const),
      ),
    [dayEdits, spaceId],
  )
  useEffect(() => {
    if (activeGroupId && remote) storeGroup(activeGroupId)
  }, [remote, activeGroupId])
  const groupsRef = useRef(groups)
  useEffect(() => {
    groupsRef.current = groups
  }, [groups])

  // 1-second clock for countdowns (4:00 AM in Manila / launch).
  useEffect(() => {
    const t = setInterval(clock.tick, 1000)
    return () => clearInterval(t)
  }, [clock])

  const [popupMonth, setPopupMonth] = useState<number | null>(null)
  // The months the screen needs: around the day and its last two weeks, missed days that can still be sorted out, and
  // around the Calendar's (or its popup's) month (with its neighbours, so paging through it doesn't wait).
  const viewMonth = tab === 'calendar' ? (route.month ?? E.parseISODate(dateView ?? selectedDate).monthIndex) : null
  const needed = useMemo(() => {
    const days = [selectedDate, E.addDays(selectedDate, -13), today, E.addDays(today, 1), E.addDays(today, -E.GRACE_DAYS - 1), ...(dateView ? [dateView] : [])]
    for (const m of [viewMonth, popupMonth]) {
      if (m !== null) days.push(...[-1, 0, 1].map((n) => E.toISODate(E.CHALLENGE_YEAR, Math.min(11, Math.max(0, m + n)), 1)))
    }
    return [...new Set(days.map((d) => E.yearMonthOf(E.clampToChallenge(d))))].sort()
  }, [selectedDate, today, dateView, viewMonth, popupMonth])
  const needs = useRef({ months: needed, today })
  useEffect(() => {
    needs.current = { months: needed, today }
  }, [needed, today])

  // Answers arrive in order; one that was overtaken anyway must not replace fresher data.
  const reload = useCallback(() => {
    const state = requests.current
    if (!state.active) return Promise.resolve()
    const seq = ++state.loadSeq
    const askedAt = Date.now()
    state.lastAsked = askedAt
    return backend.load(needs.current.months, needs.current.today).then(
      (next) => {
        if (seq < state.appliedSeq) return
        state.appliedSeq = seq
        setLoaded(next)
        setLoadedAt(askedAt)
        setDayEdits((list) => (list.length ? list.filter((x) => x.settledBy === undefined || seq < x.settledBy) : list))
        setLoadError(null)
      },
      (err: unknown) => {
        if (seq !== state.loadSeq) return
        state.lastAsked = 0
        setLoadError(err instanceof Error ? err.message : String(err))
      },
    )
  }, [backend])

  /** The last time it asked the server to close the days that are over: on which day, and whether that worked. */
  const closing = useRef<{ day: E.ISODate; done: Promise<boolean> } | null>(null)
  const [unclosed, setUnclosed] = useState(false)
  /** Closes the days that are over: once on each day, as this month's skips come with it. Again if that went wrong. */
  const close = useCallback((): Promise<boolean> => {
    const day = E.getEffectiveToday(readClock(demo))
    if (day < E.CHALLENGE_START) return Promise.resolve(true)
    if (closing.current?.day !== day) {
      const done: Promise<boolean> = Promise.resolve()
        .then(() => backend.closeOverdueDays())
        .then(
          () => true,
          (err: unknown) => {
            console.warn('Closing days failed', err)
            return false
          },
        )
        .then((ok) => {
          // Not if the next day has begun since.
          if (closing.current?.done === done) {
            if (!ok) closing.current = null
            setUnclosed(!ok)
          }
          return ok
        })
      closing.current = { day, done }
    }
    return closing.current.done
  }, [backend, demo])
  const sync = useCallback(() => close().then(reload), [close, reload])

  // Friends' changes arrive by themselves while the app is open and connected.
  useEffect(
    () =>
      backend.subscribe(() => {
        clock.tick()
        // An action under way loads everything when it is done.
        if (requests.current.running > 0) requests.current.reloadOwed = true
        else void sync()
      }, setLive),
    [backend, clock, sync],
  )

  const isLoaded = useCallback((date: E.ISODate) => !loaded?.months || loaded.months.includes(E.yearMonthOf(date)), [loaded])
  const missingMonths = loaded?.months ? needed.filter((m) => !loaded.months?.includes(m)).join() : ''
  useEffect(() => {
    if (missingMonths) void reload()
  }, [missingMonths, reload])

  // When "today" changes (4:00 AM or Preview Date), jump the view.
  const [shownToday, setShownToday] = useState(today)
  if (shownToday !== today) {
    setShownToday(today)
    setSelectedDate(E.clampToChallenge(today))
  }
  // On opening the app, and when a new day begins.
  useEffect(() => {
    void sync()
    if (!remote || Date.now() - E.closesAt(E.addDays(today, -1)) > SECOND_SYNC_MS) return
    const again = setTimeout(() => {
      closing.current = null
      void sync()
    }, SECOND_SYNC_MS)
    return () => clearTimeout(again)
  }, [remote, today, sync])
  // Nothing arrives while the phone sleeps or is offline, so it asks on the way back.
  useEffect(() => {
    if (demo) return
    const wake = () => {
      if (document.hidden) return
      clock.tick()
      // On another day than before it syncs by itself, see above.
      if (E.getEffectiveToday() !== today || !(unclosed || Date.now() - loadedAt > STALE_MS)) return
      // Several of these events come at once: only the first one asks.
      if (Date.now() - requests.current.lastAsked < STALE_MS) return
      requests.current.lastAsked = Date.now()
      void sync()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('pageshow', wake)
    window.addEventListener('online', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('pageshow', wake)
      window.removeEventListener('online', wake)
    }
  }, [demo, clock, today, loadedAt, unclosed, sync])
  const outdated = !!loadError || !live
  const retryMs = !remote ? null : loadError || unclosed ? RETRY_MS : live ? null : POLL_MS
  useEffect(() => {
    if (!retryMs) return
    const t = setInterval(async () => {
      if (document.hidden || !navigator.onLine) return
      // Where only the closing went wrong, there is nothing new to load until it works.
      if ((await close()) || outdated) await reload()
    }, retryMs)
    return () => clearInterval(t)
  }, [retryMs, outdated, close, reload])

  const meId = loaded?.meId ?? null

  // Back / Forward (and hand-edited hashes) re-read the URL. Only popstate restores the page's
  // scroll: hashchange can follow it a task later, after the restore has already run.
  const showHash = useCallback(() => {
    shownHash.current = window.location.hash
    setHash(shownHash.current)
  }, [])
  useEffect(() => {
    shownHash.current = window.location.hash
    // Back to a Calendar entry also goes back to the group it showed (unless I've left it since).
    const followGroup = () => {
      const { group } = parseRoute(window.location.hash)
      if (group && groupsRef.current.some((g) => g.id === group)) setGroupPref(group)
    }
    const onPop = () => {
      if (window.location.hash === shownHash.current) return // only a sheet closed (overlays.ts)
      followGroup()
      restoreScroll.current = historyState().heScrollY ?? 0
      showHash()
    }
    const onHash = () => {
      followGroup()
      showHash()
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('hashchange', onHash)
    }
  }, [showHash])
  // A tapped phone notification is about today, whichever day was on screen (public/sw.js). An event day is in its address.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const { serviceWorker } = navigator
    const onOpened = (e: MessageEvent<{ opened?: string } | null>) => {
      if (e.data?.opened) setSelectedDate(E.clampToChallenge(today))
    }
    serviceWorker.addEventListener('message', onOpened)
    return () => serviceWorker.removeEventListener('message', onOpened)
  }, [today])
  useLayoutEffect(() => {
    if (restoreScroll.current === null) return
    window.scrollTo({ top: restoreScroll.current, behavior: 'instant' })
    restoreScroll.current = null
  }, [hash])

  const go = useCallback(
    (next: Route, mode: 'push' | 'replace', state: RouteHistoryState | null = null) => {
      navigate(routeHash(next), mode, state)
      showHash()
    },
    [showHash],
  )

  const notify = useCallback((text: string, tone: ToastTone = 'info') => {
    const id = ++toastSeq
    setToasts((list) => [...list.slice(-2), { id, text, tone }])
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === 'error' ? 5000 : 3200)
  }, [])

  // A storage failure can happen on the last tap, with the guest status scrolled out of view.
  const wasSaving = useRef(false)
  useEffect(() => {
    if (wasSaving.current && loaded?.guestTemporary) {
      notify('This browser couldn’t save your changes. Export a backup under Rules before reloading.', 'error')
    }
    wasSaving.current = loaded?.guestTemporary === false
  }, [loaded?.guestTemporary, notify])

  const celebrate = useCallback(() => setConfettiKey((k) => k + 1), [])

  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string | ((result: T) => string | undefined)) => {
      setBusy(true)
      const state = requests.current
      state.running++
      try {
        // Anything else I do (finishing, resting) must reach the server after the days I just changed.
        await Promise.all(dayWrites.values())
        if (!state.active) return
        const result = await fn()
        const msg = typeof success === 'function' ? success(result) : success
        if (msg) notify(msg, 'success')
        state.reloadOwed = false
        await reload()
        return result
      } catch (err) {
        notify(capital(err instanceof Error ? err.message : String(err)), 'error')
        return undefined
      } finally {
        state.running--
        if (state.running === 0) {
          setBusy(false)
          if (state.reloadOwed) {
            state.reloadOwed = false
            void reload()
          }
        }
      }
    },
    [dayWrites, notify, reload],
  )

  /** Send a change to the server after any earlier ones to that day, unless a newer one of its kind has replaced it by then. */
  const sendEdit = useCallback(
    ({ id, key, groupId, date, what, save, keep, offline }: DayEdit, pause?: Promise<void>) => {
      const day = `${groupId}|${date}`
      const state = requests.current
      const write: Promise<void> = Promise.all([dayQueues.get(day), pause])
        .then(async () => {
          if (!state.active || dayWrites.get(key) !== write) return
          try {
            await save()
            const settledBy = state.loadSeq + 1
            setDayEdits((list) => list.map((x) => (x.id === id ? { ...x, offline: false, settledBy } : x)))
          } catch (err) {
            const kept = keep && err instanceof OfflineError
            setDayEdits((list) => (kept ? list.map((x) => (x.id === id ? { ...x, offline: true } : x)) : list.filter((x) => x.id !== id)))
            // A newer change of this kind is already on its way: its result is the one that counts.
            if (dayWrites.get(key) !== write || (kept && offline)) return
            const why = kept ? "no connection. It stays here and saves once you're back online" : err instanceof Error ? err.message : String(err)
            notify(`Couldn't save ${what} for ${E.formatShortDate(date)}: ${why}`, 'error')
          }
        })
        .then(() => {
          if (dayQueues.get(day) === write) dayQueues.delete(day)
          if (dayWrites.get(key) === write) dayWrites.delete(key)
          if (dayWrites.size > 0) return
          if (state.running > 0) state.reloadOwed = true
          else void reload()
        })
      dayWrites.set(key, write)
      dayQueues.set(day, write)
    },
    [dayWrites, dayQueues, notify, reload],
  )
  /** Show a change to a day of mine at once and save it in the background. */
  const editDay = useCallback(
    (kind: string, date: E.ISODate, patch: DayPatch, what: string, save: (groupId: string) => Promise<unknown>, typing = false) => {
      const groupId = spaceId
      if (!groupId) return
      if (practising) return practise(date, patch)
      const key = [groupId, date, kind].join('|')
      const edit: DayEdit = { id: ++dayEditSeq, key, groupId, date, patch, what, save: () => save(groupId), keep: typing }
      setDayEdits((list) => [...list.filter((x) => x.key !== key), edit])
      // Guest saves need no network debounce. A refresh right after a tap should keep it.
      sendEdit(edit, typing && backend.mode !== 'guest' ? pauseInTyping() : undefined)
    },
    [backend.mode, sendEdit, spaceId, practising, practise],
  )
  // Workouts that couldn't be sent go out once there is a connection, unless the day has been settled since.
  useEffect(() => {
    const waiting = dayEdits.filter((x) => x.offline)
    if (waiting.length === 0) return
    const open = (x: DayEdit) =>
      (loaded?.logs.find((l) => l.user_id === loaded.meId && l.group_id === x.groupId && l.log_date === x.date)?.status ?? 'PENDING') === 'PENDING'
    const retry = () => {
      const over = new Set(waiting.filter((x) => !open(x)).map((x) => x.id))
      if (over.size > 0) setDayEdits((list) => list.filter((x) => !over.has(x.id)))
      for (const x of waiting) if (!over.has(x.id) && !dayWrites.has(x.key)) sendEdit(x)
    }
    const t = setInterval(retry, RETRY_MS)
    window.addEventListener('online', retry)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', retry)
    }
  }, [dayEdits, dayWrites, loaded, sendEdit])
  const setSkipPlanned = useCallback(
    (date: E.ISODate, planned: boolean) => editDay('skip', date, { skip_planned: planned }, 'your skip', (g) => backend.setSkipPlanned(g, date, planned)),
    [backend, editDay],
  )
  const setDayType = useCallback(
    (date: E.ISODate, type: E.DayType) =>
      editDay('type', date, { day_type: type, mode: 'REGULAR' }, type === 'STRENGTH' ? 'strength' : 'cardio', (g) => backend.setDayType(g, date, type)),
    [backend, editDay],
  )
  const saveWorkout = useCallback(
    (date: E.ISODate, mission: E.Mission, values: E.WorkoutValues) =>
      editDay(
        'workout',
        date,
        workoutPatch(mission, values),
        'your workout',
        (groupId) => backend.logWorkout({ groupId, date, type: mission.family, mode: mission.mode, values, markFinished: false }),
        true,
      ),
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
        historyState(),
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
      // The tour leaves no trail of pages behind for the Back button.
      if (practising) return go({ ...grid, date, month: null }, 'replace', historyState())
      // Pin the grid's month and friend on its own entry, so Back lands exactly where you were.
      go(grid, 'replace', historyState())
      go({ ...grid, date, month: null }, 'push', { heDateView: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
    },
    [go, calendarMonth, calendarPersonId, friendParam, activeGroupId, practising],
  )

  const stepDateView = useCallback(
    (date: E.ISODate) => {
      const cur = parseRoute(window.location.hash)
      if (cur.date) go({ ...cur, date }, 'replace', historyState())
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
    (t: TabId, mode: 'push' | 'replace' = 'push') => {
      const cur = parseRoute(window.location.hash)
      // The Calendar tab stays lit inside a Date View; tapping it again goes back to the grid.
      if (t === 'calendar' && cur.tab === 'calendar' && cur.date) return closeDateView()
      if (t !== cur.tab) go({ tab: t, date: null, friend: null, month: null, group: activeGroupId }, mode)
      window.scrollTo({ top: 0, behavior: mode === 'push' ? 'smooth' : 'instant' })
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
      go({ ...cur, group: id, friend: stays ? friendParam(calendarPersonId) : ME_PARAM }, 'replace', historyState())
    },
    [go, world, calendarPersonId, friendParam],
  )

  const isLive = useCallback((date: E.ISODate) => E.isInChallenge(date) && date >= today && date <= newest, [today, newest])
  const inGame = !!me && !E.isOut(me.status)
  const canLog = useCallback((date: E.ISODate) => inGame && isLive(date), [inGame, isLive])
  const canPlan = useCallback((date: E.ISODate) => inGame && E.isInChallenge(date) && date >= today, [inGame, today])

  const value = useMemo<AppState | null>(
    () =>
      snapshot && world && me
        ? {
            backend: pageBackend,
            demo,
            guest: openAuth ? { openAuth, temporary: !!world.guestTemporary } : null,
            snapshot,
            world,
            groups,
            activeGroup,
            otherGroups,
            setActiveGroup,
            groupSheet,
            openGroupSheet,
            tourAgain,
            setTourAgain,
            practice,
            setPractice,
            me,
            today,
            selectedDate,
            setSelectedDate,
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
            loadedAt,
            live,
            canPlan,
            notify,
            celebrate,
            run,
            busy,
            setSkipPlanned,
            savingSkips,
            setDayType,
            saveWorkout,
            unsavedWorkouts,
            reload,
          }
        : null,
    [
      pageBackend,
      demo,
      openAuth,
      snapshot,
      world,
      groups,
      activeGroup,
      otherGroups,
      setActiveGroup,
      groupSheet,
      tourAgain,
      practice,
      me,
      today,
      selectedDate,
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
      loadedAt,
      live,
      canPlan,
      notify,
      celebrate,
      run,
      busy,
      setSkipPlanned,
      savingSkips,
      setDayType,
      saveWorkout,
      unsavedWorkouts,
      reload,
    ],
  )

  if (!me) {
    return (
      <Splash
        message={
          loadError
            ? `Couldn't load your group: ${loadError}`
            : loaded
              ? 'Setting up your profile… (if this sticks, re-run supabase/schema.sql)'
              : 'Warming up…'
        }
        onRetry={loadError || loaded ? () => void sync() : undefined}
        onSignOut={openAuth ? undefined : () => void backend.signOut().catch((err: unknown) => console.warn('Signing out failed', err))}
      />
    )
  }

  return (
    <ClockContext.Provider value={clock}>
      <AppContext.Provider value={value}>
        {children}
        <Toasts toasts={toasts} onDismiss={(id) => setToasts((l) => l.filter((t) => t.id !== id))} />
        <Confetti burstKey={confettiKey} />
      </AppContext.Provider>
    </ClockContext.Provider>
  )
}
