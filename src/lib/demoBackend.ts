/**
 * Local Demo Mode backend: two complete offline groups — Barkada (You, Leo, Mark)
 * and Gym Bros (You, Mark, Dave, Sam) — persisted in localStorage. Friends are simulated deterministically so
 * every Preview Date has believable history, and all rules run through the
 * same code paths as the Postgres RPCs (see demoRules.ts).
 */
import * as E from './harderEveryday'
import * as R from './demoRules'
import { BackendError, type ActionResult, type Backend, type Group, type GroupMember, type LogWorkoutInput, type Profile, type ProfilePatch, type Snapshot } from './types'

const STORAGE_KEY = 'he.demo.v4'
/** Same rules, but squats were 0.5 pt (strength scored in halves of a point): converted once on load. */
const V3_KEY = 'he.demo.v3'
/** Demo data saved under earlier rulesets (v2 still had 2× farming) — dropped on first load. */
const LEGACY_KEYS = ['he.demo.v1', 'he.demo.v2']
export const DEMO_ME = 'me'

type SpecialChoice = 'SPECIAL' | 'REGULAR' | 'SKIP'

interface Persona {
  keys: Record<E.DayType, E.ExerciseKey[]>
  skipRate: number
  /** What they do on Days 100 / 200 / 300. */
  special: SpecialChoice
  forgetful?: boolean
}

const PERSONAS: Record<string, Persona> = {
  leo: { keys: { STRENGTH: ['pushups'], CARDIO_CORE: ['distanceTenths'] }, skipRate: 0.05, special: 'SPECIAL' },
  mark: { keys: { STRENGTH: ['pushups', 'pullups'], CARDIO_CORE: ['distanceTenths', 'plankSeconds'] }, skipRate: 0.04, special: 'SPECIAL' },
  dave: { keys: { STRENGTH: ['pushups', 'squats'], CARDIO_CORE: ['distanceTenths', 'jumps'] }, skipRate: 0.45, special: 'SKIP', forgetful: true },
  sam: { keys: { STRENGTH: ['squats'], CARDIO_CORE: ['plankSeconds', 'jumps'] }, skipRate: 0.15, special: 'REGULAR' },
}
const FRIEND_IDS = Object.keys(PERSONAS)
const SAVIOR_PREFERENCE = ['mark', 'leo', 'sam', 'dave']

/**
 * The two sample circles. Mark is in both, so switching shows the same Mark next to different friends.
 * You own Barkada (rename, rotate, kick); Mark owns Gym Bros (you're a plain member there).
 */
function seedGroups(): { groups: Group[]; groupMembers: GroupMember[] } {
  const samples = [
    { id: 'barkada', name: 'Barkada', emoji: '🌴', code: 'BARKADA2', members: [DEMO_ME, 'leo', 'mark'] },
    { id: 'gym-bros', name: 'Gym Bros', emoji: '🏋️', code: 'GYMBUDS7', members: ['mark', DEMO_ME, 'dave', 'sam'] },
  ]
  // The first member owns the group; the rest joined one minute apart.
  const at = (day: number, minute: number) => new Date(Date.UTC(2026, 11, day, 0, minute)).toISOString()
  return {
    groups: samples.map((g, i) => ({ id: g.id, name: g.name, emoji: g.emoji, invite_code: g.code, created_by: g.members[0], created_at: at(i + 1, 0) })),
    groupMembers: samples.flatMap((g, i) =>
      g.members.map((user_id, k) => ({ group_id: g.id, user_id, role: k === 0 ? ('owner' as const) : ('member' as const), joined_at: at(i + 1, k) })),
    ),
  }
}

/** Demo data saved before groups existed: add the sample groups and file old rescues under the one everybody in them shares. */
function withGroups(db: R.DemoDB): R.DemoDB {
  if (Array.isArray(db.groups) && Array.isArray(db.groupMembers)) return db
  const next = { ...db, ...seedGroups() }
  for (const r of next.rescues) {
    const people = [r.target_user_id, r.savior_1_id, r.savior_2_id].filter((id) => id !== null)
    r.group_id = next.groups.find((g) => people.every((id) => R.inGroup(next, g.id, id)))?.id ?? null
  }
  return next
}

/** Where a simulated friend posts an SOS: a group you can see it in, if there is one. */
function sosGroupOf(db: R.DemoDB, id: string): string | undefined {
  const mine = db.groups.filter((g) => R.inGroup(db, g.id, id))
  return (mine.find((g) => R.inGroup(db, g.id, DEMO_ME)) ?? mine[0])?.id
}

function seed(): R.DemoDB {
  const p = (id: string, name: string, emoji: string, color: string, role: Profile['role'] = 'member'): Profile => ({
    id,
    display_name: name,
    avatar_emoji: emoji,
    avatar_color: color,
    role,
    status: 'ACTIVE',
    eliminated_date: null,
    eliminated_reason: null,
    banked_skips: 0,
    created_at: '2026-12-01T00:00:00.000Z',
  })
  return {
    version: 4,
    profiles: [
      p(DEMO_ME, 'You', '🐶', '#FFE27A', 'admin'),
      p('leo', 'Leo', '🦁', '#FFD8A8'),
      p('mark', 'Mark', '🦊', '#FFC9A8'),
      p('dave', 'Dave', '🐼', '#E3E8FF'),
      p('sam', 'Sam', '🐨', '#E2E8F0'),
    ],
    ...seedGroups(),
    wallets: [],
    logs: [],
    rescues: [],
    transactions: [],
    closures: {},
    simulatedThrough: null,
    nextTxId: 1,
  }
}

/** Deterministic 0..1 from strings (FNV-1a). */
function rand(...parts: string[]): number {
  let h = 0x811c9dc5
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) / 4294967296
}

function safe(fn: () => void) {
  try {
    fn()
  } catch (err) {
    console.warn('[demo] simulation step skipped:', err)
  }
}

function personaWorkout(db: R.DemoDB, id: string, date: E.ISODate, videoPosted = true, mode: E.DayMode = 'REGULAR') {
  const mission = E.missionFor(date, mode)
  const existing = R.findLog(db, id, date)
  const carry = mode === 'REGULAR' ? (existing?.rescue_carry_units ?? 0) + R.reservedUnits(db, id, date) : 0
  const total = mission.requiredUnits + carry
  // A persona's usual mix, limited to what the mission counts (Special Event: push-ups only).
  const usual = (PERSONAS[id]?.keys[mission.family] ?? []).filter((k) => mission.exercises.some((d) => d.key === k))
  const values = E.autoFill(mission.family, usual.length ? usual : [mission.exercises[0].key], total)
  R.logWorkout(db, id, { date, mode, values, markFinished: true, videoPosted })
}

function restDay(db: R.DemoDB, id: string, date: E.ISODate) {
  R.spendSkip(db, id, date)
  R.setVideoPosted(db, id, date, true)
}

function simulateFriendPast(db: R.DemoDB, id: string, date: E.ISODate) {
  const persona = PERSONAS[id]
  if (R.profileOf(db, id).status !== 'ACTIVE') return
  const log = R.findLog(db, id, date)
  if (log && log.status !== 'PENDING') return
  const info = E.getDayInfo(date)
  const busySaving = R.reservedUnits(db, id, date) > 0
  const canRest = !busySaving && E.canAffordSkip(date, R.walletState(db, id, date))
  if (info.isSpecialEvent && !busySaving) {
    if (persona.special === 'SPECIAL') return personaWorkout(db, id, date, true, 'SPECIAL_EVENT')
    if (persona.special === 'SKIP' && canRest) return restDay(db, id, date)
  }
  if (canRest && rand(id, date, 'skip') < persona.skipRate) return restDay(db, id, date)
  const forgot = !!persona.forgetful && rand(id, date, 'video') < 0.1
  personaWorkout(db, id, date, !forgot)
  if (forgot) R.getOrCreateLog(db, id, date).missed_video_reason = 'Phone died 🔋 — sent it the next morning'
}

/** Today's live picture: Leo and Mark done (or on the Special Event), Sam resting, Dave not yet / SOS. */
function simulateFriendToday(db: R.DemoDB, id: string, today: E.ISODate) {
  if (R.profileOf(db, id).status !== 'ACTIVE' || R.findLog(db, id, today)) return
  const info = E.getDayInfo(today)
  if (info.isSpecialEvent && PERSONAS[id].special === 'SPECIAL') return personaWorkout(db, id, today, true, 'SPECIAL_EVENT')
  if (id === 'leo' || id === 'mark') personaWorkout(db, id, today)
  else if (id === 'sam') {
    if (!info.isSpecialEvent && E.canAffordSkip(today, R.walletState(db, id, today))) restDay(db, id, today)
    else personaWorkout(db, id, today)
  } else {
    R.getOrCreateLog(db, id, today)
    const groupId = sosGroupOf(db, id)
    if (groupId && E.rescueEligible(today, R.walletState(db, id, today))) R.requestRescue(db, id, id, today, groupId)
  }
}

/**
 * Days you jump over with Preview Date play out the way you planned them, so you stay in the game:
 * a scheduled rest is taken (when you can afford it), a saved plan is finished as planned (topped up
 * to a Regular 1× with the same exercises if it was short), and an untouched day is auto-cleared
 * (Regular, 1×). Each one counts its GC video as posted.
 */
function autopilotMe(db: R.DemoDB, date: E.ISODate) {
  if (R.profileOf(db, DEMO_ME).status !== 'ACTIVE') return
  const log = R.findLog(db, DEMO_ME, date)
  if (log && log.status !== 'PENDING') return
  if (log?.skip_planned) {
    if (E.canAffordSkip(date, R.walletState(db, DEMO_ME, date))) {
      R.spendSkip(db, DEMO_ME, date)
      R.setVideoPosted(db, DEMO_ME, date, true)
      return
    }
    R.setSkipPlanned(db, DEMO_ME, date, false)
  }
  if (log && R.logUnits(log) > 0 && R.logUnits(log) >= E.finishNeed(R.logMission(log), log.rescue_carry_units)) {
    const note = log.note ?? '⏩ Done as planned (time travel)'
    const values = E.sanitizeWorkout(R.logMission(log), R.logValues(log))
    R.logWorkout(db, DEMO_ME, { date, mode: log.mode, values, markFinished: true, videoPosted: true, note })
    return
  }
  const mission = E.missionFor(date)
  const defs = mission.exercises
  const planned = log ? defs.filter((d) => R.logValues(log)[d.key] > 0).map((d) => d.key) : []
  const values = E.autoFill(mission.family, planned.length ? planned : [defs[0].key], mission.requiredUnits)
  R.logWorkout(db, DEMO_ME, { date, mode: 'REGULAR', values, markFinished: true, videoPosted: true, note: '⏩ Auto-filled (time travel)' })
}

function advance(db: R.DemoDB, today: E.ISODate) {
  if (today < E.CHALLENGE_START) return
  const lastPast = E.minDate(E.addDays(today, -1), E.CHALLENGE_END)
  let d = db.simulatedThrough ? E.addDays(db.simulatedThrough, 1) : E.CHALLENGE_START
  while (d <= lastPast) {
    const day = d
    R.ensureWalletsThrough(db, E.yearMonthOf(day))
    for (const id of FRIEND_IDS) safe(() => simulateFriendPast(db, id, day))
    safe(() => autopilotMe(db, day))
    db.simulatedThrough = day
    d = E.addDays(d, 1)
  }
  for (let x = E.CHALLENGE_START; x <= lastPast; x = E.addDays(x, 1)) {
    const c = db.closures[x]
    if (!c?.statuses || !c.videos) R.closeDay(db, x, today)
  }
  if (E.isInChallenge(today)) {
    R.ensureWalletsThrough(db, E.yearMonthOf(today))
    for (const id of FRIEND_IDS) safe(() => simulateFriendToday(db, id, today))
  }
}

/**
 * v3 → v4, mirroring the one-time conversion in supabase/schema.sql: rep counts stay as they
 * are, but loads stored for rescues on strength days move from halves to thirds of a point.
 */
function migrateV3(db: Omit<R.DemoDB, 'version'>): R.DemoDB {
  const strengthDay = (iso: E.ISODate) => E.dayTypeOf(iso) === 'STRENGTH'
  for (const r of db.rescues) {
    if (!strengthDay(r.request_date)) continue
    // Solo 2T → 3T; co-op T + T → ceil(3T/2) + floor(3T/2), the split E.coopShares now gives.
    r.savior_1_share_units = Math.floor((r.savior_1_share_units * 3 + 1) / 2)
    r.savior_2_share_units = Math.floor((r.savior_2_share_units * 3) / 2)
  }
  for (const log of db.logs) {
    if (!strengthDay(log.log_date) || log.rescue_carry_units <= 0) continue
    log.rescue_carry_units = db.rescues
      .filter((r) => r.request_date === log.log_date && r.status === 'COMPLETED')
      .reduce((sum, r) => sum + (r.savior_1_id === log.user_id ? r.savior_1_share_units : 0) + (r.savior_2_id === log.user_id ? r.savior_2_share_units : 0), 0)
  }
  return { ...db, version: 4 }
}

function loadDB(): R.DemoDB | null {
  try {
    for (const key of LEGACY_KEYS) localStorage.removeItem(key)
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as R.DemoDB
      return parsed?.version === 4 && Array.isArray(parsed.profiles) ? withGroups(parsed) : null
    }
    const old = localStorage.getItem(V3_KEY)
    if (!old) return null
    const parsed = JSON.parse(old) as Omit<R.DemoDB, 'version'> & { version: number }
    return parsed?.version === 3 && Array.isArray(parsed.profiles) ? withGroups(migrateV3(parsed)) : null
  } catch {
    return null
  }
}

function persist(db: R.DemoDB) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
    localStorage.removeItem(V3_KEY) // only once the converted copy is safely stored
  } catch (err) {
    console.warn('[demo] could not save to localStorage', err)
  }
}

export class DemoBackend implements Backend {
  readonly mode = 'demo' as const
  private db: R.DemoDB
  private today: E.ISODate
  private listeners = new Set<() => void>()

  constructor(today: E.ISODate) {
    this.today = today
    const db = loadDB() ?? seed()
    advance(db, today)
    this.db = db
    persist(db)
    window.addEventListener('storage', (e) => {
      if (e.key !== STORAGE_KEY) return
      this.db = loadDB() ?? seed()
      this.emit()
    })
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }

  /** Copy-on-write: a failing rule leaves the stored state untouched. */
  private mutate<T>(fn: (db: R.DemoDB) => T): Promise<T> {
    const draft = structuredClone(this.db)
    try {
      const out = fn(draft)
      this.db = draft
      persist(draft)
      this.emit()
      return Promise.resolve(out)
    } catch (err) {
      return Promise.reject(err)
    }
  }

  private assertToday(date: E.ISODate) {
    if (!E.isInChallenge(this.today)) throw new BackendError('The challenge starts Jan 1, 2027 — use Preview Date to test now')
    if (date !== this.today) throw new BackendError(`You can only log today (${E.formatShortDate(this.today)})`)
  }

  private assertPlanDate(date: E.ISODate) {
    if (!E.isInChallenge(date) || date < this.today) throw new BackendError('You can only plan today or a future challenge day')
  }

  private rescueDate(id: string) {
    const r = this.db.rescues.find((x) => x.id === id)
    if (!r) throw new BackendError('Rescue not found')
    this.assertToday(r.request_date)
    return r
  }

  // ---- demo-only controls -------------------------------------------------

  getToday() {
    return this.today
  }

  setToday(today: E.ISODate) {
    if (today === this.today) return
    this.today = today
    void this.mutate((db) => advance(db, today))
  }

  /** Reset Demo Data: fresh group, re-simulated up to the current (preview) date. */
  reset() {
    const db = seed()
    advance(db, this.today)
    this.db = db
    persist(db)
    this.emit()
  }

  drainSkips(userId: string) {
    return this.mutate((db) => {
      this.assertToday(this.today)
      R.ensureWalletsThrough(db, E.yearMonthOf(this.today))
      const w = db.wallets.find((x) => x.user_id === userId && x.year_month === E.yearMonthOf(this.today))
      const p = R.profileOf(db, userId)
      if (w) {
        R.addTx(db, userId, this.today, 'EXPIRING', -w.expiring_skips_left, 'DEMO_DRAIN')
        w.expiring_skips_left = 0
      }
      R.addTx(db, userId, this.today, 'BANKED', -p.banked_skips, 'DEMO_DRAIN')
      p.banked_skips = 0
      if (userId !== DEMO_ME && E.unlocksActive(this.today) && R.getOrCreateLog(db, userId, this.today).status === 'PENDING') {
        const groupId = sosGroupOf(db, userId)
        if (groupId) R.requestRescue(db, userId, userId, this.today, groupId)
      }
    })
  }

  /** Simulated friends claim the empty savior slot(s) and log the load they need (Regular track). */
  simulateSaviors(requestId: string, mode: E.RescueMode) {
    return this.mutate((db) => {
      const r = db.rescues.find((x) => x.id === requestId)
      if (!r || r.status !== 'OPEN') throw new BackendError('Rescue is closed')
      this.assertToday(r.request_date)
      const pick = () => {
        const id = SAVIOR_PREFERENCE.find((c) => {
          if ([r.target_user_id, r.savior_1_id, r.savior_2_id].includes(c)) return false
          if (!(r.group_id ? R.inGroup(db, r.group_id, c) : R.sharesGroup(db, c, r.target_user_id))) return false
          if (R.profileOf(db, c).status !== 'ACTIVE') return false
          const own = R.findLog(db, c, r.request_date)
          return !own || (own.mode === 'REGULAR' && (own.status === 'PENDING' || own.status === 'CLEARED'))
        })
        if (!id) throw new BackendError('No free friends left in this group to help (anyone on the Special Event can’t carry)')
        return id
      }
      if (!r.savior_1_id) R.claimRescue(db, pick(), r.id, mode)
      if ((mode === 'COOP' || r.mode === 'COOP') && !r.savior_2_id) R.claimRescue(db, pick(), r.id, 'COOP')
      const mission = E.missionFor(r.request_date)
      for (const sid of [r.savior_1_id, r.savior_2_id]) {
        if (!sid || sid === DEMO_ME) continue
        const log = R.getOrCreateLog(db, sid, r.request_date)
        const total = mission.requiredUnits + log.rescue_carry_units + R.reservedUnits(db, sid, r.request_date)
        if (R.logUnits(log) < total) {
          const values = E.autoFill(mission.family, PERSONAS[sid].keys[mission.family], total)
          R.logWorkout(db, sid, { date: r.request_date, mode: 'REGULAR', values, markFinished: true, videoPosted: true })
        }
      }
    })
  }

  // ---- Backend interface ---------------------------------------------------

  load(): Promise<Snapshot> {
    const db = this.db
    // The same rows Supabase's RLS would return: me, people I share a group with, and my groups' rescues.
    const visible = new Set(db.profiles.filter((p) => R.sharesGroup(db, DEMO_ME, p.id)).map((p) => p.id))
    const mine = (groupId: string) => R.inGroup(db, groupId, DEMO_ME)
    return Promise.resolve({
      meId: DEMO_ME,
      groups: db.groups.filter((g) => mine(g.id)),
      groupMembers: db.groupMembers.filter((m) => mine(m.group_id)),
      profiles: db.profiles.filter((p) => visible.has(p.id)),
      wallets: db.wallets.filter((w) => visible.has(w.user_id)),
      logs: db.logs.filter((l) => visible.has(l.user_id)),
      rescues: db.rescues.filter((r) => r.target_user_id === DEMO_ME || (r.group_id !== null && mine(r.group_id))),
      transactions: db.transactions.filter((t) => t.user_id === DEMO_ME),
      previewWindowOpen: true,
    })
  }

  subscribe(onChange: () => void) {
    this.listeners.add(onChange)
    return () => void this.listeners.delete(onChange)
  }

  ensureWallets(yearMonth: string) {
    return this.mutate((db) => R.ensureWalletsThrough(db, yearMonth))
  }

  closeOverdueDays() {
    return this.mutate((db) => {
      for (let d = E.CHALLENGE_START; d < this.today && E.isInChallenge(d); d = E.addDays(d, 1)) {
        const c = db.closures[d]
        if (!c?.statuses || !c.videos) R.closeDay(db, d, this.today)
      }
    })
  }

  logWorkout(input: LogWorkoutInput): Promise<ActionResult> {
    return this.mutate((db) => {
      this.assertPlanDate(input.date)
      if (input.date > this.today && (input.markFinished || input.videoPosted !== undefined)) {
        throw new BackendError('Future days can only have workout progress planned')
      }
      return R.logWorkout(db, DEMO_ME, input)
    })
  }

  spendSkip(date: E.ISODate) {
    return this.mutate((db) => {
      this.assertToday(date)
      return R.spendSkip(db, DEMO_ME, date)
    })
  }

  setSkipPlanned(date: E.ISODate, planned: boolean) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      R.setSkipPlanned(db, DEMO_ME, date, planned)
    })
  }

  setVideoPosted(date: E.ISODate, posted: boolean) {
    return this.mutate((db) => {
      this.assertToday(date)
      R.setVideoPosted(db, DEMO_ME, date, posted)
    })
  }

  setMissedVideoReason(date: E.ISODate, reason: string) {
    return this.mutate((db) => R.setMissedVideoReason(db, DEMO_ME, date, reason, this.today))
  }

  requestRescue(targetUserId: string, date: E.ISODate, groupId: string) {
    return this.mutate((db) => {
      this.assertToday(date)
      return R.requestRescue(db, DEMO_ME, targetUserId, date, groupId)
    })
  }

  claimRescue(requestId: string, mode: E.RescueMode) {
    this.rescueDate(requestId)
    return this.mutate((db) => R.claimRescue(db, DEMO_ME, requestId, mode))
  }

  cancelRescue(requestId: string) {
    this.rescueDate(requestId)
    return this.mutate((db) => R.cancelRescue(db, DEMO_ME, requestId))
  }

  private afterRescue(db: R.DemoDB, requestId: string) {
    const r = db.rescues.find((x) => x.id === requestId)
    if (r && r.target_user_id !== DEMO_ME) {
      R.setVideoPosted(db, r.target_user_id, r.request_date, true)
      R.confirmThankYou(db, r.target_user_id, r.id, true, true)
    }
  }

  completeRescueSolo(requestId: string) {
    this.rescueDate(requestId)
    return this.mutate((db) => {
      const out = R.completeRescueSolo(db, DEMO_ME, requestId)
      this.afterRescue(db, requestId)
      return out
    })
  }

  completeRescueCoop(requestId: string) {
    this.rescueDate(requestId)
    return this.mutate((db) => {
      const out = R.completeRescueCoop(db, DEMO_ME, requestId)
      this.afterRescue(db, requestId)
      return out
    })
  }

  awardCoopSkip(requestId: string, recipientId: string) {
    return this.mutate((db) => {
      const r = db.rescues.find((x) => x.id === requestId)
      R.awardCoopSkip(db, DEMO_ME, requestId, recipientId, !!r && r.target_user_id !== DEMO_ME)
    })
  }

  confirmThankYou(requestId: string, fb: boolean, ig: boolean) {
    return this.mutate((db) => R.confirmThankYou(db, DEMO_ME, requestId, fb, ig))
  }

  updateProfile(patch: ProfilePatch) {
    return this.mutate((db) => {
      const me = R.profileOf(db, DEMO_ME)
      if (patch.display_name !== undefined) {
        const name = patch.display_name.trim().slice(0, 40)
        if (!name) throw new BackendError('Name cannot be empty')
        me.display_name = name
      }
      if (patch.avatar_emoji) me.avatar_emoji = patch.avatar_emoji
      if (patch.avatar_color) me.avatar_color = patch.avatar_color
    })
  }

  adminSetStatus(userId: string, status: E.MemberStatus) {
    return this.mutate((db) => R.adminSetStatus(db, DEMO_ME, userId, status, this.today))
  }

  createGroup(name: string, emoji: string) {
    return this.mutate((db) => R.createGroup(db, DEMO_ME, name, emoji))
  }

  joinGroup(inviteCode: string) {
    return this.mutate((db) => R.joinGroupByCode(db, DEMO_ME, inviteCode))
  }

  leaveGroup(groupId: string) {
    return this.mutate((db) => R.leaveGroup(db, DEMO_ME, groupId))
  }

  renameGroup(groupId: string, name: string, emoji: string) {
    return this.mutate((db) => R.renameGroup(db, DEMO_ME, groupId, name, emoji))
  }

  regenerateInviteCode(groupId: string) {
    return this.mutate((db) => R.regenerateInviteCode(db, DEMO_ME, groupId))
  }

  removeGroupMember(groupId: string, userId: string) {
    return this.mutate((db) => R.removeGroupMember(db, DEMO_ME, groupId, userId))
  }

  signOut() {
    return Promise.resolve()
  }

  exportState() {
    return structuredClone(this.db)
  }
}
