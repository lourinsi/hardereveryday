/**
 * Local Demo Mode backend: two complete offline groups — Barkada (You, Leo, Mark)
 * and Gym Bros (You, Mark, Dave, Sam), each its own game — persisted in localStorage. Friends are simulated deterministically so
 * every Preview Date has believable history, and all rules run through the
 * same code paths as the Postgres RPCs (see demoRules.ts).
 */
import * as E from './harderEveryday'
import * as R from './demoRules'
import { signOutDemo } from './supabase'
import { BackendError, type ActionResult, type Account, type Backend, type Group, type GroupMember, type LogWorkoutInput, type ProfilePatch, type World } from './types'

const STORAGE_KEY = 'he.demo.v5'
/** Sample data saved under earlier rules (up to v4 one history was shared by all groups) — dropped on first load. */
const LEGACY_KEYS = ['he.demo.v1', 'he.demo.v2', 'he.demo.v3', 'he.demo.v4']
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
const SAVIOR_PREFERENCE = ['mark', 'leo', 'sam', 'dave']

/**
 * The two sample groups, plus your "Just me" space for when you leave both. Mark is in both groups.
 * You own Barkada (rename, rotate, kick); Mark owns Gym Bros (you're a plain member there).
 */
function seedGroups(): Pick<R.DemoDB, 'groups' | 'groupMembers' | 'players'> {
  const samples = [
    { id: 'barkada', name: 'Barkada', emoji: '🌴', code: 'BARKADA2', members: [DEMO_ME, 'leo', 'mark'] },
    { id: 'gym-bros', name: 'Gym Bros', emoji: '🏋️', code: 'GYMBUDS7', members: ['mark', DEMO_ME, 'dave', 'sam'] },
  ]
  // The first member owns the group; the rest joined one minute apart.
  const at = (day: number, minute: number) => new Date(Date.UTC(2026, 11, day, 0, minute)).toISOString()
  const groups: Group[] = samples.map((g, i) => ({
    id: g.id,
    name: g.name,
    emoji: g.emoji,
    invite_code: g.code,
    created_by: g.members[0],
    created_at: at(i + 1, 0),
    personal_of: null,
  }))
  groups.push({ id: 'just-me', name: 'Just me', emoji: '🙂', invite_code: 'me-', created_by: DEMO_ME, created_at: at(1, 0), personal_of: DEMO_ME })
  const groupMembers: GroupMember[] = samples.flatMap((g, i) =>
    g.members.map((user_id, k) => ({ group_id: g.id, user_id, role: k === 0 ? ('owner' as const) : ('member' as const), joined_at: at(i + 1, k) })),
  )
  groupMembers.push({ group_id: 'just-me', user_id: DEMO_ME, role: 'owner', joined_at: at(1, 0) })
  return { groups, groupMembers, players: groupMembers.map((m) => R.newPlayer(m.group_id, m.user_id, m.joined_at)) }
}

/** Each sample friend in each of their groups. */
const friendGames = (db: R.DemoDB) => db.groupMembers.filter((m) => m.user_id in PERSONAS)

/** The games you are playing: your groups, or "Just me" without any. */
const myGames = (db: R.DemoDB) => db.groupMembers.filter((m) => m.user_id === DEMO_ME && R.inPlay(db, m.group_id, DEMO_ME)).map((m) => m.group_id)

function seed(): R.DemoDB {
  const p = (id: string, name: string, emoji: string, color: string, role: Account['role'] = 'member'): Account => ({
    id,
    display_name: name,
    avatar_emoji: emoji,
    avatar_color: color,
    role,
    created_at: '2026-12-01T00:00:00.000Z',
  })
  return {
    version: 5,
    accounts: [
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

function personaWorkout(db: R.DemoDB, groupId: string, id: string, date: E.ISODate, videoPosted = true, mode: E.DayMode = 'REGULAR') {
  const mission = E.missionFor(date, mode)
  const existing = R.findLog(db, groupId, id, date)
  const carry = mode === 'REGULAR' ? (existing?.rescue_carry_units ?? 0) + R.reservedUnits(db, groupId, id, date) : 0
  const total = mission.requiredUnits + carry
  // A persona's usual mix, limited to what the mission counts (Special Event: push-ups only).
  const usual = (PERSONAS[id]?.keys[mission.family] ?? []).filter((k) => mission.exercises.some((d) => d.key === k))
  const values = E.autoFill(mission.family, usual.length ? usual : [mission.exercises[0].key], total)
  R.logWorkout(db, id, { groupId, date, mode, values, markFinished: true, videoPosted })
}

function restDay(db: R.DemoDB, groupId: string, id: string, date: E.ISODate) {
  R.spendSkip(db, groupId, id, date)
  R.setVideoPosted(db, groupId, id, date, true)
}

function simulateFriendPast(db: R.DemoDB, groupId: string, id: string, date: E.ISODate) {
  const persona = PERSONAS[id]
  if (R.playerOf(db, groupId, id).status !== 'ACTIVE') return
  const log = R.findLog(db, groupId, id, date)
  if (log && log.status !== 'PENDING') return
  const info = E.getDayInfo(date)
  const busySaving = R.reservedUnits(db, groupId, id, date) > 0
  const canRest = !busySaving && E.canAffordSkip(date, R.walletState(db, groupId, id, date))
  if (info.isSpecialEvent && !busySaving) {
    if (persona.special === 'SPECIAL') return personaWorkout(db, groupId, id, date, true, 'SPECIAL_EVENT')
    if (persona.special === 'SKIP' && canRest) return restDay(db, groupId, id, date)
  }
  if (canRest && rand(id, date, 'skip') < persona.skipRate) return restDay(db, groupId, id, date)
  const forgot = !!persona.forgetful && rand(id, date, 'video') < 0.1
  personaWorkout(db, groupId, id, date, !forgot)
  if (forgot) R.getOrCreateLog(db, groupId, id, date).missed_video_reason = 'Phone died 🔋 — sent it the next morning'
}

/** Today's live picture: Leo and Mark done (or on the Special Event), Sam resting, Dave not yet / SOS. */
function simulateFriendToday(db: R.DemoDB, groupId: string, id: string, today: E.ISODate) {
  if (R.playerOf(db, groupId, id).status !== 'ACTIVE' || R.findLog(db, groupId, id, today)) return
  const info = E.getDayInfo(today)
  if (info.isSpecialEvent && PERSONAS[id].special === 'SPECIAL') return personaWorkout(db, groupId, id, today, true, 'SPECIAL_EVENT')
  if (id === 'leo' || id === 'mark') personaWorkout(db, groupId, id, today)
  else if (id === 'sam') {
    if (!info.isSpecialEvent && E.canAffordSkip(today, R.walletState(db, groupId, id, today))) restDay(db, groupId, id, today)
    else personaWorkout(db, groupId, id, today)
  } else {
    R.getOrCreateLog(db, groupId, id, today)
    if (E.rescueEligible(today, R.walletState(db, groupId, id, today))) R.requestRescue(db, id, id, today, groupId)
  }
}

/**
 * Days you jump over with Preview Date play out the way you planned them, so you stay in the game:
 * a scheduled rest is taken (when you can afford it), a saved plan is finished as planned (topped up
 * to a Regular 1× with the same exercises if it was short), and an untouched day is auto-cleared
 * (Regular, 1×). Each one counts its GC video as posted.
 */
function autopilotMe(db: R.DemoDB, groupId: string, date: E.ISODate) {
  if (R.playerOf(db, groupId, DEMO_ME).status !== 'ACTIVE') return
  const log = R.findLog(db, groupId, DEMO_ME, date)
  if (log && log.status !== 'PENDING') return
  if (log?.skip_planned) {
    if (E.canAffordSkip(date, R.walletState(db, groupId, DEMO_ME, date))) {
      R.spendSkip(db, groupId, DEMO_ME, date)
      R.setVideoPosted(db, groupId, DEMO_ME, date, true)
      return
    }
    R.setSkipPlanned(db, groupId, DEMO_ME, date, false)
  }
  if (log && R.logUnits(log) > 0 && R.logUnits(log) >= E.finishNeed(R.logMission(log), log.rescue_carry_units)) {
    const note = log.note ?? '⏩ Done as planned (time travel)'
    const values = E.sanitizeWorkout(R.logMission(log), R.logValues(log))
    R.logWorkout(db, DEMO_ME, { groupId, date, mode: log.mode, values, markFinished: true, videoPosted: true, note })
    return
  }
  const mission = E.missionFor(date)
  const defs = mission.exercises
  const planned = log ? defs.filter((d) => R.logValues(log)[d.key] > 0).map((d) => d.key) : []
  const values = E.autoFill(mission.family, planned.length ? planned : [defs[0].key], mission.requiredUnits)
  R.logWorkout(db, DEMO_ME, { groupId, date, mode: 'REGULAR', values, markFinished: true, videoPosted: true, note: '⏩ Auto-filled (time travel)' })
}

function advance(db: R.DemoDB, today: E.ISODate) {
  if (today < E.CHALLENGE_START) return
  const lastPast = E.minDate(E.addDays(today, -1), E.CHALLENGE_END)
  let d = db.simulatedThrough ? E.addDays(db.simulatedThrough, 1) : E.CHALLENGE_START
  while (d <= lastPast) {
    const day = d
    R.ensureWalletsThrough(db, E.yearMonthOf(day))
    for (const m of friendGames(db)) safe(() => simulateFriendPast(db, m.group_id, m.user_id, day))
    for (const g of myGames(db)) safe(() => autopilotMe(db, g, day))
    db.simulatedThrough = day
    d = E.addDays(d, 1)
  }
  for (let x = E.CHALLENGE_START; x <= lastPast; x = E.addDays(x, 1)) {
    const c = db.closures[x]
    if (!c?.statuses || !c.videos) R.closeDay(db, x, today)
  }
  if (E.isInChallenge(today)) {
    R.ensureWalletsThrough(db, E.yearMonthOf(today))
    for (const m of friendGames(db)) safe(() => simulateFriendToday(db, m.group_id, m.user_id, today))
  }
}

function loadDB(): R.DemoDB | null {
  try {
    for (const key of LEGACY_KEYS) localStorage.removeItem(key)
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as R.DemoDB | null
    return parsed?.version === 5 && Array.isArray(parsed.players) ? parsed : null
  } catch {
    return null
  }
}

function persist(db: R.DemoDB) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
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

  /** Empty someone's skips in one group. A friend with none left posts an SOS there. */
  drainSkips(groupId: string, userId: string) {
    return this.mutate((db) => {
      this.assertToday(this.today)
      R.ensureWalletsThrough(db, E.yearMonthOf(this.today))
      const w = db.wallets.find((x) => x.group_id === groupId && x.user_id === userId && x.year_month === E.yearMonthOf(this.today))
      const p = R.playerOf(db, groupId, userId)
      if (w) {
        R.addTx(db, groupId, userId, this.today, 'EXPIRING', -w.expiring_skips_left, 'DEMO_DRAIN')
        w.expiring_skips_left = 0
      }
      R.addTx(db, groupId, userId, this.today, 'BANKED', -p.banked_skips, 'DEMO_DRAIN')
      p.banked_skips = 0
      if (userId !== DEMO_ME && E.unlocksActive(this.today) && R.getOrCreateLog(db, groupId, userId, this.today).status === 'PENDING') {
        R.requestRescue(db, userId, userId, this.today, groupId)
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
          if (!R.inGroup(db, r.group_id, c)) return false
          if (R.playerOf(db, r.group_id, c).status !== 'ACTIVE') return false
          const own = R.findLog(db, r.group_id, c, r.request_date)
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
        const log = R.getOrCreateLog(db, r.group_id, sid, r.request_date)
        const total = mission.requiredUnits + log.rescue_carry_units + R.reservedUnits(db, r.group_id, sid, r.request_date)
        if (R.logUnits(log) < total) {
          const values = E.autoFill(mission.family, PERSONAS[sid].keys[mission.family], total)
          R.logWorkout(db, sid, { groupId: r.group_id, date: r.request_date, mode: 'REGULAR', values, markFinished: true, videoPosted: true })
        }
      }
    })
  }

  // ---- Backend interface ---------------------------------------------------

  load(): Promise<World> {
    const db = this.db
    // The same rows Supabase's RLS would return: my groups, who is in them, and what happened there.
    const mine = (x: { group_id: string }) => R.inGroup(db, x.group_id, DEMO_ME)
    return Promise.resolve({
      meId: DEMO_ME,
      groups: db.groups.filter((g) => R.inGroup(db, g.id, DEMO_ME)),
      groupMembers: db.groupMembers.filter(mine),
      players: db.players.filter(mine),
      accounts: db.accounts.filter((p) => R.sharesGroup(db, DEMO_ME, p.id)),
      wallets: db.wallets.filter(mine),
      logs: db.logs.filter(mine),
      rescues: db.rescues.filter(mine),
      transactions: db.transactions.filter((t) => t.user_id === DEMO_ME && mine(t)),
      previewWindowOpen: true,
      months: null,
    })
  }

  exportAll() {
    return Promise.resolve(structuredClone(this.db))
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

  copyWorkout(date: E.ISODate, fromGroupId: string, toGroupId: string) {
    return this.mutate((db) => {
      this.assertToday(date)
      if (!R.copyWorkout(db, DEMO_ME, date, fromGroupId, toGroupId)) {
        throw new BackendError("That workout can't be counted here — log it instead")
      }
    })
  }

  spendSkip(groupId: string, date: E.ISODate) {
    return this.mutate((db) => {
      this.assertToday(date)
      return R.spendSkip(db, groupId, DEMO_ME, date)
    })
  }

  setSkipPlanned(groupId: string, date: E.ISODate, planned: boolean) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      R.setSkipPlanned(db, groupId, DEMO_ME, date, planned)
    })
  }

  setVideoPosted(groupId: string, date: E.ISODate, posted: boolean) {
    return this.mutate((db) => {
      this.assertToday(date)
      R.setVideoPosted(db, groupId, DEMO_ME, date, posted)
    })
  }

  setMissedVideoReason(groupId: string, date: E.ISODate, reason: string) {
    return this.mutate((db) => R.setMissedVideoReason(db, groupId, DEMO_ME, date, reason, this.today))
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
      R.setVideoPosted(db, r.group_id, r.target_user_id, r.request_date, true)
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
      const me = R.accountOf(db, DEMO_ME)
      if (patch.display_name !== undefined) {
        const name = patch.display_name.trim().slice(0, 40)
        if (!name) throw new BackendError('Name cannot be empty')
        me.display_name = name
      }
      if (patch.avatar_emoji) me.avatar_emoji = patch.avatar_emoji
      if (patch.avatar_color) me.avatar_color = patch.avatar_color
    })
  }

  adminSetStatus(groupId: string, userId: string, status: E.MemberStatus) {
    return this.mutate((db) => R.adminSetStatus(db, DEMO_ME, groupId, userId, status, this.today))
  }

  createGroup(name: string, emoji: string) {
    return this.mutate((db) => R.createGroup(db, DEMO_ME, name, emoji, this.today))
  }

  joinGroup(inviteCode: string) {
    return this.mutate((db) => R.joinGroupByCode(db, DEMO_ME, inviteCode, this.today))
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
    signOutDemo()
    return Promise.resolve()
  }
}
