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
  isWaiting,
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
 *
 * What each group has for itself is in `standings`, and in which groups a friend's help counts (group_ids of a rescue). So a day of this game says what
 * someone did themselves. One that friends saved is PENDING here while it is open, and MISSED once it is over (see statusOn). A player's own status is only
 * about missed days to sort out (GRACE, LAST_CHANCE), in whichever groups still wait for them: who is out is in the standings.
 */
export const GAME = 'groups'

/** Someone in one group: the part of group_players that isn't the same in all their groups. It stays when they leave, so that coming back changes nothing. */
export interface Standing extends Pick<GroupPlayer, 'group_id' | 'user_id' | 'counts_from' | 'revived_count' | 'last_revived_at'> {
  /** When, why and for which day they went out of it, if they are. */
  out: Required<Pick<GroupPlayer, 'eliminated_date' | 'eliminated_at' | 'eliminated_reason'>> | null
  left_at: string | null
  /** The missed days they still owed here when they left. */
  owed: Pick<GroupPlayer, 'status' | 'grace_start_date' | 'grace_deadline_date' | 'grace_month'> | null
}

export interface DemoDB {
  accounts: Account[]
  groups: Group[]
  groupMembers: GroupMember[]
  /** These four by game (GAME). Notifications and help go by a real group. */
  players: GroupPlayer[]
  wallets: MonthlyWallet[]
  logs: DailyLog[]
  rescues: RescueRequest[]
  transactions: SkipTransaction[]
  standings: Standing[]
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

/** he_can_plan_date — today or a later day of the challenge. */
function assertCanPlan(db: DemoDB, date: E.ISODate, otherwise: string) {
  if (!E.isInChallenge(date) || date < todayIn(db)) throw new BackendError(otherwise)
}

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

function assertPending(db: DemoDB, log: DailyLog) {
  const is = statusOn(db, log)
  if (is !== 'PENDING') throw new BackendError(`This day is already ${STATUS_WORDS[is]}`)
}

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

const standingOf = (db: DemoDB, groupId: string, userId: string) => db.standings.find((x) => x.group_id === groupId && x.user_id === userId)

/** The groups someone is in, the oldest first. Without "Just me". */
const groupsOf = (db: DemoDB, userId: string) =>
  db.groups
    .filter((g) => !g.personal_of && inGroup(db, g.id, userId))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .map((g) => g.id)

/** he_playing — the groups someone is still in, the oldest first: what they do counts in all of them. One they are out of isn't among them. */
export const playing = (db: DemoDB, userId: string) => groupsOf(db, userId).filter((g) => !standingOf(db, g, userId)?.out)

/** Out of every group they are in: their game stands still. */
export const isOutOfAll = (db: DemoDB, p: GroupPlayer) => p.group_id === GAME && groupCount(db, p.user_id) > 0 && playing(db, p.user_id).length === 0

/** he_saved_in — did a friend save that day for them in this group? Only friends in the same group can, so each group has its own answer. */
const savedIn = (db: DemoDB, groupId: string, userId: string, date: E.ISODate) =>
  db.rescues.some((r) => r.target_user_id === userId && r.request_date === date && r.status === 'COMPLETED' && r.group_ids.includes(groupId))

/** he_needs — does this group still count on a workout or a skip for that day? Not if a friend saved it there, nor for a day from before they were in it. */
const needs = (db: DemoDB, groupId: string, userId: string, date: E.ISODate) =>
  !savedIn(db, groupId, userId, date) && (standingOf(db, groupId, userId)?.counts_from ?? date) <= date

/** he_owed — the missed days someone still has to sort out in a group, oldest first. */
const owedIn = (db: DemoDB, groupId: string, userId: string): E.ISODate[] =>
  db.logs
    .filter((l) => l.group_id === GAME && l.user_id === userId && l.status === 'MISSED' && needs(db, groupId, userId, l.log_date))
    .map((l) => l.log_date)
    .sort()

/** What a day is for its player, in all their groups: as they left it, or SAVED once friends did it in every group that counts on it. */
function statusOn(db: DemoDB, log: DailyLog): E.LogStatus {
  if (log.group_id !== GAME || (log.status !== 'PENDING' && log.status !== 'MISSED')) return log.status
  const groups = playing(db, log.user_id)
  const waiting = groups.some((g) => needs(db, g, log.user_id, log.log_date))
  return !waiting && groups.some((g) => savedIn(db, g, log.user_id, log.log_date)) ? 'SAVED' : log.status
}

/** he_require_active — a missed day to sort out doesn't stop anyone from playing on. */
function assertActive(db: DemoDB, p: GroupPlayer) {
  if (isOutOfAll(db, p)) throw new BackendError(`${accountOf(db, p.user_id).display_name} is eliminated (owes libre food 🍕)`)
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
 * two share, or one of their own if it is about nobody else. `groups`: those it counts for, if that isn't all they share. Everyone is told about the ones
 * they are in.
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
  groups: readonly string[] | null = null,
) {
  for (const user_id of new Set(to)) {
    const theirs = user_id && groups ? groups.filter((g) => inGroup(db, g, user_id)) : []
    const group_id = user_id && (groupId ?? theirs[0] ?? sharedGroup(db, actorId ?? user_id, user_id))
    if (!user_id || !group_id) continue
    db.notifications.push({
      id: db.nextNotificationId++,
      user_id,
      group_id,
      kind,
      actor_id: actorId,
      request_id: requestId,
      log_date: date,
      detail: groups ? { ...detail, groups: theirs as string[] } : detail,
      created_at: nowIso(db),
      read_at: null,
    })
  }
}

const NO_GRACE = { grace_start_date: null, grace_deadline_date: null, grace_month: null }

/** he_eliminate — they are out of one group. Whoever calls this tells the others (tellOut). */
function eliminate(db: DemoDB, groupId: string, userId: string, date: E.ISODate, at: number, reason: string) {
  const s = standingOf(db, groupId, userId)
  if (s && !s.out) s.out = { eliminated_date: date, eliminated_at: new Date(at).toISOString(), eliminated_reason: reason }
}

/** he_tell_out — everyone in these groups is told once, and help they promised or were promised there is off. */
function tellOut(db: DemoDB, userId: string, groups: readonly string[], date: E.ISODate) {
  notify(db, 'ELIMINATED', null, userId, groups.flatMap((g) => memberIds(db, g)), date, null, null, groups)
  exitRescues(db, userId, groups)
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

/** he_can_catch_up — a day from before they joined: it can still be logged, at any time. */
export const canCatchUp = (db: DemoDB, groupId: string, userId: string, date: E.ISODate) =>
  E.canCatchUp(firstDayOf(playerOf(db, groupId, userId)), date, todayIn(db))

/**
 * log_workout(p_group_id, p_date, p_day_type, …, p_jumps, p_is_special_event, …, p_mark_finished) — it counts in all their groups, also where a friend has
 * saved the day. A finished day can be changed at any time, as long as it still covers the day and any friend's done on top of it. It stays finished, and what
 * it paid or cost stays too.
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
  const early = canCatchUp(db, groupId, userId, date)
  if (!done && !early && (!E.isInChallenge(date) || date < todayIn(db))) throw new BackendError('You can only plan today or a later challenge day')
  if (mode === 'SPECIAL_EVENT' && early && !done) throw new BackendError('That day was before you joined, so only the Regular workout counts')
  if (before?.resolved_via === 'elsewhere') throw new BackendError('You did that day outside your groups, so there is nothing to change')
  if (mode === 'SPECIAL_EVENT' && !info.isSpecialEvent) {
    throw new BackendError('Special Event is only on Days 100, 200 and 300')
  }
  const log = getOrCreateLog(db, groupId, userId, date)
  const is = statusOn(db, log)
  if (isClosedOut(is)) throw new BackendError(`This day is already ${STATUS_WORDS[is]}`)
  if (done && log.mode !== mode) {
    throw new BackendError(`You finished this day with the ${log.mode === 'SPECIAL_EVENT' ? 'Special Event' : 'Regular workout'}. Undo it first to switch`)
  }
  if (input.markFinished && log.skip_planned) throw new BackendError('Untick your skip before finishing this workout')
  if (!done && !early && !E.isOpenDay(date, db.now) && (input.markFinished || input.videoPosted !== undefined)) {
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
 * is over it takes the skips a rest day would (E.undoCost), and there have to be enough. A day that friends had saved in every group goes back to that.
 * Refused for a day with a friend's workout on top of it.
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
  const groups = p.group_id === GAME ? playing(db, userId) : []
  const saved = groups.some((g) => savedIn(db, g, userId, date)) && !groups.some((g) => needs(db, g, userId, date))
  const plan = E.undoCost({ date, today, firstDay: firstDayOf(p), funds: fundsToPay(db, p, date), reserved: p.banked_skips, earned: special + perfect, saved })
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
    status: paid ? 'SKIPPED' : saved && date < today ? 'MISSED' : 'PENDING',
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
  if (isOutOfAll(db, p) || !src || !workedOut(src)) return
  const dst = getOrCreateLog(db, to, userId, date)
  if (statusOn(db, dst) !== 'PENDING') return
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
  assertPending(db, log)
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
  assertCanPlan(db, date, 'You can only plan a skip for today or a future challenge day')
  if (planned) assertFreeToRest(db, userId, date)
  const log = getOrCreateLog(db, groupId, userId, date)
  assertPending(db, log)
  log.skip_planned = planned
  if (planned) log.pulled_for = null
  log.updated_at = nowIso(db)
}

/** set_day_type — make a day strength or cardio. What is logged on it stays, so switching back loses nothing. */
export function setDayType(db: DemoDB, groupId: string, userId: string, date: E.ISODate, type: E.DayType) {
  playerOf(db, groupId, userId)
  const log = getOrCreateLog(db, groupId, userId, date)
  assertPending(db, log)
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
  const is = log && statusOn(db, log)
  if (!log || is === 'MISSED' || (!isOpen && (date > todayIn(db) || is === 'PENDING'))) {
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

/** he_game_home — the group whose standing says how their game is: one they are in, and not out of if there is one, else the one they left last. */
const homeOf = (db: DemoDB, userId: string): Standing | undefined =>
  (playing(db, userId)[0] ?? groupsOf(db, userId)[0]) !== undefined
    ? standingOf(db, playing(db, userId)[0] ?? groupsOf(db, userId)[0], userId)
    : db.standings.filter((x) => x.user_id === userId).sort((a, b) => (b.left_at ?? '').localeCompare(a.left_at ?? ''))[0]

/**
 * he_add_player, he_enter_group — they have just joined (or made) a group. Their game comes along: only the first group begins it, on the date they join.
 * A group they are new to counts from today on, also for whoever is out of another one. One they come back to picks up where they left off (comeBack). If
 * they were in no group meanwhile, the days since are caught up on first (settlePlayer), which can mean they are out. A workout they did in "Just me" today
 * comes along as well.
 */
export function enterGroup(db: DemoDB, groupId: string, userId: string, role: GroupMember['role']) {
  const home = homeOf(db, userId)
  db.groupMembers.push({ group_id: groupId, user_id: userId, role, joined_at: nowIso(db) })
  if (!db.players.some((p) => p.group_id === GAME && p.user_id === userId)) db.players.push(newPlayer(GAME, userId, nowIso(db)))
  const p = playerOf(db, GAME, userId)
  const before = standingOf(db, groupId, userId)
  if (before) {
    before.left_at = null
    comeBack(db, p, before, home === before)
  } else {
    db.standings.push({ group_id: groupId, user_id: userId, counts_from: E.firstDay(db.now), revived_count: 0, last_revived_at: null, out: null, left_at: null, owed: null })
  }
  // Out of every group: their game stood still, so the days since then cost nothing.
  if (home?.out && home.group_id !== groupId) standStill(db, p)
  settlePlayer(db, p, true, todayIn(db))
  const solo = db.groups.find((x) => x.personal_of === userId)
  if (solo && groupCount(db, userId) === 1) bringWorkout(db, userId, solo.id, GAME)
}

/** The days up to now are closed without anything coming of them. */
function standStill(db: DemoDB, p: GroupPlayer) {
  p.settled_through = E.maxDate(p.settled_through, E.minDate(E.addDays(todayIn(db), -1), E.CHALLENGE_END))
}

/**
 * he_come_back — what they still owed this group when they left, or missed since with nobody of it to save that, isn't forgiven: it goes by the cutoff they have
 * in another group, else the one they had here, else the usual 3 full days. If that is over, they are out of it. `only`: they were in no other group since,
 * so the days from then on are yet to close.
 */
function comeBack(db: DemoDB, p: GroupPlayer, s: Standing, only: boolean) {
  // A day that closed without any other group counting on it is a missed one here (he_sync_game).
  if (!only) {
    for (const l of db.logs) {
      if (l.group_id !== GAME || l.user_id !== s.user_id || l.status !== 'PENDING') continue
      if (l.log_date < todayIn(db) && l.log_date <= p.settled_through && needs(db, s.group_id, s.user_id, l.log_date)) l.status = 'MISSED'
    }
  }
  const owed = owedIn(db, s.group_id, s.user_id)
  const had = s.owed
  s.owed = null
  if (s.out || owed.length === 0 || E.owesDays(p.status)) return
  const first = owed[0]
  const window = had ?? { status: 'GRACE' as const, grace_start_date: E.addDays(first, 1), grace_deadline_date: E.lateUntil(first), grace_month: E.yearMonthOf(first) }
  if (!only && (window.grace_deadline_date ?? '') <= todayIn(db)) {
    const days = E.dayList(owed)
    eliminate(db, s.group_id, s.user_id, todayIn(db), db.now, `Missed ${days} while away, and nobody here saved it — owes libre food 🍕`)
    tellOut(db, s.user_id, [s.group_id], todayIn(db))
  } else Object.assign(p, window)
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
 * he_exit_rescues — they left these groups, or are out of them: help they are part of doesn't count there any more, on any day. In the groups the two are both
 * still in it goes on, and where that is none it is off. A friend who still needs a helper there asks for one again.
 */
function exitRescues(db: DemoDB, userId: string, groups: readonly string[]) {
  const open = db.rescues
    .filter((r) => r.status === 'OPEN' && isInvolved(r, userId) && r.group_ids.some((g) => groups.includes(g)))
    .sort((a, b) => a.request_date.localeCompare(b.request_date) || a.id.localeCompare(b.id))
  for (const r of open) {
    const rest = r.group_ids.filter((g) => !groups.includes(g))
    const gone = r.group_ids.filter((g) => groups.includes(g))
    if (rest.length === 0) {
      leaveRescue(db, r, userId)
      continue
    }
    Object.assign(r, { group_ids: rest, group_id: rest[0] })
    if (userId === r.savior_1_id && r.accepted_at) stillAsks(db, r, gone)
  }
}

/**
 * he_end_membership — their game goes on in the other groups they are in. Whoever is in none after this plays "Just me" again, from today on, and a
 * workout they did today comes along.
 */
function removeMembership(db: DemoDB, groupId: string, userId: string) {
  const p = playerOf(db, GAME, userId)
  const s = standingOf(db, groupId, userId)
  const { status, grace_start_date, grace_deadline_date, grace_month } = p
  const owes = !s?.out && E.owesDays(status) && owedIn(db, groupId, userId).length > 0
  db.groupMembers = db.groupMembers.filter((m) => !(m.group_id === groupId && m.user_id === userId))
  if (s) Object.assign(s, { left_at: nowIso(db), owed: owes ? { status, grace_start_date, grace_deadline_date, grace_month } : null })
  exitRescues(db, userId, [groupId])
  backIfClear(db, p)
  const solo = db.players.find((x) => x.user_id === userId && x.group_id !== GAME) // the sample friends have none
  if (!solo || groupCount(db, userId) > 0) return
  standStill(db, solo)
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
  if (own && isClosedOut(statusOn(db, own))) return 'You must do your own workout that day to help a friend'
  if (own?.status === 'PENDING' && own.skip_planned) return 'You have a rest day then. Cancel it before you help a friend'
  if (own?.mode === 'SPECIAL_EVENT') return "You're on the Special Event that day — helping uses the Regular workout"
  const gettingHelp = (r: RescueRequest) => r.target_user_id === userId && r.request_date === date && r.status === 'OPEN' && r.accepted_at !== null
  return db.rescues.some(gettingHelp) ? "You're getting help that day yourself. Cancel that first" : null
}

/** Help that both have agreed on counts as a save from then on. */
const countsAsSave = (r: RescueRequest, date: E.ISODate, except?: string) =>
  E.yearMonthOf(r.request_date) === E.yearMonthOf(date) &&
  r.id !== except &&
  (r.status === 'COMPLETED' || (r.status === 'OPEN' && r.accepted_at !== null && r.savior_1_id !== null))

/** he_times_saved — how often friends save someone in a group, in the month of `date`. */
const timesSaved = (db: DemoDB, groupId: string, userId: string, date: E.ISODate, except?: string) =>
  new Set(db.rescues.filter((r) => r.target_user_id === userId && r.group_ids.includes(groupId) && countsAsSave(r, date, except)).map((r) => r.request_date)).size

/** he_times_given — how often they do a friend's day that month, in all their groups together: one workout is one time, however many groups it counts in. */
const timesGiven = (db: DemoDB, userId: string, date: E.ISODate, except?: string) =>
  new Set(db.rescues.filter((r) => r.savior_1_id === userId && countsAsSave(r, date, except)).map((r) => `${r.target_user_id}|${r.request_date}`)).size

/** Where the two are both still in the game. Without a helper: wherever this person is. */
const bothIn = (db: DemoDB, targetId: string, helperId: string | null) =>
  playing(db, targetId).filter((g) => !helperId || playing(db, helperId).includes(g))

/** Someone other than `except` who is helping on that day, in this group. */
const helpedIn = (db: DemoDB, groupId: string, targetId: string, date: E.ISODate, except?: string) =>
  db.rescues.some(
    (r) => r.target_user_id === targetId && r.request_date === date && r.status === 'OPEN' && r.savior_1_id && r.id !== except && r.group_ids.includes(groupId),
  )

/**
 * he_help_groups — where a friend's help for that day would count, the oldest group first: those the two are both still in, where the day isn't saved yet,
 * nobody else is on it, and the month has a save left. Without a helper: where anyone could still help. `late`: a day that was missed already.
 */
function helpGroups(db: DemoDB, targetId: string, helperId: string | null, date: E.ISODate, late: boolean, except?: string): string[] {
  const waits = (g: string) => (late ? owedIn(db, g, targetId).includes(date) : needs(db, g, targetId, date))
  return bothIn(db, targetId, helperId).filter(
    (g) => waits(g) && !helpedIn(db, g, targetId, date, except) && timesSaved(db, g, targetId, date, except) < E.MAX_RESCUES_PER_MONTH,
  )
}

/** he_require_help — the same, or an error that says why it would count nowhere. */
function requireHelp(db: DemoDB, callerId: string, targetId: string, helperId: string | null, date: E.ISODate, late: boolean, except?: string): string[] {
  const month = `${E.MONTH_NAMES[E.parseISODate(date).monthIndex]} is used up (help that is planned counts too)`
  const mine = targetId === callerId
  const name = accountOf(db, targetId).display_name
  if (helperId && timesGiven(db, helperId, date, except) >= E.MAX_RESCUES_PER_MONTH) {
    const who = helperId === callerId ? 'You can only save a friend' : `${accountOf(db, helperId).display_name} can only save a friend`
    throw new BackendError(`${who} ${E.MAX_RESCUES_PER_MONTH} times a month, and ${month}`)
  }
  const groups = helpGroups(db, targetId, helperId, date, late, except)
  if (groups.length > 0) return groups
  const both = bothIn(db, targetId, helperId)
  if (both.length === 0) throw new BackendError('You can only help a friend in a group you are both still in')
  if (both.some((g) => helpedIn(db, g, targetId, date, except))) {
    throw new BackendError(mine ? 'Someone is helping you that day already' : `Someone else is already helping ${name} that day`)
  }
  const waits = both.filter((g) => (late ? owedIn(db, g, targetId).includes(date) : needs(db, g, targetId, date)))
  if (waits.length > 0) {
    throw new BackendError(`${mine ? 'Friends can only save you' : `${name} can only be saved`} ${E.MAX_RESCUES_PER_MONTH} times a month in each group, and ${month}`)
  }
  throw new BackendError(mine ? "You don't need help that day any more" : `${name} doesn't need saving for that day`)
}

/** he_lock_day — refuse a day if there is nothing left to help with in any group. */
function assertUnsettled(db: DemoDB, targetId: string, date: E.ISODate, callerId: string) {
  const is = statusOn(db, getOrCreateLog(db, GAME, targetId, date))
  if (is === 'PENDING') return
  throw new BackendError(`${targetId === callerId ? 'Your day is' : `${accountOf(db, targetId).display_name}'s day is`} already ${STATUS_WORDS[is]}`)
}

/** The request for the groups where nobody helps them yet, of someone who wants help that day. There is one at most. */
const askingFor = (db: DemoDB, targetId: string, date: E.ISODate) =>
  db.rescues.find((r) => r.target_user_id === targetId && r.request_date === date && r.status === 'OPEN' && !r.savior_1_id)

/** he_still_asks — they have no helper in these groups any more, and still need one there, so they are on the request without a helper. */
function stillAsks(db: DemoDB, r: RescueRequest, groups: readonly string[]) {
  const open = playing(db, r.target_user_id).filter((g) => groups.includes(g) && needs(db, g, r.target_user_id, r.request_date))
  if (open.length === 0) return
  const asking = askingFor(db, r.target_user_id, r.request_date)
  if (asking && asking !== r) asking.group_ids = [...new Set([...asking.group_ids, ...open])]
  else Object.assign(addRescue(db, open, r.target_user_id, r.request_date, r.accepted_at), { created_at: r.created_at })
}

/** he_found_help — someone helps in these groups now, so they come off the request without a helper. */
function foundHelp(db: DemoDB, targetId: string, date: E.ISODate, groups: readonly string[]) {
  const asking = askingFor(db, targetId, date)
  if (!asking) return
  const rest = asking.group_ids.filter((g) => !groups.includes(g))
  Object.assign(asking, { group_ids: rest, group_id: rest[0] ?? asking.group_id, status: rest.length > 0 ? 'OPEN' : 'CANCELLED' })
}

/** he_helpers — everyone who could help someone in these groups: whoever is still in one of them. */
const helpersIn = (db: DemoDB, groups: readonly string[], userId: string) => [
  ...new Set(groups.flatMap((g) => memberIds(db, g, userId).filter((id) => !standingOf(db, g, id)?.out))),
]

function addRescue(db: DemoDB, groups: readonly string[], targetId: string, date: E.ISODate, acceptedAt: string | null): RescueRequest {
  const r: RescueRequest = {
    id: uuid(),
    group_id: groups[0],
    group_ids: [...groups],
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
 * request_rescue(p_date, p_group_id) — ask for help with your own day, however many skips you have left, in every group that nobody does it for yet. Asking is a
 * yes to whoever takes it, and to friends whose offer was still waiting for one.
 */
export function requestRescue(db: DemoDB, callerId: string, date: E.ISODate, groupId: string): string {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to ask for help in')
  assertActive(db, playerOf(db, groupId, callerId))
  assertCanPlan(db, date, 'You can only ask for help for today or a later day')
  if (isHelping(db, callerId, date)) throw new BackendError("You're helping a friend that day. Step out of that first")
  assertUnsettled(db, callerId, date, callerId)
  let yes: string | null = null
  for (const r of db.rescues.filter((x) => x.target_user_id === callerId && x.request_date === date && isWaiting(x))) {
    if (helpGroups(db, callerId, r.savior_1_id, date, false, r.id).length === 0) continue
    answerHelp(db, callerId, r.id, true)
    yes = r.id
  }
  if (yes && helpGroups(db, callerId, null, date, false).length === 0) return yes
  const groups = requireHelp(db, callerId, callerId, null, date, false)
  const asking = askingFor(db, callerId, date)
  const known = asking?.group_ids ?? []
  const r = asking ?? addRescue(db, groups, callerId, date, nowIso(db))
  Object.assign(r, { group_id: groups[0], group_ids: groups })
  if (!groups.every((g) => known.includes(g))) notify(db, 'HELP_ASKED', null, callerId, helpersIn(db, groups, callerId), date, r.id, null, groups)
  return r.id
}

/**
 * offer_help(p_target_user_id, p_date, p_group_id) — offer to do all of a friend's workout that day, for every group you are both still in. They have to say
 * yes, unless they asked for help themselves.
 */
export function offerHelp(db: DemoDB, callerId: string, targetId: string, date: E.ISODate, groupId: string): RescueRequest {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to help in')
  assertActive(db, playerOf(db, groupId, callerId))
  if (targetId === callerId) throw new BackendError("You can't carry yourself")
  if (!inGroup(db, groupId, targetId)) throw new BackendError('That friend is not in this group')
  assertActive(db, playerOf(db, groupId, targetId))
  const { display_name: name } = accountOf(db, targetId)
  assertCanPlan(db, date, 'You can only help with today or a later day')

  const why = whyNotFree(db, callerId, date)
  if (why) throw new BackendError(why)
  if (isHelping(db, targetId, date)) throw new BackendError(`${name} is helping a friend that day`)

  assertUnsettled(db, targetId, date, callerId)
  const mine = db.rescues.find((r) => r.target_user_id === targetId && r.request_date === date && r.status === 'OPEN' && r.savior_1_id === callerId)
  if (mine) return mine
  const groups = requireHelp(db, callerId, targetId, callerId, date, false)
  // This takes the place of an offer of yours they said no to.
  for (const old of db.rescues) if (old.target_user_id === targetId && old.request_date === date && old.savior_1_id === callerId) old.declined_at = null
  let r = askingFor(db, targetId, date)
  if (!r) r = addRescue(db, groups, targetId, date, null)
  else if (!r.group_ids.every((g) => groups.includes(g))) {
    // In their other groups they still need somebody.
    foundHelp(db, targetId, date, groups)
    r = addRescue(db, groups, targetId, date, nowIso(db))
  }
  Object.assign(r, { group_id: groups[0], group_ids: groups, savior_1_id: callerId, savior_1_share_units: E.loadFor(date) })
  notify(db, r.accepted_at ? 'HELP_JOINED' : 'HELP_OFFER', null, callerId, [targetId], date, r.id, null, groups)
  return r
}

/**
 * answer_help(p_request_id, p_accept) — "Will you accept?" Yes or no, and they can change that either way
 * until the workout is done or the day is over. A no sets the helper free, so a yes after it only works while they still are.
 */
export function answerHelp(db: DemoDB, callerId: string, requestId: string, accept: boolean) {
  const r = rescueOf(db, requestId)
  const { request_date: date, savior_1_id: helper } = r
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
    notify(db, kind, null, callerId, [helper], date, r.id)
    return
  }
  if (r.status === 'OPEN' && r.accepted_at) return
  const shared = helper && sharedGroup(db, callerId, helper)
  if (!shared || isPersonal(db, shared) || (saidNo && (playing(db, helper).length === 0 || whyNotFree(db, helper, date)))) {
    throw new BackendError(`${helper ? accountOf(db, helper).display_name : 'Your friend'} can't help that day any more. You can still ask your friends for help`)
  }
  assertActive(db, playerOf(db, GAME, callerId))
  if (isHelping(db, callerId, date)) throw new BackendError("You're helping a friend that day. Step out of that first")
  assertUnsettled(db, callerId, date, callerId)
  const groups = requireHelp(db, callerId, callerId, helper, date, false, r.id)
  foundHelp(db, callerId, date, groups)
  Object.assign(r, { status: 'OPEN', accepted_at: nowIso(db), declined_at: null, group_id: groups[0], group_ids: groups })
  notify(db, 'HELP_ACCEPTED', null, callerId, [helper], date, r.id, null, groups)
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
  const asks = r.accepted_at !== null
  if (asks && askingFor(db, r.target_user_id, r.request_date)) {
    stillAsks(db, r, r.group_ids)
    Object.assign(r, { status: 'CANCELLED', accepted_at: null })
  } else Object.assign(r, { savior_1_id: null, savior_1_share_units: 0, status: asks ? 'OPEN' : 'CANCELLED' })
  if (asks) notify(db, 'HELP_LEFT', null, userId, [r.target_user_id], r.request_date, r.id, null, r.group_ids)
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
  if (own && isClosedOut(statusOn(db, own))) {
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
  assertActive(db, playerOf(db, GAME, saviorId))
  assertCanCarry(db, saviorId, r.request_date)
  const log = getOrCreateLog(db, GAME, saviorId, r.request_date)
  const others = log.rescue_carry_units + reservedLoad(db, saviorId, r.request_date, r.id)
  // Below 0 when their own 1× isn't done yet: that is part of what's still missing.
  const missing = E.loadUnits(r.savior_1_share_units) - E.carryCapacity(logMission(log), logUnits(log), others)
  if (missing > 0) {
    const who = p.id === 'me' ? 'You need' : `${p.display_name} needs`
    throw new BackendError(`${who} ${E.formatUnits(log.day_type, missing)} more to carry this load`)
  }
  if (log.status === 'PENDING') throw new BackendError(p.id === 'me' ? 'Finish your own workout first' : `${p.display_name} hasn't finished their workout yet`)
}

function assertParticipant(r: RescueRequest, callerId: string) {
  if (!isInvolved(r, callerId)) throw new BackendError('You are not part of this')
}

function assertAccepted(r: RescueRequest) {
  if (!r.accepted_at) throw new BackendError("Your friend hasn't accepted yet")
}

/**
 * he_reward_help — a friend's day is done, that day or the day after: the helper gets their reward (rescueBonusOf), once however many groups it counts in, and
 * it counts for the month of both.
 */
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

/**
 * he_count_saves — how many of those they did, on someone's wallet of that month. Whoever wasn't in the game yet then gets one without skips. How often they were
 * saved goes by group (worldRows).
 */
function countSaves(db: DemoDB, userId: string, date: E.ISODate) {
  const p = playerOf(db, GAME, userId)
  const ym = E.yearMonthOf(date)
  const w = walletIn(db, p, ym) ?? pushWallet(db, p, ym, { expiring_skips_left: 0, banked_granted: false })
  w.rescues_given = db.rescues.filter((r) => r.status === 'COMPLETED' && E.yearMonthOf(r.request_date) === ym && r.savior_1_id === userId).length
}

const savesDone = (db: DemoDB, groupId: string, userId: string, ym: string) =>
  db.rescues.filter((r) => r.status === 'COMPLETED' && r.target_user_id === userId && r.group_ids.includes(groupId) && E.yearMonthOf(r.request_date) === ym).length

/**
 * he_finish_help — the friend's day is saved, in the groups the two share, and the load is part of what the helper did that day. Whoever didn't tap it is told.
 * `by` null: nobody did, the day just closed.
 */
function finishHelp(db: DemoDB, r: RescueRequest, helper: string, by: string | null) {
  const { target_user_id: friend, request_date: date } = r
  const groups = r.group_ids.filter((g) => needs(db, g, friend, date))
  if (groups.length === 0 || getOrCreateLog(db, GAME, friend, date).status !== 'PENDING') throw new BackendError('Target day is already settled')
  Object.assign(r, { group_id: groups[0], group_ids: groups })
  const log = getOrCreateLog(db, GAME, helper, date)
  log.rescue_carry_units += r.savior_1_share_units
  log.updated_at = nowIso(db)
  rewardHelp(db, r, helper)
  if (by !== helper) notify(db, 'HELP_SKIP', null, friend, [helper], date, r.id, null, groups)
  if (by !== friend) notify(db, 'HELP_DONE', null, helper, [friend], date, r.id, null, groups)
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

const restsOf = (db: DemoDB, p: GroupPlayer) => plannedRests(db.logs.filter((l) => l.group_id === p.group_id && statusOn(db, l) === 'PENDING'), p.user_id)

/** Since when they have been playing this game without a break: in one of the groups they are still in, or in "Just me". */
const joinedAt = (db: DemoDB, p: GroupPlayer): string | undefined =>
  db.groupMembers
    .filter((m) => m.user_id === p.user_id && gameIn(db, m.group_id) === p.group_id && (p.group_id !== GAME || playing(db, p.user_id).includes(m.group_id)))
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

/** Missed days someone still has to sort out in any of their groups, oldest first. */
function owedLogs(db: DemoDB, p: GroupPlayer): DailyLog[] {
  if (p.group_id !== GAME || !E.owesDays(p.status)) return []
  const days = new Set(playing(db, p.user_id).flatMap((g) => owedIn(db, g, p.user_id)))
  return db.logs.filter((l) => sameGame(p)(l) && days.has(l.log_date)).sort((a, b) => a.log_date.localeCompare(b.log_date))
}

/** he_back_if_clear — every missed day is sorted out: back in the game. Their grace of that month stays used. */
function backIfClear(db: DemoDB, p: GroupPlayer) {
  if (E.owesDays(p.status) && owedLogs(db, p).length === 0) Object.assign(p, { ...NO_GRACE, status: 'ACTIVE' })
}

/**
 * he_miss_day — a day closed with neither a workout nor the skips for it: missed in every group where no friend saved it. Another one missed meanwhile has to be
 * sorted out by the same cutoff, in whichever group. "Just me" has nobody to buy food for.
 */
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
  const groups = playing(db, p.user_id).filter((g) => needs(db, g, p.user_id, log.log_date))
  notify(db, status === 'GRACE' ? 'GRACE_STARTED' : 'LAST_CHANCE', null, null, [p.user_id], log.log_date, null, { deadline }, groups)
}

/**
 * he_end_grace — the cutoff for missed days, 4:00 AM on `at`: skips pay for all of them (planOwed). When there aren't enough, they are out of a group that no
 * friend saved them in, and stay in as many as their skips can pay for (settleCutoff).
 */
function endGrace(db: DemoDB, p: GroupPlayer, at: E.ISODate) {
  const { group_id: g, user_id: u } = p
  const { out, credits: plan } = E.settleCutoff(
    playing(db, u).map((id) => ({ id, owed: owedIn(db, id, u) })),
    (days) =>
      E.planOwed({
        owed: days,
        at,
        reserved: E.bankedOn(at, p.banked_skips, walletsOf(db, p)),
        expiringLeft: (ym) => walletIn(db, p, ym)?.expiring_skips_left ?? 0,
        scheduled: heldSkips(db, p, E.addDays(at, -1)),
      }),
  )
  const why = p.status === 'GRACE' ? 'and the 3 grace days ran out' : 'with no grace period left that month, and nobody saved it'
  for (const id of out) {
    eliminate(db, id, u, at, E.closesAt(E.addDays(at, -1)), `Missed ${owedIn(db, id, u).map(E.formatShortDate).join(', ')} ${why} — owes libre food 🍕`)
  }
  if (out.length > 0) tellOut(db, u, out, at)
  const owed = owedLogs(db, p)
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
    if (agreed && hasCarried(db, helper, r) && findLog(db, GAME, friend, date)?.status === 'PENDING' && r.group_ids.some((x) => needs(db, x, friend, date))) {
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
 * the cutoff of days they missed before; saved by friends in every group; a scheduled rest; free skips; or MISSED.
 * `away`: they were in no group until now. The clock never stopped. A day they worked out in "Just me" costs nothing
 * here, but earns nothing either; and months they were away for bring no skips.
 */
export function settlePlayer(db: DemoDB, p: GroupPlayer, away: boolean, today: E.ISODate) {
  if (today < E.CHALLENGE_START || isOutOfAll(db, p)) return
  let day = E.addDays(p.settled_through, 1)
  if (!away) addWallet(db, p, day)
  for (; day < today && day <= E.CHALLENGE_END && !isOutOfAll(db, p); day = E.addDays(day, 1)) {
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
  if (isOutOfAll(db, p)) return
  // After Dec 31 no more days close, but a cutoff can still be ahead.
  if (p.grace_deadline_date && p.grace_deadline_date <= today) endGrace(db, p, p.grace_deadline_date)
  if (!isOutOfAll(db, p)) addWallet(db, p, today)
}

/** The last part of a closing day: nobody worked out. */
function closeUnfinished(db: DemoDB, p: GroupPlayer, log: DailyLog) {
  const { group_id: g, user_id: u } = p
  const day = log.log_date
  if (isOutOfAll(db, p) || statusOn(db, log) === 'SAVED') {
    log.status = 'MISSED'
    log.updated_at = nowIso(db)
  } else if (g === GAME && !playing(db, u).some((x) => needs(db, x, u, day))) {
    // From before they were in any of these groups: it costs nothing.
  } else if (log.skip_planned && E.canAffordSkip(day, walletState(db, g, u, day))) {
    spendSkip(db, p, day, 'skip')
  } else if (freeSkips(db, p, day) >= E.skipCostOf(day)) {
    const plan = spendSkip(db, p, day, 'auto_skip')
    notify(db, 'AUTO_SKIP', null, null, [u], day, null, { expiring: plan.fromExpiring, reserved: plan.fromBanked })
  } else missDay(db, p, log)
}

/** he_due_players — whose days have to be closed now, or who has no skips yet for this month. Only games that count. */
const isDue = (db: DemoDB, p: GroupPlayer, today: E.ISODate) =>
  !isOutOfAll(db, p) &&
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

/** ask_to_save(p_group_id, p_date) — ask my friends to save the day I missed yesterday: everyone in the groups where it isn't saved yet, once each. */
export function askToSave(db: DemoDB, groupId: string, userId: string, date: E.ISODate) {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to ask for help in')
  const p = playerOf(db, groupId, userId)
  assertActive(db, p)
  const log = owedLogs(db, p).find((l) => l.log_date === date)
  if (!log || date !== E.addDays(todayIn(db), -1)) throw new BackendError('A missed day can only be saved on the day after it, until 4:00 AM')
  const groups = requireHelp(db, userId, userId, null, date, true)
  if (log.save_asked_at) return
  log.save_asked_at = nowIso(db)
  log.updated_at = nowIso(db)
  notify(db, 'HELP_ASKED', null, userId, helpersIn(db, groups, userId), date, null, null, groups)
}

/**
 * rescue_missed_day(p_group_id, p_target_user_id, p_date) — a friend's missed day, on the day after it, in the groups the two are both still in. Calling this
 * says I did it.
 */
export function rescueMissedDay(db: DemoDB, callerId: string, groupId: string, targetId: string, date: E.ISODate): RescueRequest {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to help in')
  assertActive(db, playerOf(db, groupId, callerId))
  if (targetId === callerId) throw new BackendError("You can't save yourself")
  if (!inGroup(db, groupId, targetId)) throw new BackendError('That friend is not in this group')
  const today = todayIn(db)
  if (date !== E.addDays(today, -1)) throw new BackendError('A missed day can only be saved on the day after it, until 4:00 AM')
  const groups = requireHelp(db, callerId, targetId, callerId, date, true)
  if (E.isInChallenge(today) && !E.isWorkoutDone(findLog(db, groupId, callerId, today)?.status)) {
    throw new BackendError('Finish your own workout of today first')
  }

  const r = addRescue(db, groups, targetId, date, nowIso(db))
  Object.assign(r, { late: true, savior_1_id: callerId, savior_1_share_units: E.loadFor(date) })
  rewardHelp(db, r, callerId)
  notify(db, 'RESCUED', null, callerId, [targetId], date, r.id, null, groups)
  backIfClear(db, playerOf(db, GAME, targetId))
  // PICTURE/VIDEO OFF: awardVideoMonth(db, playerOf(db, GAME, targetId), date)
  return r
}

/**
 * reinstate_member(p_group_id, p_target_user_id) — the owner of a group brings back someone who is out of it (or themself), with a Revived badge for good. Only
 * there: each group has its own owner for that. For whoever was out of all their groups the game begins again with it, with the skips they had left.
 */
export function reinstateMember(db: DemoDB, callerId: string, groupId: string, userId: string) {
  ownedGroup(db, callerId, groupId)
  if (!inGroup(db, groupId, userId)) throw new BackendError('That person is not in this group')
  const p = playerOf(db, groupId, userId)
  const s = standingOf(db, groupId, userId)
  if (!s?.out) throw new BackendError('They are not eliminated')
  const today = todayIn(db)
  const stopped = isOutOfAll(db, p)
  Object.assign(s, { out: null, counts_from: today, revived_count: s.revived_count + 1, last_revived_at: nowIso(db) })
  if (stopped) {
    Object.assign(p, { ...NO_GRACE, status: 'ACTIVE' })
    standStill(db, p)
    addWallet(db, p, today)
    const w = walletIn(db, p, E.yearMonthOf(today))
    if (w) w.grace_used = true
  }
  notify(db, 'REINSTATED', null, userId, memberIds(db, groupId), null, null, null, [groupId])
}

/** admin_set_member_status(…, 'ELIMINATED') — by group vote. They are out of that group only. */
export function eliminateMember(db: DemoDB, callerId: string, groupId: string, userId: string) {
  if (isPersonal(db, groupId) || accountOf(db, callerId).role !== 'admin' || !inGroup(db, groupId, callerId)) ownedGroup(db, callerId, groupId)
  if (!inGroup(db, groupId, userId)) throw new BackendError('That person is not in this group')
  if (standingOf(db, groupId, userId)?.out) return
  eliminate(db, groupId, userId, todayIn(db), db.now, 'Set by the group owner')
  tellOut(db, userId, [groupId], todayIn(db))
  backIfClear(db, playerOf(db, GAME, userId))
}

// ---------------------------------------------------------------------------
// What the app gets to see
// ---------------------------------------------------------------------------

/** Someone as one of their groups shows them. */
function playerRow(db: DemoDB, p: GroupPlayer, groupId: string): GroupPlayer {
  const s = standingOf(db, groupId, p.user_id)
  if (!s) return { ...p, group_id: groupId }
  const { counts_from, revived_count, last_revived_at } = s
  const owes = !s.out && E.owesDays(p.status) && owedIn(db, groupId, p.user_id).length > 0
  return {
    ...p,
    ...(!owes && NO_GRACE),
    ...(s.out ?? { eliminated_date: null, eliminated_at: null, eliminated_reason: null }),
    group_id: groupId,
    status: s.out ? 'ELIMINATED' : owes ? p.status : 'ACTIVE',
    counts_from,
    revived_count,
    last_revived_at,
  }
}

/** Someone's day as one of their groups shows it: a friend from there may have saved it. */
function logRow(db: DemoDB, l: DailyLog, groupId: string): DailyLog {
  const row = { ...l, group_id: groupId }
  if (l.group_id !== GAME || E.isWorkoutDone(l.status) || !savedIn(db, groupId, l.user_id, l.log_date)) return row
  applyTargets(row, E.missionFor(l.log_date, l.day_type))
  return Object.assign(row, { status: 'SAVED', resolved_via: 'rescue', expiring_skips_used: 0, banked_skips_used: 0, finished_at: l.finished_at ?? l.updated_at })
}

/** The rows a person can read: everyone's game in each group they are in, as the server keeps them, and the help and news that go with it. */
export function worldRows(
  db: DemoDB,
  meId: string,
): Pick<World, 'groups' | 'groupMembers' | 'players' | 'accounts' | 'wallets' | 'logs' | 'rescues' | 'transactions' | 'notifications' | 'videos' | 'results'> {
  const today = todayIn(db)
  const mine = (groupId: string) => inGroup(db, groupId, meId)
  const groupMembers = db.groupMembers.filter((m) => mine(m.group_id))
  const perPerson = <T extends { group_id: string; user_id: string }>(rows: readonly T[], show = (x: T, group_id: string): T => ({ ...x, group_id })) => {
    const by = new Map<string, T[]>()
    for (const x of rows) {
      const key = `${x.group_id}|${x.user_id}`
      const list = by.get(key)
      if (list) list.push(x)
      else by.set(key, [x])
    }
    return groupMembers.flatMap((m) => (by.get(`${gameIn(db, m.group_id)}|${m.user_id}`) ?? []).map((x) => show(x, m.group_id)))
  }
  const mates = new Set(groupMembers.map((m) => m.user_id))
  const logs = perPerson(db.logs, (l, g) => logRow(db, l, g))
  return {
    groups: db.groups.filter((g) => mine(g.id)),
    groupMembers,
    players: perPerson(db.players, (p, g) => playerRow(db, p, g)),
    accounts: db.accounts.filter((a) => mates.has(a.id)),
    wallets: perPerson(db.wallets, (w, g) => ({ ...w, group_id: g, rescues_received: savesDone(db, g, w.user_id, w.year_month) })),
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
