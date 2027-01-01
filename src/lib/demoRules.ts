/**
 * In-memory mirror of the supabase/schema.sql RPCs, used by guests and Local Demo Mode.
 * Every function mutates a DemoDB in place and enforces the same rules as the
 * SECURITY DEFINER Postgres functions (same names, same error cases).
 */
import * as E from './harderEveryday.ts'
import { newInviteCode, normalizeInviteCode } from './invite.ts'
import {
  firstDayOf,
  freeAtClose,
  hasFullLoad,
  heldSkips as heldFor,
  isInvolved,
  isOpenLate,
  newLog,
  newPlayer,
  plannedRests,
  workedOut,
} from './selectors.ts'
import {
  BackendError,
  type ActionResult,
  COMMENT_MAX,
  MAX_GROUPS,
  type Account,
  type AppNotification,
  type DailyLog,
  type Group,
  type GroupMember,
  type GroupPlayer,
  type LogWorkoutInput,
  type MonthlyWallet,
  type NotificationDetail,
  type NotificationKind,
  type PlayerVideos,
  type RescueRequest,
  type SkipTransaction,
  type UndoResult,
  type World,
} from './types.ts'

/**
 * Everyone has one game, and all their groups show it. The server keeps a copy of it in each group (he_mirror); here there is one, under this id in place
 * of a group's. "Just me" is a game of its own, under its group's own id. `worldRows` makes the copies for the app.
 */
export const GAME = 'groups'

export interface DemoDB {
  accounts: Account[]
  groups: Group[]
  groupMembers: GroupMember[]
  /** These four by game. Notifications and help go by a real group. */
  players: GroupPlayer[]
  wallets: MonthlyWallet[]
  logs: DailyLog[]
  rescues: RescueRequest[]
  transactions: SkipTransaction[]
  notifications: AppNotification[]
  /** The day this demo opened on: the sample friends' stories are told from there. */
  openedOn: E.ISODate
  /** Friends' (and autopilot) past days are finalized through this date. */
  simulatedThrough: E.ISODate | null
  /** The simulated moment things are happening at: the database's now(). */
  now: number
  nextTxId: number
  nextNotificationId: number
}

/** he_today — the challenge day it is. */
export const todayIn = (db: DemoDB) => E.getEffectiveToday(db.now)

const nowIso = (db: DemoDB) => new Date(db.now).toISOString()

export function uuid(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const STATUS_WORDS: Record<E.LogStatus, string> = {
  PENDING: 'pending',
  CLEARED: 'cleared',
  SPECIAL_CLEARED: 'cleared as a Special Event',
  SKIPPED: 'skipped',
  SAVED: 'covered by a friend',
  MISSED: 'missed',
}

const isClosedOut = (s: E.LogStatus) => s === 'SKIPPED' || s === 'SAVED' || s === 'MISSED'

// ---------------------------------------------------------------------------
// Row helpers
// ---------------------------------------------------------------------------

export function accountOf(db: DemoDB, id: string): Account {
  const p = db.accounts.find((x) => x.id === id)
  if (!p) throw new BackendError('Member not found')
  return p
}

/** The game a group shows (see GAME). */
const gameIn = (db: DemoDB, groupId: string) => (isPersonal(db, groupId) ? groupId : GAME)

/** Someone's game, asked for in a group they are in. */
export function playerOf(db: DemoDB, groupId: string, userId: string): GroupPlayer {
  const game = gameIn(db, groupId)
  const p = db.players.find((x) => x.group_id === game && x.user_id === userId)
  if (!p || (groupId !== GAME && !inGroup(db, groupId, userId))) throw new BackendError('You are not in this group')
  return p
}

/** he_require_active — a missed day to sort out doesn't stop anyone from playing on. */
function assertActive(db: DemoDB, p: GroupPlayer) {
  if (E.isOut(p.status)) throw new BackendError(`${accountOf(db, p.user_id).display_name} is eliminated (owes libre food 🍕)`)
}

export function findLog(db: DemoDB, groupId: string, userId: string, date: E.ISODate): DailyLog | undefined {
  const game = gameIn(db, groupId)
  return db.logs.find((l) => l.user_id === userId && l.log_date === date && l.group_id === game)
}

/** Mirrors the he_daily_logs_defaults trigger: targets always follow (date, type, mode). */
function applyTargets(log: DailyLog, mission: E.Mission) {
  if (mission.mode === 'REGULAR') log.day_type = mission.family
  log.mode = mission.mode
  log.target_pushups = mission.family === 'STRENGTH' ? mission.target : 0
  log.target_tenths = mission.family === 'CARDIO_CORE' ? mission.target : 0
}

/** What a day is for someone: strength or cardio. Their own pick, or what their plan says. */
export const dayTypeOf = (db: DemoDB, groupId: string, userId: string, date: E.ISODate): E.DayType =>
  findLog(db, groupId, userId, date)?.day_type ?? E.planDayType(accountOf(db, userId).day_plan, date)

export function getOrCreateLog(db: DemoDB, groupId: string, userId: string, date: E.ISODate): DailyLog {
  const found = findLog(db, groupId, userId, date)
  if (found) return found
  const log = newLog(gameIn(db, groupId), userId, date, dayTypeOf(db, groupId, userId, date))
  db.logs.push(log)
  return log
}

export function logValues(log: DailyLog): E.WorkoutValues {
  return {
    pushups: log.pushups,
    pullups: log.pullups,
    squats: log.squats,
    distanceTenths: E.kmToTenths(Number(log.distance_km)),
    plankSeconds: log.plank_seconds,
    jumps: log.jumps,
  }
}

export const logMission = (log: DailyLog) => E.missionForValues(log.log_date, log.day_type, log.mode, logValues(log))
export const logUnits = (log: DailyLog) => E.missionUnits(logMission(log), logValues(log))

const sameGame = (p: { group_id: string; user_id: string }) => (x: { group_id: string; user_id: string }) =>
  x.group_id === p.group_id && x.user_id === p.user_id

export const walletsOf = (db: DemoDB, p: GroupPlayer) => db.wallets.filter(sameGame(p))
const walletIn = (db: DemoDB, p: GroupPlayer, ym: string) => walletsOf(db, p).find((w) => w.year_month === ym)

export function addTx(
  db: DemoDB,
  { group_id, user_id }: { group_id: string; user_id: string },
  date: E.ISODate | null,
  bucket: E.SkipBucket,
  delta: number,
  reason: string,
  refId: string | null = null,
  source: E.ISODate | null = null,
) {
  if (delta === 0) return
  db.transactions.push({
    id: db.nextTxId++,
    group_id,
    user_id,
    log_date: date,
    bucket,
    delta,
    reason,
    source_date: source,
    ref_id: refId,
    created_at: nowIso(db),
  })
}

/** he_bonus_paid — what a bonus for a day has paid so far, less what undoing took back. Null if it was never paid at all. */
function bonusPaid(db: DemoDB, p: GroupPlayer, date: E.ISODate, reason: string): number | null {
  const paid = db.transactions.filter((t) => sameGame(p)(t) && t.reason === reason && t.log_date === date)
  return paid.length > 0 ? paid.reduce((n, t) => n + t.delta, 0) : null
}

/** he_reserved_units — the load someone has promised in rescues that are still OPEN that day (an offer not accepted yet takes up no room). */
export function reservedLoad(db: DemoDB, userId: string, date: E.ISODate, excludeId?: string): number {
  return db.rescues
    .filter((r) => r.savior_1_id === userId && r.request_date === date && r.status === 'OPEN' && r.accepted_at !== null && r.id !== excludeId)
    .reduce((sum, r) => sum + r.savior_1_share_units, 0)
}

/** he_is_helping — helping someone that day, or offering to: no rest day and no Special Event then. */
export const isHelping = (db: DemoDB, userId: string, date: E.ISODate) =>
  db.rescues.some((r) => r.savior_1_id === userId && r.request_date === date && r.status === 'OPEN')

/** he_members — everyone in a group, or everyone but one person: who to tell about who is in it. */
const memberIds = (db: DemoDB, groupId: string, except?: string) =>
  db.groupMembers.filter((m) => m.group_id === groupId && m.user_id !== except).map((m) => m.user_id)

/** he_mates — everyone who shares a group with someone: who to tell about what they do. With themself, or without. */
const mateIds = (db: DemoDB, userId: string, self: boolean): string[] => {
  const ids = db.groupMembers.filter((m) => m.user_id === userId).flatMap((m) => memberIds(db, m.group_id))
  return [...new Set(ids)].filter((id) => self || id !== userId)
}

/** he_shared_group — a group two people are both in, the oldest one; for one person: one of their own ("Just me" if that is all there is). */
export function sharedGroup(db: DemoDB, a: string, b: string): string | null {
  const both = db.groups.filter((g) => inGroup(db, g.id, a) && inGroup(db, g.id, b))
  both.sort((x, y) => Number(!!x.personal_of) - Number(!!y.personal_of) || x.created_at.localeCompare(y.created_at) || x.id.localeCompare(y.id))
  return both[0]?.id ?? null
}

/**
 * he_notify — ring the bell of each person in `to` (nulls and repeats are fine). `actorId` is who it is about. Without a group it is one that the
 * two share, or one of their own if it is about nobody else.
 */
function notify(
  db: DemoDB,
  kind: NotificationKind,
  groupId: string | null,
  actorId: string | null,
  to: readonly (string | null)[],
  date: E.ISODate | null,
  requestId: string | null = null,
  detail: NotificationDetail | null = null,
) {
  for (const user_id of new Set(to)) {
    const group_id = user_id && (groupId ?? sharedGroup(db, actorId ?? user_id, user_id))
    if (!user_id || !group_id) continue
    db.notifications.push({
      id: db.nextNotificationId++,
      user_id,
      group_id,
      kind,
      actor_id: actorId,
      request_id: requestId,
      log_date: date,
      detail,
      created_at: nowIso(db),
      read_at: null,
    })
  }
}

const NO_GRACE = { grace_start_date: null, grace_deadline_date: null, grace_month: null }

/** he_eliminate — out in all their groups: everyone there is told, and help they promised or were promised is off. */
function eliminate(db: DemoDB, p: GroupPlayer, date: E.ISODate, at: number, reason: string) {
  if (E.isOut(p.status)) return
  Object.assign(p, { ...NO_GRACE, status: 'ELIMINATED', eliminated_date: date, eliminated_at: new Date(at).toISOString(), eliminated_reason: reason })
  notify(db, 'ELIMINATED', null, p.user_id, mateIds(db, p.user_id, true), date)
  exitRescues(db, p.user_id, null)
}

// ---------------------------------------------------------------------------
// RPC mirrors
// ---------------------------------------------------------------------------

/** The skips someone can use on a day (the reserved ones: he_banked_on). */
export function walletState(db: DemoDB, groupId: string, userId: string, date: E.ISODate): E.WalletState {
  const p = playerOf(db, groupId, userId)
  return { expiringLeft: walletIn(db, p, E.yearMonthOf(date))?.expiring_skips_left ?? 0, banked: E.bankedOn(date, p.banked_skips, walletsOf(db, p)) }
}

/** he_close_own_request — they did the day themselves (or rested): nobody needs to carry it any more. */
function closeOwnRequest(db: DemoDB, userId: string, date: E.ISODate) {
  for (const r of db.rescues) {
    if (r.target_user_id !== userId || r.request_date !== date || r.status !== 'OPEN') continue
    r.status = 'CANCELLED'
    notify(db, 'HELP_CANCELLED', null, userId, [r.savior_1_id], date, r.id)
  }
}

/**
 * Mark a log finished. Only a Special Event pays a bonus — finishing a Regular
 * day earns nothing extra by itself (see also Help a Friend and awardPerfectMonth):
 *  SPECIAL_EVENT → SPECIAL_CLEARED, +3 reserved (once per player & day; undoing it takes them back)
 *  REGULAR       → CLEARED
 */
function finishLog(db: DemoDB, p: GroupPlayer, log: DailyLog, mission: E.Mission): ActionResult {
  const { user_id: userId, log_date: date } = log
  log.finished_at ??= nowIso(db)
  log.updated_at = nowIso(db)
  log.resolved_via = 'normal'
  closeOwnRequest(db, userId, date)
  if (mission.mode !== 'SPECIAL_EVENT') {
    log.status = 'CLEARED'
    return { status: log.status }
  }
  log.status = 'SPECIAL_CLEARED'
  const paid = bonusPaid(db, p, date, 'SPECIAL_EVENT_BONUS')
  if (paid) return { status: log.status, specialBonus: 0 }
  p.banked_skips += E.SPECIAL_EVENT_BONUS
  addTx(db, p, date, 'BANKED', E.SPECIAL_EVENT_BONUS, 'SPECIAL_EVENT_BONUS')
  if (paid === null) notify(db, 'SPECIAL_CLEARED', null, userId, mateIds(db, userId, false), date)
  return { status: log.status, specialBonus: E.SPECIAL_EVENT_BONUS }
}

/**
 * log_workout(p_group_id, p_date, p_day_type, …, p_jumps, p_is_special_event, …, p_mark_finished) — it counts in all their groups. A finished day can be
 * changed at any time, as long as it still covers the day and any friend's done on top of it. It stays finished, and what it paid or cost stays too.
 */
export function logWorkout(db: DemoDB, userId: string, input: LogWorkoutInput): ActionResult {
  const { groupId, date } = input
  const p = playerOf(db, groupId, userId)
  const info = E.getDayInfo(date)
  const mode: E.DayMode = input.mode === 'SPECIAL_EVENT' ? 'SPECIAL_EVENT' : 'REGULAR'
  const before = findLog(db, groupId, userId, date)
  const done = E.isWorkoutDone(before?.status)
  // Whoever is out can go on logging workouts for fun, without the Special Event's skips.
  if (mode === 'SPECIAL_EVENT' && !done) assertActive(db, p)
  if (!done && (!E.isInChallenge(date) || date < todayIn(db))) throw new BackendError('You can only plan today or a later challenge day')
  if (before?.resolved_via === 'elsewhere') throw new BackendError('You did that day outside your groups, so there is nothing to change')
  if (mode === 'SPECIAL_EVENT' && !info.isSpecialEvent) {
    throw new BackendError('Special Event is only on Days 100, 200 and 300')
  }
  const log = getOrCreateLog(db, groupId, userId, date)
  if (isClosedOut(log.status)) throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  if (done && log.mode !== mode) {
    throw new BackendError(`You finished this day with the ${log.mode === 'SPECIAL_EVENT' ? 'Special Event' : 'Regular workout'}. Undo it first to switch`)
  }
  if (input.markFinished && log.skip_planned) throw new BackendError('Untick your skip before finishing this workout')
  if (!done && !E.isOpenDay(date, db.now) && (input.markFinished || input.videoPosted !== undefined)) {
    throw new BackendError('Future days can only have workout progress planned')
  }
  if (mode === 'SPECIAL_EVENT' && (log.rescue_carry_units > 0 || isHelping(db, userId, date))) {
    throw new BackendError("You're helping a friend that day, which uses the Regular workout, so the Special Event is off")
  }
  const mission = E.missionForValues(date, input.type, mode, input.values)
  // Same as log_workout: the Special Event can't be split, so anything else is refused, not dropped.
  if (E.ALL_EXERCISES.some((d) => !mission.exercises.includes(d) && (input.values[d.key] ?? 0) > 0)) {
    throw new BackendError('The Special Event is push-ups only — nothing else can be mixed in')
  }
  const v = E.sanitizeWorkout(mission, input.values)
  const units = E.missionUnits(mission, v)
  if (input.markFinished || done) {
    const need = E.finishNeed(mission, log.rescue_carry_units)
    if (units < need) {
      throw new BackendError(`Not enough yet — ${E.formatUnits(mission.family, units)} / ${E.formatUnits(mission.family, need)}`)
    }
  }
  applyTargets(log, mission)
  log.pushups = v.pushups
  log.pullups = v.pullups
  log.squats = v.squats
  log.distance_km = E.tenthsToKm(v.distanceTenths)
  log.plank_seconds = v.plankSeconds
  log.jumps = v.jumps
  if (input.videoPosted !== undefined) log.video_posted = input.videoPosted
  if (input.note !== undefined) log.note = input.note?.trim() ? input.note.trim().slice(0, 280) : null
  log.updated_at = nowIso(db)
  return input.markFinished && !done ? finishLog(db, p, log, mission) : { status: log.status, specialBonus: 0 }
}

/**
 * undo_workout(p_group_id, p_date) — take back FINISHED, at any time. What was ticked stays on the day, and what the workout paid is taken back. Once the day
 * is over it takes the skips a rest day would (E.undoCost), and there have to be enough. Refused for a day with a friend's workout on top of it.
 */
export function undoWorkout(db: DemoDB, groupId: string, userId: string, date: E.ISODate): UndoResult {
  const p = playerOf(db, groupId, userId)
  const log = findLog(db, groupId, userId, date)
  if (!log || !E.isWorkoutDone(log.status)) throw new BackendError('There is no finished workout on that day')
  if (log.resolved_via === 'elsewhere') throw new BackendError('You did that day outside your groups, so there is nothing to undo')
  const dayBefore = E.addDays(date, -1)
  if (log.rescue_carry_units > 0 || db.rescues.some((r) => r.savior_1_id === userId && r.late && r.status === 'COMPLETED' && r.request_date === dayBefore)) {
    throw new BackendError("You did a friend's workout on top of this one, so it can't be undone. You can still change it")
  }
  const last = E.monthDates(date).at(-1)!
  const special = Math.max(0, bonusPaid(db, p, date, 'SPECIAL_EVENT_BONUS') ?? 0)
  const perfect = Math.max(0, bonusPaid(db, p, last, 'PERFECT_MONTH') ?? 0)
  const today = todayIn(db)
  const plan = E.undoCost({ date, today, firstDay: firstDayOf(p), funds: fundsToPay(db, p, date), reserved: p.banked_skips, earned: special + perfect })
  if (plan.cost > 0) assertActive(db, p)
  if (plan.short > 0) {
    throw new BackendError(`Undoing this takes ${plan.cost} skip${plan.cost === 1 ? '' : 's'}, and you're ${plan.short} short. You can still change what you did`)
  }
  if (plan.spent) throw new BackendError("You have used the reserved skips this workout earned you, so it can't be undone. You can still change what you did")
  const w = walletIn(db, p, E.yearMonthOf(date))
  if (w) w.expiring_skips_left -= plan.expiring
  p.banked_skips -= plan.reserved + plan.takenBack
  const reason = E.skipCostOf(date) > 1 ? 'SKIP_BOSS_DAY' : 'SKIP_DAY'
  addTx(db, p, date, 'BANKED', -special, 'SPECIAL_EVENT_BONUS')
  addTx(db, p, last, 'BANKED', -perfect, 'PERFECT_MONTH')
  addTx(db, p, date, 'EXPIRING', -plan.expiring, reason)
  addTx(db, p, date, 'BANKED', -plan.reserved, reason)
  const paid = plan.cost > 0
  Object.assign(log, {
    status: paid ? 'SKIPPED' : 'PENDING',
    resolved_via: !paid ? null : plan.late ? 'auto_skip' : 'skip',
    skip_planned: false,
    grace_note: null,
    expiring_skips_used: plan.expiring,
    banked_skips_used: plan.reserved,
    finished_at: paid ? nowIso(db) : null,
    updated_at: nowIso(db),
  })
  if (date < today) applyTargets(log, E.missionFor(date, log.day_type))
  return { expiring: plan.expiring, reserved: plan.reserved, takenBack: plan.takenBack }
}

/** he_copy_workout — count a workout of "Just me" in a group, or the other way around: those are two games. Only an unsettled day is filled in. */
function copyWorkout(db: DemoDB, userId: string, date: E.ISODate, from: string, to: string) {
  const p = playerOf(db, to, userId)
  const src = findLog(db, from, userId, date)
  if (E.isOut(p.status) || !src || !workedOut(src)) return
  const dst = getOrCreateLog(db, to, userId, date)
  if (dst.status !== 'PENDING') return
  const mission = hasFullLoad(src) ? logMission(src) : E.missionFor(date, src.day_type)
  if (mission.mode === 'SPECIAL_EVENT' && isHelping(db, userId, date)) return
  dst.day_type = src.day_type
  applyTargets(dst, mission)
  const { pushups, pullups, squats, distance_km, plank_seconds, jumps } = src
  Object.assign(dst, { pushups, pullups, squats, distance_km, plank_seconds, jumps, skip_planned: false })
  finishLog(db, p, dst, mission)
}

/** he_bring_workout — someone went from "Just me" to a group or back, and can't see the one they worked out in any more. The workouts of open days come along. */
function bringWorkout(db: DemoDB, userId: string, from: string, to: string) {
  const today = todayIn(db)
  for (const day of [today, E.addDays(today, 1)]) if (E.isOpenDay(day, db.now)) copyWorkout(db, userId, day, from, to)
}

const assertFreeToRest = (db: DemoDB, userId: string, date: E.ISODate) => {
  if (isHelping(db, userId, date)) throw new BackendError("You're helping a friend that day. Step out of that before you rest")
}

/** A day settled with skips. */
function settleAsSkip(db: DemoDB, log: DailyLog, via: E.ResolvedVia, used: { expiring: number; reserved: number }) {
  Object.assign(log, {
    status: 'SKIPPED',
    resolved_via: via,
    expiring_skips_used: used.expiring,
    banked_skips_used: used.reserved,
    finished_at: nowIso(db),
    updated_at: nowIso(db),
  })
}

/** he_spend_skip — 3 skips on Boss Days, else 1; expiring burns first. 'auto_skip' is for a day that closed unfinished. */
function spendSkip(db: DemoDB, p: GroupPlayer, date: E.ISODate, via: 'skip' | 'auto_skip') {
  const { group_id: g, user_id: u } = p
  const log = getOrCreateLog(db, g, u, date)
  if (log.status !== 'PENDING') throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  const boss = E.skipCostOf(date) > 1
  const plan = E.planSkipSpend(E.skipCostOf(date), walletState(db, g, u, date))
  if (!plan.affordable) throw new BackendError(boss ? `Month-End Boss Day: resting costs ${E.BOSS_SKIP_COST} skips` : 'No skips left')
  const w = walletIn(db, p, E.yearMonthOf(date))
  if (w) w.expiring_skips_left -= plan.fromExpiring
  p.banked_skips -= plan.fromBanked
  settleAsSkip(db, log, via, { expiring: plan.fromExpiring, reserved: plan.fromBanked })
  const reason = (boss ? 'SKIP_BOSS_DAY' : 'SKIP_DAY') + (via === 'auto_skip' ? '_AUTO' : '')
  addTx(db, p, date, 'EXPIRING', -plan.fromExpiring, reason)
  addTx(db, p, date, 'BANKED', -plan.fromBanked, reason)
  closeOwnRequest(db, u, date)
  return plan
}

/** use_skip(p_group_id, p_date) */
export function takeRest(db: DemoDB, groupId: string, userId: string, date: E.ISODate): ActionResult {
  const p = playerOf(db, groupId, userId)
  assertActive(db, p)
  assertFreeToRest(db, userId, date)
  const { cost } = spendSkip(db, p, date, 'skip')
  return { status: 'SKIPPED', message: `Rest day! −${cost} skip${cost > 1 ? 's' : ''}` }
}

/** set_skip_planned — schedule a rest day, or call it off. Nothing is paid until the day closes (heldSkips). */
export function setSkipPlanned(db: DemoDB, groupId: string, userId: string, date: E.ISODate, planned: boolean) {
  assertActive(db, playerOf(db, groupId, userId))
  if (planned) assertFreeToRest(db, userId, date)
  const log = getOrCreateLog(db, groupId, userId, date)
  if (log.status !== 'PENDING') throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  log.skip_planned = planned
  if (planned) log.pulled_for = null
  log.updated_at = nowIso(db)
}

/** set_day_type — make a day strength or cardio. What is logged on it stays, so switching back loses nothing. */
export function setDayType(db: DemoDB, groupId: string, userId: string, date: E.ISODate, type: E.DayType) {
  playerOf(db, groupId, userId)
  const log = getOrCreateLog(db, groupId, userId, date)
  if (log.status !== 'PENDING') throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  applyTargets(log, E.missionFor(date, type))
  log.updated_at = nowIso(db)
}

/** set_day_plan — what someone's days are from now on. Days they switched or already logged something on stay as they are. */
export function setDayPlan(db: DemoDB, userId: string, plan: E.DayPlan) {
  const account = accountOf(db, userId)
  const before = account.day_plan
  account.day_plan = plan
  for (const log of db.logs) {
    if (log.user_id !== userId || log.status !== 'PENDING' || log.log_date < todayIn(db)) continue
    const untouched = Object.values(logValues(log)).every((n) => n === 0)
    if (!untouched || log.day_type !== E.planDayType(before, log.log_date)) continue
    log.day_type = E.planDayType(plan, log.log_date)
    applyTargets(log, logMission(log))
  }
}

/** set_video_posted — the group chat video of an open day, or of any settled day before. It is never too late. */
export function setVideoPosted(db: DemoDB, groupId: string, userId: string, date: E.ISODate, posted: boolean) {
  playerOf(db, groupId, userId)
  const isOpen = E.isOpenDay(date, db.now)
  const log = isOpen ? getOrCreateLog(db, groupId, userId, date) : findLog(db, groupId, userId, date)
  if (!log || log.status === 'MISSED' || (!isOpen && (date > todayIn(db) || log.status === 'PENDING'))) {
    throw new BackendError('There is no workout on that day to post a picture/video of')
  }
  log.video_posted = posted
  log.updated_at = nowIso(db)
  // PICTURE/VIDEO OFF: awardVideoMonth(db, playerOf(db, groupId, userId), date)
}

/** video_stats(p_today) — verified videos per player. */
export const videoStats = (db: DemoDB, today: E.ISODate): PlayerVideos[] =>
  db.players
    .map(({ group_id, user_id }) => {
      const days = db.logs.filter(
        (l) => l.group_id === group_id && l.user_id === user_id && l.log_date <= E.addDays(today, 1) && E.isSettledStatus(l.status) && l.resolved_via !== 'elsewhere',
      )
      return { group_id, user_id, ...E.videoStats(days.map((l) => ({ date: l.log_date, posted: l.video_posted })), today) }
    })
    .filter((v) => v.verified > 0)

/** set_day_comment(p_group_id, p_date, p_comment) */
export function setDayComment(db: DemoDB, groupId: string, userId: string, date: E.ISODate, text: string) {
  playerOf(db, groupId, userId)
  if (!E.isInChallenge(date)) throw new BackendError('Pick a day in 2027')
  const comment = text.trim()
  if (comment.length > COMMENT_MAX) throw new BackendError('Keep it under ' + COMMENT_MAX + ' characters')
  const log = getOrCreateLog(db, groupId, userId, date)
  log.comment = comment || null
  log.updated_at = nowIso(db)
}

// ---------------------------------------------------------------------------
// Friend groups
// ---------------------------------------------------------------------------

export const inGroup = (db: DemoDB, groupId: string, userId: string) =>
  db.groupMembers.some((m) => m.group_id === groupId && m.user_id === userId)

/** he_shares_group */
export const sharesGroup = (db: DemoDB, a: string, b: string) =>
  a === b || db.groupMembers.some((m) => m.user_id === a && inGroup(db, m.group_id, b))

const isPersonal = (db: DemoDB, groupId: string) => db.groups.some((g) => g.id === groupId && g.personal_of !== null)

const groupCount = (db: DemoDB, userId: string) =>
  db.groupMembers.filter((m) => m.user_id === userId && !isPersonal(db, m.group_id)).length

/** he_in_play: the game of a friend group is played while they are in one, and "Just me" while they are in none. */
const inPlay = (db: DemoDB, p: GroupPlayer) => (p.group_id === GAME) === groupCount(db, p.user_id) > 0

/**
 * he_add_player, he_enter_group — they have just joined (or made) a group. Their game comes along, so another group is never a fresh start: only the first
 * one begins it, on the date they join. If they were in no group meanwhile, the days since are caught up on first (settlePlayer), which can mean
 * they are out. A workout they did in "Just me" today comes along as well.
 */
export function enterGroup(db: DemoDB, groupId: string, userId: string, role: GroupMember['role']) {
  db.groupMembers.push({ group_id: groupId, user_id: userId, role, joined_at: nowIso(db) })
  if (!db.players.some((p) => p.group_id === GAME && p.user_id === userId)) db.players.push(newPlayer(GAME, userId, nowIso(db)))
  settlePlayer(db, playerOf(db, GAME, userId), true, todayIn(db))
  const solo = db.groups.find((x) => x.personal_of === userId)
  if (solo && groupCount(db, userId) === 1) bringWorkout(db, userId, solo.id, GAME)
}

function assertGroupSlot(db: DemoDB, userId: string) {
  if (groupCount(db, userId) >= MAX_GROUPS) throw new BackendError(`You can be in up to ${MAX_GROUPS} groups. Leave one first.`)
}

function groupOf(db: DemoDB, id: string): Group {
  const g = db.groups.find((x) => x.id === id)
  if (!g) throw new BackendError('You are not in this group')
  return g
}

function groupName(raw: string): string {
  const name = raw.trim()
  if (name.length < 1 || name.length > 40) throw new BackendError('Group name must be 1–40 characters')
  return name
}

function ownedGroup(db: DemoDB, callerId: string, groupId: string): Group {
  if (isPersonal(db, groupId) || !db.groupMembers.some((m) => m.group_id === groupId && m.user_id === callerId && m.role === 'owner')) {
    throw new BackendError('Only the group owner can do that')
  }
  return groupOf(db, groupId)
}

function freshInviteCode(db: DemoDB): string {
  for (;;) {
    const code = newInviteCode()
    if (!db.groups.some((g) => g.invite_code === code)) return code
  }
}

export function createGroup(db: DemoDB, callerId: string, name: string, emoji: string): Group {
  const cleanName = groupName(name)
  assertGroupSlot(db, callerId)
  const g: Group = {
    id: uuid(),
    name: cleanName,
    emoji: emoji.trim() || '🏆',
    invite_code: freshInviteCode(db),
    created_by: callerId,
    created_at: nowIso(db),
    personal_of: null,
  }
  db.groups.push(g)
  enterGroup(db, g.id, callerId, 'owner')
  return g
}

/** join_group_by_code — whoever is in a group already, or was in one before, brings their game along (enterGroup). */
export function joinGroupByCode(db: DemoDB, callerId: string, rawCode: string): Group {
  const code = normalizeInviteCode(rawCode)
  const g = db.groups.find((x) => x.invite_code === code)
  if (!g) throw new BackendError('No group found for that invite code')
  if (inGroup(db, g.id, callerId)) return g
  assertGroupSlot(db, callerId)
  notify(db, 'MEMBER_JOINED', g.id, callerId, memberIds(db, g.id, callerId), null)
  enterGroup(db, g.id, callerId, 'member')
  return g
}

/**
 * he_exit_rescues — they left a group, or are out (`left` null): they drop out of every open rescue, on any day, except with a friend they still share
 * another group with.
 */
function exitRescues(db: DemoDB, userId: string, left: string | null) {
  for (const r of db.rescues) {
    if (r.status !== 'OPEN' || !isInvolved(r, userId) || (left && r.group_id !== left)) continue
    const instead = left && sharedGroup(db, r.target_user_id, r.savior_1_id ?? r.target_user_id)
    if (instead && !isPersonal(db, instead)) r.group_id = instead
    else leaveRescue(db, r, userId)
  }
}

/**
 * he_end_membership — their game goes on in the other groups they are in. Whoever is in none after this plays "Just me" again, from today on, and a
 * workout they did today comes along.
 */
function removeMembership(db: DemoDB, groupId: string, userId: string) {
  db.groupMembers = db.groupMembers.filter((m) => !(m.group_id === groupId && m.user_id === userId))
  exitRescues(db, userId, groupId)
  const solo = db.players.find((p) => p.user_id === userId && p.group_id !== GAME) // the sample friends have none
  if (!solo || groupCount(db, userId) > 0) return
  solo.settled_through = E.maxDate(solo.settled_through, E.minDate(E.addDays(todayIn(db), -1), E.CHALLENGE_END))
  addWallet(db, solo, todayIn(db))
  bringWorkout(db, userId, GAME, solo.group_id)
}

/** A day worked out in "Just me": it costs nothing in this game, and earns nothing either. */
function settleElsewhere(db: DemoDB, log: DailyLog) {
  applyTargets(log, E.missionFor(log.log_date, log.day_type))
  Object.assign(log, { status: 'CLEARED', resolved_via: 'elsewhere', skip_planned: false, finished_at: nowIso(db), updated_at: nowIso(db) })
}

/**
 * leave_group — the last owner hands over to the earliest-joined member. When the last one goes the group is gone for everyone: nobody can see it, or join
 * it with its old code.
 */
export function leaveGroup(db: DemoDB, callerId: string, groupId: string) {
  if (!inGroup(db, groupId, callerId) || isPersonal(db, groupId)) throw new BackendError('You are not in this group')
  removeMembership(db, groupId, callerId)
  const left = db.groupMembers.filter((m) => m.group_id === groupId)
  const detail = { name: accountOf(db, callerId).display_name }
  notify(db, 'MEMBER_LEFT', groupId, callerId, memberIds(db, groupId), null, null, detail)
  if (left.length === 0) groupOf(db, groupId).invite_code = `gone-${groupId}`
  else if (!left.some((m) => m.role === 'owner')) {
    const owner = left.reduce((a, b) => (b.joined_at < a.joined_at ? b : a))
    owner.role = 'owner'
    notify(db, 'NEW_OWNER', groupId, callerId, [owner.user_id], null, null, detail)
  }
}

export function renameGroup(db: DemoDB, callerId: string, groupId: string, name: string, emoji: string): Group {
  const g = ownedGroup(db, callerId, groupId)
  g.name = groupName(name)
  g.emoji = emoji.trim() || g.emoji
  return g
}

export function regenerateInviteCode(db: DemoDB, callerId: string, groupId: string): Group {
  const g = ownedGroup(db, callerId, groupId)
  g.invite_code = freshInviteCode(db)
  return g
}

/** remove_group_member — they can't see this group any more, so they are told in their own space. */
export function removeGroupMember(db: DemoDB, callerId: string, groupId: string, userId: string) {
  const { name } = ownedGroup(db, callerId, groupId)
  if (userId === callerId) throw new BackendError('Use Leave group to remove yourself')
  if (!inGroup(db, groupId, userId)) throw new BackendError('That person is not in this group')
  removeMembership(db, groupId, userId)
  notify(db, 'MEMBER_LEFT', groupId, userId, memberIds(db, groupId, callerId), null, null, { name: accountOf(db, userId).display_name })
  const solo = db.groups.find((g) => g.personal_of === userId)
  if (solo) notify(db, 'REMOVED', solo.id, null, [userId], null, null, { name })
}

/** he_require_rescue_mates — savior and target must both be in the rescue's group. */
function assertRescueMates(db: DemoDB, r: RescueRequest, saviorId: string) {
  if (!inGroup(db, r.group_id, saviorId) || !inGroup(db, r.group_id, r.target_user_id)) throw new BackendError('You can only help a friend in the same group')
}

// ---------------------------------------------------------------------------
// Help a Friend
// ---------------------------------------------------------------------------

function rescueOf(db: DemoDB, id: string): RescueRequest {
  const r = db.rescues.find((x) => x.id === id)
  if (!r) throw new BackendError('Rescue not found')
  return r
}

/** he_why_not_free — what keeps someone from helping a friend that day: they do their own workout then too, the Regular one. */
function whyNotFree(db: DemoDB, userId: string, date: E.ISODate): string | null {
  const own = findLog(db, GAME, userId, date)
  if (own && isClosedOut(own.status)) return 'You must do your own workout that day to help a friend'
  if (own?.status === 'PENDING' && own.skip_planned) return 'You have a rest day then. Cancel it before you help a friend'
  if (own?.mode === 'SPECIAL_EVENT') return "You're on the Special Event that day — helping uses the Regular workout"
  const gettingHelp = (r: RescueRequest) => r.target_user_id === userId && r.request_date === date && r.status === 'OPEN' && r.accepted_at !== null
  return db.rescues.some(gettingHelp) ? "You're getting help that day yourself. Cancel that first" : null
}

/** he_saves — how often friends do someone's day in a month, or (`gives`) how often they do a friend's. Help that both have agreed on counts from then on. */
function saves(db: DemoDB, userId: string, date: E.ISODate, gives: boolean, except?: string): number {
  const counts = db.rescues.filter(
    (r) =>
      (gives ? r.savior_1_id : r.target_user_id) === userId &&
      E.yearMonthOf(r.request_date) === E.yearMonthOf(date) &&
      r.id !== except &&
      (r.status === 'COMPLETED' || (r.status === 'OPEN' && r.accepted_at !== null && r.savior_1_id !== null)),
  )
  return new Set(counts.map((r) => `${r.target_user_id}|${r.request_date}`)).size
}

/** he_require_saves — refuse a save too many, for the friend or for the helper (null: nobody yet). */
function requireSaves(db: DemoDB, callerId: string, targetId: string, helperId: string | null, date: E.ISODate, except?: string) {
  const end = ` ${E.MAX_RESCUES_PER_MONTH} times a month, and ${E.MONTH_NAMES[E.parseISODate(date).monthIndex]} is used up (help that is planned counts too)`
  const nameOr = (id: string, me: string, rest: string) => (id === callerId ? me : `${accountOf(db, id).display_name} ${rest}`)
  if (saves(db, targetId, date, false, except) >= E.MAX_RESCUES_PER_MONTH) {
    throw new BackendError(nameOr(targetId, 'Friends can only save you', 'can only be saved') + end)
  }
  if (helperId && saves(db, helperId, date, true, except) >= E.MAX_RESCUES_PER_MONTH) {
    throw new BackendError(nameOr(helperId, 'You can only save a friend', 'can only save a friend') + end)
  }
}

/** he_open_rescue — refuse a settled day, and return the open request for it, if any. */
function openRescueOn(db: DemoDB, groupId: string, targetId: string, date: E.ISODate, callerId: string): RescueRequest | undefined {
  const log = getOrCreateLog(db, groupId, targetId, date)
  if (log.status !== 'PENDING') {
    const whose = targetId === callerId ? 'Your day is' : `${accountOf(db, targetId).display_name}'s day is`
    throw new BackendError(`${whose} already ${STATUS_WORDS[log.status]}`)
  }
  return db.rescues.find((r) => r.target_user_id === targetId && r.request_date === date && r.status === 'OPEN')
}

function addRescue(db: DemoDB, groupId: string, targetId: string, date: E.ISODate, acceptedAt: string | null): RescueRequest {
  const r: RescueRequest = {
    id: uuid(),
    group_id: groupId,
    request_date: date,
    target_user_id: targetId,
    status: 'OPEN',
    savior_1_id: null,
    savior_1_share_units: 0,
    fb_story_posted: false,
    ig_story_posted: false,
    created_at: nowIso(db),
    accepted_at: acceptedAt,
    declined_at: null,
    late: false,
    completed_at: null,
  }
  db.rescues.push(r)
  return r
}

/**
 * request_rescue(p_date, p_group_id) — ask for help with your own day, however many skips you have left.
 * Asking is a yes to whoever takes it, and to a friend whose offer was still waiting for one.
 */
export function requestRescue(db: DemoDB, callerId: string, date: E.ISODate, groupId: string): string {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to ask for help in')
  assertActive(db, playerOf(db, groupId, callerId))
  if (isHelping(db, callerId, date)) throw new BackendError("You're helping a friend that day. Step out of that first")
  const existing = openRescueOn(db, groupId, callerId, date, callerId)
  if (existing) {
    if (!existing.accepted_at) answerHelp(db, callerId, existing.id, true)
    return existing.id
  }
  requireSaves(db, callerId, callerId, null, date)
  const r = addRescue(db, groupId, callerId, date, nowIso(db))
  notify(db, 'HELP_ASKED', null, callerId, mateIds(db, callerId, false), date, r.id)
  return r.id
}

/**
 * offer_help(p_target_user_id, p_date, p_group_id) — offer to do all of a friend's workout that day. There is one helper. They have to say yes, unless they
 * asked for help themselves.
 */
export function offerHelp(db: DemoDB, callerId: string, targetId: string, date: E.ISODate, groupId: string): RescueRequest {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to help in')
  assertActive(db, playerOf(db, groupId, callerId))
  if (targetId === callerId) throw new BackendError("You can't carry yourself")
  if (!inGroup(db, groupId, targetId)) throw new BackendError('That friend is not in this group')
  assertActive(db, playerOf(db, groupId, targetId))
  const { display_name: name } = accountOf(db, targetId)

  const why = whyNotFree(db, callerId, date)
  if (why) throw new BackendError(why)
  if (isHelping(db, targetId, date)) throw new BackendError(`${name} is helping a friend that day`)

  const open = openRescueOn(db, groupId, targetId, date, callerId)
  if (open?.savior_1_id === callerId) return open
  if (open?.savior_1_id) throw new BackendError(`Someone else is already helping ${name} that day`)
  requireSaves(db, callerId, targetId, callerId, date, open?.id)
  // This takes the place of an offer of yours they said no to.
  for (const old of db.rescues) if (old.target_user_id === targetId && old.request_date === date && old.savior_1_id === callerId) old.declined_at = null
  const r = open ?? addRescue(db, groupId, targetId, date, null)
  Object.assign(r, { group_id: groupId, savior_1_id: callerId, savior_1_share_units: E.loadFor(date) })
  notify(db, r.accepted_at ? 'HELP_JOINED' : 'HELP_OFFER', groupId, callerId, [targetId], date, r.id)
  return r
}

/**
 * answer_help(p_request_id, p_accept) — "Will you accept?" Yes or no, and they can change that either way
 * until the workout is done or the day is over. A no sets the helper free, so a yes after it only works while they still are.
 */
export function answerHelp(db: DemoDB, callerId: string, requestId: string, accept: boolean) {
  const r = rescueOf(db, requestId)
  const { group_id: groupId, request_date: date, savior_1_id: helper } = r
  const saidNo = r.status === 'CANCELLED' && r.declined_at !== null
  if (r.late || (r.status !== 'OPEN' && !saidNo)) throw new BackendError('This offer is closed')
  if (r.target_user_id !== callerId) throw new BackendError('Only the friend being helped can answer')
  if (!accept) {
    if (saidNo) return
    const kind = r.accepted_at ? 'HELP_CANCELLED' : 'HELP_DECLINED'
    r.status = 'CANCELLED'
    r.accepted_at = null
    // With no helper there is no yes to come back to: they can ask again.
    r.declined_at = helper ? nowIso(db) : null
    notify(db, kind, groupId, callerId, [helper], date, r.id)
    return
  }
  if (r.status === 'OPEN' && r.accepted_at) return
  assertActive(db, playerOf(db, groupId, callerId))
  if (isHelping(db, callerId, date)) throw new BackendError("You're helping a friend that day. Step out of that first")
  if (saidNo) {
    if (openRescueOn(db, groupId, callerId, date, callerId)) throw new BackendError('There is other help for that day already. Say no to that first')
    if (!helper || !inGroup(db, groupId, helper) || E.isOut(playerOf(db, groupId, helper).status) || whyNotFree(db, helper, date)) {
      throw new BackendError(`${helper ? accountOf(db, helper).display_name : 'Your friend'} can't help that day any more. You can still ask your friends for help`)
    }
  }
  requireSaves(db, callerId, callerId, helper, date, r.id)
  Object.assign(r, { status: 'OPEN', accepted_at: nowIso(db), declined_at: null })
  notify(db, 'HELP_ACCEPTED', groupId, callerId, [helper], date, r.id)
}

/**
 * he_leave_rescue — without the friend (out of the game, or gone from the group) it is off. Without the helper, an offer is simply taken back, but a friend
 * who said yes still needs someone: their request stays open for others to take, or for the same helper to come back to.
 */
function leaveRescue(db: DemoDB, r: RescueRequest, userId: string) {
  if (userId === r.target_user_id) {
    r.status = 'CANCELLED'
    notify(db, 'HELP_CANCELLED', r.group_id, userId, [r.savior_1_id], r.request_date, r.id)
    return
  }
  r.savior_1_id = null
  r.savior_1_share_units = 0
  if (r.accepted_at) notify(db, 'HELP_LEFT', r.group_id, userId, [r.target_user_id], r.request_date, r.id)
  else r.status = 'CANCELLED'
}

/** cancel_rescue — the friend being helped says no after all, or the helper steps out. */
export function cancelRescue(db: DemoDB, callerId: string, requestId: string) {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN') throw new BackendError('This request for help is closed')
  assertParticipant(r, callerId)
  if (callerId === r.target_user_id) answerHelp(db, callerId, requestId, false)
  else leaveRescue(db, r, callerId)
}

function assertCanCarry(db: DemoDB, saviorId: string, date: E.ISODate) {
  const p = accountOf(db, saviorId)
  const own = findLog(db, GAME, saviorId, date)
  const you = p.id === 'me'
  if (own && isClosedOut(own.status)) {
    throw new BackendError(you ? 'You must do your own workout today to carry a friend' : `${p.display_name} didn't work out today`)
  }
  if (own?.mode === 'SPECIAL_EVENT') {
    throw new BackendError(
      you ? "You're on the Special Event today — helping uses the Regular workout" : `${p.display_name} is on the Special Event today`,
    )
  }
}

/** he_require_carry — the helper's own workout is done, with this load on top, and whatever else they promised that day. */
function requireCarry(db: DemoDB, saviorId: string, r: RescueRequest) {
  const p = accountOf(db, saviorId)
  assertRescueMates(db, r, saviorId)
  assertActive(db, playerOf(db, r.group_id, saviorId))
  assertCanCarry(db, saviorId, r.request_date)
  const log = getOrCreateLog(db, r.group_id, saviorId, r.request_date)
  const others = log.rescue_carry_units + reservedLoad(db, saviorId, r.request_date, r.id)
  // Below 0 when their own 1× isn't done yet: that is part of what's still missing.
  const missing = E.loadUnits(r.savior_1_share_units) - E.carryCapacity(logMission(log), logUnits(log), others)
  if (missing > 0) {
    const who = p.id === 'me' ? 'You need' : `${p.display_name} needs`
    throw new BackendError(`${who} ${E.formatUnits(log.day_type, missing)} more to carry this load`)
  }
  if (log.status === 'PENDING') throw new BackendError(p.id === 'me' ? 'Finish your own workout first' : `${p.display_name} hasn't finished their workout yet`)
}

/** Saved players get SAVED on the Regular track — never the +3 Special Event bonus. */
function markSaved(db: DemoDB, r: RescueRequest) {
  const target = getOrCreateLog(db, r.group_id, r.target_user_id, r.request_date)
  if (target.status !== 'PENDING') throw new BackendError('Target day is already settled')
  applyTargets(target, E.missionFor(r.request_date, target.day_type))
  target.status = 'SAVED'
  target.resolved_via = 'rescue'
  target.finished_at = nowIso(db)
  target.updated_at = nowIso(db)
}

function assertParticipant(r: RescueRequest, callerId: string) {
  if (!isInvolved(r, callerId)) throw new BackendError('You are not part of this')
}

function assertAccepted(r: RescueRequest) {
  if (!r.accepted_at) throw new BackendError("Your friend hasn't accepted yet")
}

/** he_reward_help — a friend's day is done, that day or the day after: the helper gets their reward (rescueBonusOf), and it counts for the month of both. */
function rewardHelp(db: DemoDB, r: RescueRequest, helper: string) {
  const { request_date: date, target_user_id: friend } = r
  r.status = 'COMPLETED'
  r.completed_at = nowIso(db)
  const p = playerOf(db, GAME, helper)
  p.banked_skips += E.rescueBonusOf(date)
  addTx(db, p, date, 'BANKED', E.rescueBonusOf(date), 'RESCUE_SOLO', r.id)
  countSaves(db, friend, date)
  countSaves(db, helper, date)
}

/** he_count_saves — how many of those are done, on someone's wallet of that month. Whoever wasn't in the game yet then gets one without skips. */
function countSaves(db: DemoDB, userId: string, date: E.ISODate) {
  const p = playerOf(db, GAME, userId)
  const ym = E.yearMonthOf(date)
  const w = walletIn(db, p, ym) ?? pushWallet(db, p, ym, { expiring_skips_left: 0, banked_granted: false })
  const done = db.rescues.filter((r) => r.status === 'COMPLETED' && E.yearMonthOf(r.request_date) === ym)
  w.rescues_received = done.filter((r) => r.target_user_id === userId).length
  w.rescues_given = done.filter((r) => r.savior_1_id === userId).length
}

/**
 * he_finish_help — the friend's day is saved, and the load is part of what the helper did that day. Whoever didn't tap it is told. `by` null: nobody did, the
 * day just closed.
 */
function finishHelp(db: DemoDB, r: RescueRequest, helper: string, by: string | null) {
  const { group_id: g, target_user_id: friend, request_date: date } = r
  markSaved(db, r)
  const log = getOrCreateLog(db, GAME, helper, date)
  log.rescue_carry_units += r.savior_1_share_units
  log.updated_at = nowIso(db)
  rewardHelp(db, r, helper)
  if (by !== helper) notify(db, 'HELP_SKIP', g, friend, [helper], date, r.id)
  if (by !== friend) notify(db, 'HELP_DONE', g, helper, [friend], date, r.id)
}

/** complete_rescue_solo — the helper did their own 1× and the friend's, on the day itself: +1 reserved, or +2 for a Boss Day. */
export function completeRescueSolo(db: DemoDB, callerId: string, requestId: string): ActionResult {
  const r = rescueOf(db, requestId)
  const helper = r.savior_1_id
  if (r.status !== 'OPEN' || !helper) throw new BackendError('Nobody has offered to help yet')
  assertParticipant(r, callerId)
  assertAccepted(r)
  requireCarry(db, helper, r)
  finishHelp(db, r, helper, callerId)
  return { message: `You helped a friend! ${E.rescueRewardText(r.request_date)}` }
}

export function confirmThankYou(db: DemoDB, callerId: string, requestId: string, fb: boolean, ig: boolean, allowProxy = false) {
  const r = rescueOf(db, requestId)
  if (r.target_user_id !== callerId && !allowProxy) throw new BackendError('Only the helped friend confirms the thank-you')
  if (r.status !== 'COMPLETED') throw new BackendError('Not completed yet')
  r.fb_story_posted = fb
  r.ig_story_posted = ig
  // The helper is told once, when both are up.
  if (fb && ig && !db.notifications.some((n) => n.request_id === r.id && n.kind === 'THANK_YOU')) {
    notify(db, 'THANK_YOU', r.group_id, r.target_user_id, [r.savior_1_id], r.request_date, r.id)
  }
}

export function markNotificationsRead(db: DemoDB, userId: string, upToId: number) {
  for (const n of db.notifications) if (n.user_id === userId && n.id <= upToId) n.read_at ??= nowIso(db)
}

// ---------------------------------------------------------------------------
// Closing days. Everything here goes by the date alone, so it makes no difference when it runs, or how many days at once.
// ---------------------------------------------------------------------------

function pushWallet(db: DemoDB, p: GroupPlayer, ym: string, skips: Pick<MonthlyWallet, 'expiring_skips_left' | 'banked_granted'>): MonthlyWallet {
  const w: MonthlyWallet = {
    group_id: p.group_id,
    user_id: p.user_id,
    year_month: ym,
    ...skips,
    grace_used: false,
    rescues_received: 0,
    rescues_given: 0,
    created_at: nowIso(db),
  }
  db.wallets.push(w)
  return w
}

/**
 * he_add_wallet — the skips of the month `day` is in, once: 4 expiring (fewer for who joins it for the first time that month),
 * + 1 reserved for whoever is in a group from its 1st on.
 */
function addWallet(db: DemoDB, p: GroupPlayer, day: E.ISODate) {
  const ym = E.yearMonthOf(day)
  if (!E.isInChallenge(day) || walletIn(db, p, ym)) return
  const since = joinedAt(db, p)
  const full = !!since && E.isFullMonth(E.firstDay(Date.parse(since)), day)
  const expiring = E.expiringSkipsFor(firstDayOf(p), day)
  pushWallet(db, p, ym, { expiring_skips_left: expiring, banked_granted: full })
  addTx(db, p, `${ym}-01`, 'EXPIRING', expiring, 'MONTHLY_EXPIRING')
  if (full) {
    p.banked_skips += E.BANKED_SKIPS_PER_MONTH
    addTx(db, p, `${ym}-01`, 'BANKED', E.BANKED_SKIPS_PER_MONTH, 'MONTHLY_BANKED')
  }
  if (!E.isSeptGiftDay(`${ym}-01`)) return
  p.banked_skips += E.SEPT_GIFT_SKIPS
  addTx(db, p, `${ym}-01`, 'BANKED', E.SEPT_GIFT_SKIPS, 'SEPT_MIDWAY_GIFT')
}

const restsOf = (db: DemoDB, p: GroupPlayer) => plannedRests(db.logs.filter((l) => l.group_id === p.group_id), p.user_id)

/** Since when they have been playing this game without a break: in one group or another, or in "Just me". */
const joinedAt = (db: DemoDB, p: GroupPlayer): string | undefined =>
  db.groupMembers
    .filter((m) => m.user_id === p.user_id && gameIn(db, m.group_id) === p.group_id)
    .map((m) => m.joined_at)
    .sort()[0]

function memberSince(db: DemoDB, p: GroupPlayer): E.ISODate {
  const joined = joinedAt(db, p)
  return joined ? E.getEffectiveToday(Date.parse(joined)) : todayIn(db)
}

/** he_held_skips — what rest days scheduled from `from` on have set aside. */
const heldSkips = (db: DemoDB, p: GroupPlayer, from: E.ISODate) =>
  heldFor(restsOf(db, p), walletsOf(db, p), p.banked_skips, from, memberSince(db, p)).filter((x) => x.affordable)

/** he_free_skips — what can pay for a day when it closes, without what later rest days have set aside. */
export const freeSkips = (db: DemoDB, p: GroupPlayer, date: E.ISODate): number =>
  freeAtClose(restsOf(db, p), walletsOf(db, p), p.banked_skips, date, memberSince(db, p))

/** he_skip_funds — what can pay for a day that is over, by hand: the expiring skips of its own month, then reserved ones in hand. */
const fundsToPay = (db: DemoDB, p: GroupPlayer, date: E.ISODate): E.MissedFunds =>
  E.fundsForMissed({
    missed: date,
    reserved: E.bankedOn(todayIn(db), p.banked_skips, walletsOf(db, p)),
    expiringLeft: walletIn(db, p, E.yearMonthOf(date))?.expiring_skips_left ?? 0,
    scheduled: heldSkips(db, p, todayIn(db)),
  })

/** Missed days someone still has to sort out, oldest first. */
const owedLogs = (db: DemoDB, p: GroupPlayer) =>
  db.logs
    .filter((l) => sameGame(p)(l) && l.status === 'MISSED' && p.grace_start_date !== null && l.log_date >= E.addDays(p.grace_start_date, -1))
    .sort((a, b) => a.log_date.localeCompare(b.log_date))

/** he_back_if_clear — every missed day is sorted out: back in the game. Their grace of that month stays used. */
function backIfClear(db: DemoDB, p: GroupPlayer) {
  if (E.owesDays(p.status) && owedLogs(db, p).length === 0) Object.assign(p, { ...NO_GRACE, status: 'ACTIVE' })
}

/** he_miss_day — a day closed with neither a workout nor the skips for it. "Just me" has nobody to buy food for. */
function missDay(db: DemoDB, p: GroupPlayer, log: DailyLog) {
  log.status = 'MISSED'
  log.updated_at = nowIso(db)
  if (p.group_id !== GAME || p.status === 'GRACE') return
  const ym = E.yearMonthOf(log.log_date)
  // There is a wallet, except for a month they were away for.
  const w = walletIn(db, p, ym) ?? pushWallet(db, p, ym, { expiring_skips_left: 0, banked_granted: false })
  const { status, start, deadline } = E.missedWindow(log.log_date, w.grace_used)
  w.grace_used = true
  Object.assign(p, { status, grace_start_date: start, grace_deadline_date: deadline, grace_month: status === 'GRACE' ? ym : null })
  notify(db, status === 'GRACE' ? 'GRACE_STARTED' : 'LAST_CHANCE', null, null, [p.user_id], log.log_date, null, { deadline })
}

/** he_end_grace — the cutoff for missed days, 4:00 AM on `at`: skips pay for all of them (planOwed), or they are out. */
function endGrace(db: DemoDB, p: GroupPlayer, at: E.ISODate) {
  const { group_id: g, user_id: u } = p
  const owed = owedLogs(db, p)
  const plan = E.planOwed({
    owed: owed.map((l) => l.log_date),
    at,
    reserved: E.bankedOn(at, p.banked_skips, walletsOf(db, p)),
    expiringLeft: (ym) => walletIn(db, p, ym)?.expiring_skips_left ?? 0,
    scheduled: heldSkips(db, p, E.addDays(at, -1)),
  })
  if (!plan) {
    const days = owed.map((l) => E.formatShortDate(l.log_date)).join(', ')
    const why = p.status === 'GRACE' ? 'and the 3 grace days ran out' : 'with no grace period left that month, and nobody saved it'
    return eliminate(db, p, at, E.closesAt(E.addDays(at, -1)), `Missed ${days} ${why} — owes libre food 🍕`)
  }
  for (const log of owed) {
    const credits = plan.filter((c) => c.missed === log.log_date)
    const sources = E.pulledDays(credits)
    const used = (bucket: E.SkipBucket) => credits.filter((c) => c.bucket === bucket).length
    for (const bucket of ['EXPIRING', 'BANKED'] as const) {
      for (const source of [null, ...sources]) {
        const n = credits.filter((c) => c.bucket === bucket && c.source === source).length
        const w = walletIn(db, p, E.yearMonthOf(log.log_date))
        if (bucket === 'BANKED') p.banked_skips -= n
        else if (w) w.expiring_skips_left -= n
        const reason = source ? 'SKIP_PULLED' : E.skipCostOf(log.log_date) > 1 ? 'SKIP_BOSS_DAY_AUTO' : 'SKIP_DAY_AUTO'
        addTx(db, p, log.log_date, bucket, -n, reason, null, source)
      }
    }
    for (const source of sources) {
      // The rest day is off: it is a normal workout day again.
      const rest = getOrCreateLog(db, g, u, source)
      rest.skip_planned = false
      rest.pulled_for ??= log.log_date
      rest.updated_at = nowIso(db)
    }
    const spent = { expiring: used('EXPIRING'), reserved: used('BANKED') }
    settleAsSkip(db, log, sources.length > 0 ? 'pulled_scheduled_skip' : 'missed_skip', spent)
    // PICTURE/VIDEO OFF: awardVideoMonth(db, p, log.log_date)
    notify(db, 'SKIP_PULLED', null, null, [u], log.log_date, null, sources.length > 0 ? { ...spent, sources } : spent)
  }
  backIfClear(db, p)
}

/**
 * he_award_perfect_month — +1 reserved skip for someone who did all workouts of a month themselves, logged late or not. Once,
 * through the ledger, and never for the month they joined in. Undoing one of its workouts takes it back.
 */
function awardPerfectMonth(db: DemoDB, p: GroupPlayer, last: E.ISODate) {
  const paid = bonusPaid(db, p, last, 'PERFECT_MONTH')
  if (!E.isFullMonth(firstDayOf(p), last) || paid) return
  if (!E.isPerfectMonth(last, (d) => E.isOwnWorkout(findLog(db, p.group_id, p.user_id, d)))) return
  p.banked_skips += E.PERFECT_MONTH_BONUS
  addTx(db, p, last, 'BANKED', E.PERFECT_MONTH_BONUS, 'PERFECT_MONTH')
  if (paid === null) notify(db, 'PERFECT_MONTH', null, p.user_id, mateIds(db, p.user_id, true), last)
}

// PICTURE/VIDEO OFF
// /**
//  * he_award_video_month — +1 reserved skip for a group chat video of every day of the month `date` is in, skips and all. It is
//  * called when a month has closed, and when a day of it gets its video or is sorted out after that. Once, through the ledger, and
//  * never for the month they joined in.
//  */
// function awardVideoMonth(db: DemoDB, p: GroupPlayer, date: E.ISODate) {
//   const days = E.monthDates(date)
//   const last = days[days.length - 1]
//   if (p.settled_through < last || p.group_id !== GAME || !E.isFullMonth(firstDayOf(p), last)) return
//   if (bonusPaid(db, p, last, 'VIDEO_MONTH') || !days.every((d) => E.hasVideo(findLog(db, p.group_id, p.user_id, d)))) return
//   p.banked_skips += E.VIDEO_MONTH_BONUS
//   addTx(db, p, last, 'BANKED', E.VIDEO_MONTH_BONUS, 'VIDEO_MONTH')
//   notify(db, 'VIDEO_MONTH', null, p.user_id, mateIds(db, p.user_id, true), last)
// }

/** he_count_workout — a day from while they were in no group counts as worked out if they did it in "Just me" (see settlePlayer). */
function countWorkout(db: DemoDB, p: GroupPlayer, day: E.ISODate) {
  const log = getOrCreateLog(db, p.group_id, p.user_id, day)
  const solo = db.logs.some((l) => l.user_id === p.user_id && l.log_date === day && l.group_id !== p.group_id && E.isWorkoutDone(l.status))
  if (log.status === 'PENDING' && solo) settleElsewhere(db, log)
}

/** he_has_carried — the helper's workout of a day that is over had this load on top. What else they promised doesn't matter any more. */
function hasCarried(db: DemoDB, helper: string, r: RescueRequest): boolean {
  const log = findLog(db, GAME, helper, r.request_date)
  return log?.status === 'CLEARED' && log.mode === 'REGULAR' && logUnits(log) >= E.finishNeed(logMission(log), log.rescue_carry_units + r.savior_1_share_units)
}

/**
 * he_close_help — help for days that are over, before those close for anyone. What was agreed on counts by itself once the
 * helper did the load, so nobody has to remember to say so. Whatever else is still open is off, and both sides are told.
 */
function closeHelp(db: DemoDB, morning: E.ISODate) {
  const over = db.rescues
    .filter((r) => r.status === 'OPEN' && r.request_date < morning)
    .sort((a, b) => a.request_date.localeCompare(b.request_date) || (a.accepted_at ?? '~').localeCompare(b.accepted_at ?? '~') || a.id.localeCompare(b.id))
  for (const r of over) {
    const { group_id: g, target_user_id: friend, request_date: date, savior_1_id: helper } = r
    const agreed = r.accepted_at !== null && helper
    if (agreed && hasCarried(db, helper, r) && findLog(db, GAME, friend, date)?.status === 'PENDING') {
      finishHelp(db, r, helper, null)
      continue
    }
    r.status = 'CANCELLED'
    notify(db, 'HELP_EXPIRED', g, friend, [helper], date, r.id)
    if (agreed) notify(db, 'HELP_FAILED', g, helper, [friend], date, r.id)
  }
}

/**
 * he_settle_player — close someone's days before `today`, each the way it was at its own 4:00 AM: worked out; then
 * the cutoff of days they missed before; a scheduled rest; free skips; or MISSED.
 * `away`: they were in no group until now. The clock never stopped. A day they worked out in "Just me" costs nothing
 * here, but earns nothing either; and months they were away for bring no skips.
 */
export function settlePlayer(db: DemoDB, p: GroupPlayer, away: boolean, today: E.ISODate) {
  if (today < E.CHALLENGE_START || E.isOut(p.status)) return
  let day = E.addDays(p.settled_through, 1)
  if (!away) addWallet(db, p, day)
  for (; day < today && day <= E.CHALLENGE_END && !E.isOut(p.status); day = E.addDays(day, 1)) {
    const next = E.addDays(day, 1)
    if (!away || E.yearMonthOf(next) === E.yearMonthOf(today)) addWallet(db, p, next)
    if (away) countWorkout(db, p, day)

    if (p.grace_deadline_date && p.grace_deadline_date <= next) endGrace(db, p, next)

    const log = getOrCreateLog(db, p.group_id, p.user_id, day)
    if (log.status === 'PENDING') closeUnfinished(db, p, log)
    if (next.endsWith('-01')) awardPerfectMonth(db, p, day)
    p.settled_through = day
    // PICTURE/VIDEO OFF: if (next.endsWith('-01')) awardVideoMonth(db, p, day)
  }
  if (E.isOut(p.status)) return
  // After Dec 31 no more days close, but a cutoff can still be ahead.
  if (p.grace_deadline_date && p.grace_deadline_date <= today) endGrace(db, p, p.grace_deadline_date)
  addWallet(db, p, today)
}

/** The last part of a closing day: nobody worked out. */
function closeUnfinished(db: DemoDB, p: GroupPlayer, log: DailyLog) {
  const { group_id: g, user_id: u } = p
  const day = log.log_date
  if (E.isOut(p.status)) {
    log.status = 'MISSED'
    log.updated_at = nowIso(db)
  } else if (log.skip_planned && E.canAffordSkip(day, walletState(db, g, u, day))) {
    spendSkip(db, p, day, 'skip')
  } else if (freeSkips(db, p, day) >= E.skipCostOf(day)) {
    const plan = spendSkip(db, p, day, 'auto_skip')
    notify(db, 'AUTO_SKIP', null, null, [u], day, null, { expiring: plan.fromExpiring, reserved: plan.fromBanked })
  } else missDay(db, p, log)
}

/** he_due_players — whose days have to be closed now, or who has no skips yet for this month. Only games that count. */
const isDue = (db: DemoDB, p: GroupPlayer, today: E.ISODate) =>
  !E.isOut(p.status) &&
  (p.settled_through < E.minDate(E.addDays(today, -1), E.CHALLENGE_END) ||
    (p.grace_deadline_date !== null && p.grace_deadline_date <= today) ||
    (E.isInChallenge(today) && !walletIn(db, p, E.yearMonthOf(today)))) &&
  inPlay(db, p)

/**
 * he_catch_up — close what is over, for everyone. It goes morning by morning, as if the app had been opened on each: people help each
 * other, so all of them have to be at the same day.
 */
export function catchUp(db: DemoDB) {
  const today = todayIn(db)
  if (today < E.CHALLENGE_START) return
  const due = db.players
    .filter((p) => isDue(db, p, today))
    .sort((a, b) => a.group_id.localeCompare(b.group_id) || a.user_id.localeCompare(b.user_id))
    .map((p) => ({ p, from: E.minDate(E.addDays(p.settled_through, 2), today) }))
  if (due.length === 0) return
  for (let morning = due.map((x) => x.from).reduce(E.minDate); morning <= today; morning = E.addDays(morning, 1)) {
    closeHelp(db, morning)
    for (const { p, from } of due) if (morning >= from) settlePlayer(db, p, false, morning)
  }
}

/**
 * self_clear_grace_day(p_group_id, p_date, p_note, p_proof_posted) — they did the workout, it just wasn't logged by 4:00 AM. For
 * a missed day in the grace period, and for one that a skip covers for now: that skip comes back. It takes a note, or a comment
 * that is on that day already. PICTURE/VIDEO OFF: or a tick that the proof is in the group chat (proofPosted).
 */
export function selfClearGraceDay(db: DemoDB, groupId: string, userId: string, date: E.ISODate, rawNote: string) {
  const p = playerOf(db, groupId, userId)
  const day = findLog(db, groupId, userId, date)
  const covered = isOpenLate(day, todayIn(db)) ? day : null
  if (!covered && p.status === 'LAST_CHANCE') throw new BackendError('That month has no grace period left: only a skip or a friend can still save this day')
  assertActive(db, p)
  const note = rawNote.trim()
  // PICTURE/VIDEO OFF: if (!proofPosted && …
  if (!E.explainsLate(note, day?.comment)) {
    throw new BackendError(`Write a short note (at least ${E.GRACE_NOTE_MIN} characters)`)
  }
  const log = covered ?? owedLogs(db, p).find((l) => l.log_date === date)
  if (!log) throw new BackendError("That day doesn't need clearing")
  if (covered) {
    const w = walletIn(db, p, E.yearMonthOf(date))
    if (w) w.expiring_skips_left += log.expiring_skips_used
    p.banked_skips += log.banked_skips_used
    addTx(db, p, date, 'EXPIRING', log.expiring_skips_used, 'SKIP_RETURNED')
    addTx(db, p, date, 'BANKED', log.banked_skips_used, 'SKIP_RETURNED')
  }
  applyTargets(log, E.missionFor(date, log.day_type))
  Object.assign(log, {
    status: 'CLEARED',
    resolved_via: 'grace_self',
    expiring_skips_used: 0,
    banked_skips_used: 0,
    grace_note: note.slice(0, 280) || null,
    // PICTURE/VIDEO OFF: video_posted: log.video_posted || proofPosted,
    finished_at: nowIso(db),
    updated_at: nowIso(db),
  })
  closeOwnRequest(db, userId, date)
  backIfClear(db, p)
  // The month may have closed without its perfect-month bonus, just because of this day.
  const last = E.monthDates(date).at(-1)!
  if (p.settled_through >= last) awardPerfectMonth(db, p, last)
  // PICTURE/VIDEO OFF: awardVideoMonth(db, p, date)
}

/** keep_auto_skip(p_group_id, p_date) — they rested that day, so the skip that covers it for now is spent. */
export function keepAutoSkip(db: DemoDB, groupId: string, userId: string, date: E.ISODate) {
  assertActive(db, playerOf(db, groupId, userId))
  const log = findLog(db, groupId, userId, date)
  if (!log || !isOpenLate(log, todayIn(db))) throw new BackendError('That day is settled already')
  log.resolved_via = 'skip'
  log.updated_at = nowIso(db)
}

/**
 * pay_missed_day(p_group_id, p_date, p_cancel) — a skip for a missed day, before its cutoff: free ones, and those of the
 * scheduled rest days in `cancel`, which are normal workout days again.
 */
export function payMissedDay(db: DemoDB, groupId: string, userId: string, date: E.ISODate, cancel: readonly E.ISODate[]) {
  const p = playerOf(db, groupId, userId)
  assertActive(db, p)
  const log = owedLogs(db, p).find((l) => l.log_date === date)
  if (!log) throw new BackendError("That day doesn't need a skip any more")
  const today = todayIn(db)
  const rests = cancel.map((d) => findLog(db, groupId, userId, d))
  if (!rests.every((l) => l?.status === 'PENDING' && l.skip_planned && l.log_date >= today)) {
    throw new BackendError("One of those rest days isn't scheduled any more")
  }
  const w = walletIn(db, p, E.yearMonthOf(date))
  const plan = E.payForMissed(fundsToPay(db, p, date), cancel)
  if (!plan.affordable) throw new BackendError(`You're ${plan.short} skip${plan.short === 1 ? '' : 's'} short for that day`)
  if (w) w.expiring_skips_left -= plan.fromExpiring
  p.banked_skips -= plan.fromBanked
  const reason = E.skipCostOf(date) > 1 ? 'SKIP_BOSS_DAY' : 'SKIP_DAY'
  addTx(db, p, date, 'EXPIRING', -plan.fromExpiring, reason)
  addTx(db, p, date, 'BANKED', -plan.fromBanked, reason)
  for (const rest of rests) if (rest) Object.assign(rest, { skip_planned: false, updated_at: nowIso(db) })
  settleAsSkip(db, log, 'missed_skip', { expiring: plan.fromExpiring, reserved: plan.fromBanked })
  closeOwnRequest(db, userId, date)
  backIfClear(db, p)
  // PICTURE/VIDEO OFF: awardVideoMonth(db, p, date)
}

/** ask_to_save(p_group_id, p_date) — ask my friends to save the day I missed yesterday. The bell rings once for everyone in my groups. */
export function askToSave(db: DemoDB, groupId: string, userId: string, date: E.ISODate) {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to ask for help in')
  const p = playerOf(db, groupId, userId)
  assertActive(db, p)
  const log = owedLogs(db, p).find((l) => l.log_date === date)
  if (!log || date !== E.addDays(todayIn(db), -1)) throw new BackendError('A missed day can only be saved on the day after it, until 4:00 AM')
  requireSaves(db, userId, userId, null, date)
  if (log.save_asked_at) return
  log.save_asked_at = nowIso(db)
  log.updated_at = nowIso(db)
  notify(db, 'HELP_ASKED', null, userId, mateIds(db, userId, false), date)
}

/** rescue_missed_day(p_group_id, p_target_user_id, p_date) — a friend's missed day, on the day after it. Calling this says I did it. */
export function rescueMissedDay(db: DemoDB, callerId: string, groupId: string, targetId: string, date: E.ISODate): RescueRequest {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to help in')
  assertActive(db, playerOf(db, groupId, callerId))
  if (targetId === callerId) throw new BackendError("You can't save yourself")
  if (!inGroup(db, groupId, targetId)) throw new BackendError('That friend is not in this group')
  const target = playerOf(db, groupId, targetId)
  assertActive(db, target)
  const today = todayIn(db)
  if (date !== E.addDays(today, -1)) throw new BackendError('A missed day can only be saved on the day after it, until 4:00 AM')
  const log = findLog(db, groupId, targetId, date)
  if (log?.status !== 'MISSED' || target.status === 'ACTIVE') throw new BackendError(`${accountOf(db, targetId).display_name} doesn't need saving for that day`)
  requireSaves(db, callerId, targetId, callerId, date)
  if (E.isInChallenge(today) && !E.isWorkoutDone(findLog(db, groupId, callerId, today)?.status)) {
    throw new BackendError('Finish your own workout of today first')
  }

  const r = addRescue(db, groupId, targetId, date, nowIso(db))
  Object.assign(r, { late: true, savior_1_id: callerId, savior_1_share_units: E.loadFor(date) })
  applyTargets(log, E.missionFor(date, log.day_type))
  Object.assign(log, { status: 'SAVED', resolved_via: 'rescue', finished_at: nowIso(db), updated_at: nowIso(db) })
  rewardHelp(db, r, callerId)
  notify(db, 'RESCUED', groupId, callerId, [targetId], date, r.id)
  backIfClear(db, target)
  // PICTURE/VIDEO OFF: awardVideoMonth(db, target, date)
  return r
}

/**
 * reinstate_member(p_group_id, p_target_user_id) — the owner of one of their groups brings back someone who is out (or themself), in all their groups, with a
 * Revived badge for good and the skips they had left.
 */
export function reinstateMember(db: DemoDB, callerId: string, groupId: string, userId: string) {
  ownedGroup(db, callerId, groupId)
  if (!inGroup(db, groupId, userId)) throw new BackendError('That person is not in this group')
  const p = playerOf(db, groupId, userId)
  if (!E.isOut(p.status)) throw new BackendError('They are not eliminated')
  const today = todayIn(db)
  Object.assign(p, {
    ...NO_GRACE,
    status: 'ACTIVE',
    eliminated_date: null,
    eliminated_at: null,
    eliminated_reason: null,
    revived_count: p.revived_count + 1,
    last_revived_at: nowIso(db),
    settled_through: E.maxDate(p.settled_through, E.minDate(E.addDays(today, -1), E.CHALLENGE_END)),
  })
  addWallet(db, p, today)
  const w = walletIn(db, p, E.yearMonthOf(today))
  if (w) w.grace_used = true
  notify(db, 'REINSTATED', null, userId, mateIds(db, userId, true), null)
}

/** admin_set_member_status(…, 'ELIMINATED') — by group vote. They are out in all their groups. */
export function eliminateMember(db: DemoDB, callerId: string, groupId: string, userId: string) {
  if (isPersonal(db, groupId) || accountOf(db, callerId).role !== 'admin' || !inGroup(db, groupId, callerId)) ownedGroup(db, callerId, groupId)
  if (!inGroup(db, groupId, userId)) throw new BackendError('That person is not in this group')
  eliminate(db, playerOf(db, groupId, userId), todayIn(db), db.now, 'Set by the group owner')
}

// ---------------------------------------------------------------------------
// What the app gets to see
// ---------------------------------------------------------------------------

/** The rows a person can read: everyone's game in each group they are in, as the server keeps them, and the help and news that go with it. */
export function worldRows(
  db: DemoDB,
  meId: string,
): Pick<World, 'groups' | 'groupMembers' | 'players' | 'accounts' | 'wallets' | 'logs' | 'rescues' | 'transactions' | 'notifications' | 'videos' | 'results'> {
  const today = todayIn(db)
  const mine = (groupId: string) => inGroup(db, groupId, meId)
  const groupMembers = db.groupMembers.filter((m) => mine(m.group_id))
  const perPerson = <T extends { group_id: string; user_id: string }>(rows: readonly T[]) => {
    const by = new Map<string, T[]>()
    for (const x of rows) by.set(`${x.group_id}|${x.user_id}`, [...(by.get(`${x.group_id}|${x.user_id}`) ?? []), x])
    return groupMembers.flatMap((m) => (by.get(`${gameIn(db, m.group_id)}|${m.user_id}`) ?? []).map((x) => ({ ...x, group_id: m.group_id })))
  }
  const mates = new Set(groupMembers.map((m) => m.user_id))
  const logs = perPerson(db.logs)
  return {
    groups: db.groups.filter((g) => mine(g.id)),
    groupMembers,
    players: perPerson(db.players),
    accounts: db.accounts.filter((a) => mates.has(a.id)),
    wallets: perPerson(db.wallets),
    logs,
    rescues: db.rescues.filter((r) => mine(r.group_id) || mates.has(r.target_user_id)),
    transactions: perPerson(db.transactions.filter((t) => t.user_id === meId)),
    notifications: db.notifications.filter((n) => n.user_id === meId && (mine(n.group_id) || !n.actor_id || n.actor_id === meId)),
    videos: perPerson(videoStats(db, today)),
    results:
      today > E.CHALLENGE_END
        ? groupMembers.map((m) => ({
            group_id: m.group_id,
            user_id: m.user_id,
            ...E.resultsOf(logs.filter((l) => l.group_id === m.group_id && l.user_id === m.user_id)),
          }))
        : null,
  }
}
