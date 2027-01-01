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
  hasAllHelpers,
  hasFullLoad,
  heldSkips as heldFor,
  helpersOf,
  isInvolved,
  isOpenLate,
  newLog,
  newPlayer,
  plannedRests,
  shareOf,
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
} from './types.ts'

export interface DemoDB {
  accounts: Account[]
  groups: Group[]
  groupMembers: GroupMember[]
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

const TYPE_WORDS: Record<E.DayType, string> = { STRENGTH: 'strength', CARDIO_CORE: 'cardio' }

const isClosedOut = (s: E.LogStatus) => s === 'SKIPPED' || s === 'SAVED' || s === 'MISSED'

// ---------------------------------------------------------------------------
// Row helpers
// ---------------------------------------------------------------------------

export function accountOf(db: DemoDB, id: string): Account {
  const p = db.accounts.find((x) => x.id === id)
  if (!p) throw new BackendError('Member not found')
  return p
}

/** Someone's game in a group they are in now. */
export function playerOf(db: DemoDB, groupId: string, userId: string): GroupPlayer {
  const p = db.players.find((x) => x.group_id === groupId && x.user_id === userId)
  if (!p || !inGroup(db, groupId, userId)) throw new BackendError('You are not in this group')
  return p
}

/** he_require_active — a missed day to sort out doesn't stop anyone from playing on. */
function assertActive(db: DemoDB, p: GroupPlayer) {
  if (E.isOut(p.status)) throw new BackendError(`${accountOf(db, p.user_id).display_name} is eliminated (owes libre food 🍕)`)
}

export function findLog(db: DemoDB, groupId: string, userId: string, date: E.ISODate): DailyLog | undefined {
  return db.logs.find((l) => l.group_id === groupId && l.user_id === userId && l.log_date === date)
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
  const log = newLog(groupId, userId, date, dayTypeOf(db, groupId, userId, date))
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

export const walletsOf = (db: DemoDB, p: { group_id: string; user_id: string }) => db.wallets.filter(sameGame(p))
const walletIn = (db: DemoDB, p: GroupPlayer, ym: string) => walletsOf(db, p).find((w) => w.year_month === ym)

export function addTx(
  db: DemoDB,
  groupId: string,
  userId: string,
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
    group_id: groupId,
    user_id: userId,
    log_date: date,
    bucket,
    delta,
    reason,
    source_date: source,
    ref_id: refId,
    created_at: nowIso(db),
  })
}

const hasTx = (db: DemoDB, groupId: string, userId: string, reason: string, date?: E.ISODate) =>
  db.transactions.some((t) => t.group_id === groupId && t.user_id === userId && t.reason === reason && (date === undefined || t.log_date === date))

/** he_reserved_units — the load a savior has promised in this group's still-OPEN rescues that day (an offer not accepted yet takes up no room). */
export function reservedLoad(db: DemoDB, groupId: string, userId: string, date: E.ISODate, excludeId?: string): number {
  return db.rescues
    .filter((r) => r.group_id === groupId && r.request_date === date && r.status === 'OPEN' && r.accepted_at !== null && r.id !== excludeId)
    .reduce((sum, r) => sum + (r.savior_1_id === userId ? r.savior_1_share_units : 0) + (r.savior_2_id === userId ? r.savior_2_share_units : 0), 0)
}

/** he_is_helping — helping someone that day, or offering to: no rest day and no Special Event then. */
export const isHelping = (db: DemoDB, groupId: string, userId: string, date: E.ISODate) =>
  db.rescues.some(
    (r) => r.group_id === groupId && r.request_date === date && r.status === 'OPEN' && (r.savior_1_id === userId || r.savior_2_id === userId),
  )

/** he_members — everyone in a group, or everyone but one person. */
const memberIds = (db: DemoDB, groupId: string, except?: string) =>
  db.groupMembers.filter((m) => m.group_id === groupId && m.user_id !== except).map((m) => m.user_id)

/** he_notify — ring the bell of each person in `to` (nulls and repeats are fine). `actorId` is who it is about. */
function notify(
  db: DemoDB,
  kind: NotificationKind,
  groupId: string,
  actorId: string | null,
  to: readonly (string | null)[],
  date: E.ISODate | null,
  requestId: string | null = null,
  detail: NotificationDetail | null = null,
) {
  for (const user_id of new Set(to)) {
    if (user_id === null) continue
    db.notifications.push({
      id: db.nextNotificationId++,
      user_id,
      group_id: groupId,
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

/** he_eliminate — everyone is told, and help they promised or were promised is off. */
function eliminate(db: DemoDB, p: GroupPlayer, date: E.ISODate, at: number, reason: string) {
  if (E.isOut(p.status)) return
  Object.assign(p, { ...NO_GRACE, status: 'ELIMINATED', eliminated_date: date, eliminated_at: new Date(at).toISOString(), eliminated_reason: reason })
  notify(db, 'ELIMINATED', p.group_id, p.user_id, memberIds(db, p.group_id), date)
  exitGroupRescues(db, p.group_id, p.user_id)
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
function closeOwnRequest(db: DemoDB, log: DailyLog) {
  for (const r of db.rescues) {
    if (r.group_id !== log.group_id || r.target_user_id !== log.user_id || r.request_date !== log.log_date || r.status !== 'OPEN') continue
    r.status = 'CANCELLED'
    notify(db, 'HELP_CANCELLED', r.group_id, log.user_id, [r.savior_1_id, r.savior_2_id], r.request_date, r.id)
  }
}

/**
 * Mark a log finished. Only a Special Event pays a bonus — finishing a Regular
 * day earns nothing extra by itself (see also Help a Friend and awardPerfectMonth):
 *  SPECIAL_EVENT → SPECIAL_CLEARED, +3 reserved (once per player & day)
 *  REGULAR       → CLEARED
 */
function finishLog(db: DemoDB, log: DailyLog, mission: E.Mission): ActionResult {
  const { group_id: groupId, user_id: userId } = log
  log.finished_at ??= nowIso(db)
  log.updated_at = nowIso(db)
  log.resolved_via = 'normal'
  closeOwnRequest(db, log)
  if (mission.mode !== 'SPECIAL_EVENT') {
    log.status = 'CLEARED'
    return { status: log.status }
  }
  log.status = 'SPECIAL_CLEARED'
  if (hasTx(db, groupId, userId, 'SPECIAL_EVENT_BONUS', log.log_date)) return { status: log.status, specialBonus: 0 }
  playerOf(db, groupId, userId).banked_skips += E.SPECIAL_EVENT_BONUS
  addTx(db, groupId, userId, log.log_date, 'BANKED', E.SPECIAL_EVENT_BONUS, 'SPECIAL_EVENT_BONUS')
  notify(db, 'SPECIAL_CLEARED', groupId, userId, memberIds(db, groupId, userId), log.log_date)
  return { status: log.status, specialBonus: E.SPECIAL_EVENT_BONUS }
}

/** log_workout(p_group_id, p_date, p_day_type, …, p_jumps, p_is_special_event, …, p_mark_finished, p_also_group_ids) */
export function logWorkout(db: DemoDB, userId: string, input: LogWorkoutInput): ActionResult {
  const { groupId } = input
  const p = playerOf(db, groupId, userId)
  const info = E.getDayInfo(input.date)
  const mode: E.DayMode = input.mode === 'SPECIAL_EVENT' ? 'SPECIAL_EVENT' : 'REGULAR'
  // Whoever is out can go on logging workouts for fun, without the Special Event's skips.
  if (mode === 'SPECIAL_EVENT') assertActive(db, p)
  if (mode === 'SPECIAL_EVENT' && !info.isSpecialEvent) {
    throw new BackendError('Special Event is only on Days 100, 200 and 300')
  }
  const log = getOrCreateLog(db, groupId, userId, input.date)
  if (isClosedOut(log.status)) throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  if (E.isWorkoutDone(log.status) && log.mode !== mode) {
    throw new BackendError(`You already finished today's ${log.mode === 'SPECIAL_EVENT' ? 'Special Event' : 'Regular workout'} — that choice is locked`)
  }
  if (E.isWorkoutDone(log.status) && mode === 'REGULAR' && log.day_type !== input.type) {
    throw new BackendError(`You already finished this day as ${TYPE_WORDS[log.day_type]} — that choice is locked`)
  }
  if (input.markFinished && log.skip_planned) throw new BackendError('Untick your skip before finishing this workout')
  if (mode === 'SPECIAL_EVENT' && (log.rescue_carry_units > 0 || isHelping(db, groupId, userId, input.date))) {
    throw new BackendError("You're helping a friend that day, which uses the Regular workout, so the Special Event is off")
  }
  const mission = E.missionForValues(input.date, input.type, mode, input.values)
  // Same as log_workout: the Special Event can't be split, so anything else is refused, not dropped.
  if (E.ALL_EXERCISES.some((d) => !mission.exercises.includes(d) && (input.values[d.key] ?? 0) > 0)) {
    throw new BackendError('The Special Event is push-ups only — nothing else can be mixed in')
  }
  const v = E.sanitizeWorkout(mission, input.values)
  const units = E.missionUnits(mission, v)
  const finishing = input.markFinished || E.isWorkoutDone(log.status)
  if (finishing) {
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
  if (!finishing) return { status: log.status }
  const result = finishLog(db, log, mission)
  const others = [...new Set(input.alsoGroupIds ?? [])].filter((to) => copyWorkout(db, userId, input.date, groupId, to))
  return { ...result, also: others }
}

/**
 * he_copy_workout — count a workout in another of the same person's groups too. Only an unsettled day is
 * filled in; its video check-in stays unticked, since each group has its own chat. When days close this
 * happens by itself (countWorkout).
 */
export function copyWorkout(db: DemoDB, userId: string, date: E.ISODate, from: string, to: string): boolean {
  if (from === to || !inGroup(db, to, userId) || E.isOut(playerOf(db, to, userId).status)) return false
  const src = findLog(db, from, userId, date)
  if (!src || !workedOut(src)) return false
  const dst = getOrCreateLog(db, to, userId, date)
  if (dst.status !== 'PENDING') return false
  const mission = hasFullLoad(src) ? logMission(src) : E.missionFor(date, src.day_type)
  if (mission.mode === 'SPECIAL_EVENT' && isHelping(db, to, userId, date)) return false
  dst.day_type = src.day_type
  applyTargets(dst, mission)
  const { pushups, pullups, squats, distance_km, plank_seconds, jumps } = src
  Object.assign(dst, { pushups, pullups, squats, distance_km, plank_seconds, jumps, skip_planned: false })
  finishLog(db, dst, mission)
  return true
}

/**
 * he_bring_workout — someone's groups changed, and they can't see the one they worked out in any more ("Just me" rests
 * while they are in a group). The workouts of the days that are open come along to all they are in.
 */
function bringWorkout(db: DemoDB, userId: string, from: string) {
  const open = [todayIn(db), E.addDays(todayIn(db), 1)].filter((day) => E.isOpenDay(day, db.now))
  for (const m of db.groupMembers.filter((x) => x.user_id === userId)) for (const day of open) copyWorkout(db, userId, day, from, m.group_id)
}

const assertFreeToRest = (db: DemoDB, groupId: string, userId: string, date: E.ISODate) => {
  if (isHelping(db, groupId, userId, date)) throw new BackendError("You're helping a friend that day. Step out of that before you rest")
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
  addTx(db, g, u, date, 'EXPIRING', -plan.fromExpiring, reason)
  addTx(db, g, u, date, 'BANKED', -plan.fromBanked, reason)
  closeOwnRequest(db, log)
  return plan
}

/** use_skip(p_group_id, p_date) */
export function takeRest(db: DemoDB, groupId: string, userId: string, date: E.ISODate): ActionResult {
  const p = playerOf(db, groupId, userId)
  assertActive(db, p)
  assertFreeToRest(db, groupId, userId, date)
  const { cost } = spendSkip(db, p, date, 'skip')
  return { status: 'SKIPPED', message: `Rest day! −${cost} skip${cost > 1 ? 's' : ''}` }
}

/** set_skip_planned — schedule a rest day, or call it off. Nothing is paid until the day closes (heldSkips). */
export function setSkipPlanned(db: DemoDB, groupId: string, userId: string, date: E.ISODate, planned: boolean) {
  assertActive(db, playerOf(db, groupId, userId))
  if (planned) assertFreeToRest(db, groupId, userId, date)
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
  if (!inGroup(db, groupId, userId)) throw new BackendError('You are not in this group')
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

/** he_in_play: current members play; "Just me" rests while its owner is in a friend group. */
export const inPlay = (db: DemoDB, groupId: string, userId: string) =>
  inGroup(db, groupId, userId) && (!isPersonal(db, groupId) || groupCount(db, userId) === 0)

/** he_add_player — a membership plus its game, from the date they join on. If they played here before, that one goes on where it was. */
function addMember(db: DemoDB, groupId: string, userId: string, role: GroupMember['role']) {
  db.groupMembers.push({ group_id: groupId, user_id: userId, role, joined_at: nowIso(db) })
  if (!db.players.some((p) => p.group_id === groupId && p.user_id === userId)) db.players.push(newPlayer(groupId, userId, nowIso(db)))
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
  const solo = db.groups.find((x) => x.personal_of === callerId)
  db.groups.push(g)
  addMember(db, g.id, callerId, 'owner')
  addWallet(db, playerOf(db, g.id, callerId), todayIn(db))
  if (solo) bringWorkout(db, callerId, solo.id)
  return g
}

/** join_group_by_code — whoever was in this group before goes on where they left: the days since then are caught up on first. */
export function joinGroupByCode(db: DemoDB, callerId: string, rawCode: string): Group {
  const code = normalizeInviteCode(rawCode)
  const g = db.groups.find((x) => x.invite_code === code)
  if (!g) throw new BackendError('No group found for that invite code')
  if (inGroup(db, g.id, callerId)) return g
  assertGroupSlot(db, callerId)
  addMember(db, g.id, callerId, 'member')
  notify(db, 'MEMBER_JOINED', g.id, callerId, memberIds(db, g.id, callerId), null)
  settlePlayer(db, playerOf(db, g.id, callerId), true, todayIn(db))
  const solo = db.groups.find((x) => x.personal_of === callerId)
  if (solo) bringWorkout(db, callerId, solo.id)
  return g
}

/** he_exit_group_rescues — out of the group or eliminated there: they drop out of every open rescue, on any day. */
function exitGroupRescues(db: DemoDB, groupId: string, userId: string) {
  for (const r of db.rescues) if (r.group_id === groupId && r.status === 'OPEN' && isInvolved(r, userId)) leaveRescue(db, r, userId)
}

/** he_end_membership — whoever is in no group after this plays "Just me" again, from today on. A workout they did here today comes along. */
function removeMembership(db: DemoDB, groupId: string, userId: string) {
  exitGroupRescues(db, groupId, userId)
  db.groupMembers = db.groupMembers.filter((m) => !(m.group_id === groupId && m.user_id === userId))
  const solo = db.players.find((p) => p.user_id === userId && isPersonal(db, p.group_id)) // the sample friends have none
  if (solo && groupCount(db, userId) === 0) {
    solo.settled_through = E.maxDate(solo.settled_through, E.minDate(E.addDays(todayIn(db), -1), E.CHALLENGE_END))
    addWallet(db, solo, todayIn(db))
  }
  bringWorkout(db, userId, groupId)
}

/** A day worked out somewhere else: it costs nothing in this game, and earns nothing either. */
function settleElsewhere(db: DemoDB, log: DailyLog, finishedAt: string) {
  applyTargets(log, E.missionFor(log.log_date, log.day_type))
  Object.assign(log, { status: 'CLEARED', resolved_via: 'elsewhere', skip_planned: false, finished_at: finishedAt, updated_at: nowIso(db) })
}

/** The workouts in a group that goes away still happened: "Just me" keeps the days before today as worked out elsewhere. Today's came along already. */
function keepWorkouts(db: DemoDB, groupId: string) {
  const today = todayIn(db)
  for (const l of db.logs.filter((x) => x.group_id === groupId && x.log_date < today && E.isWorkoutDone(x.status))) {
    const solo = db.groups.find((g) => g.personal_of === l.user_id)
    if (!solo) continue // the sample friends have none
    const kept = getOrCreateLog(db, solo.id, l.user_id, l.log_date)
    if (kept.status === 'PENDING' || kept.status === 'MISSED') settleElsewhere(db, kept, l.finished_at ?? l.updated_at)
  }
}

/** leave_group — the last owner hands over to the earliest-joined member; the last one out deletes the group and everything in it. */
export function leaveGroup(db: DemoDB, callerId: string, groupId: string) {
  if (!inGroup(db, groupId, callerId) || isPersonal(db, groupId)) throw new BackendError('You are not in this group')
  removeMembership(db, groupId, callerId)
  const left = db.groupMembers.filter((m) => m.group_id === groupId)
  const detail = { name: accountOf(db, callerId).display_name }
  notify(db, 'MEMBER_LEFT', groupId, callerId, memberIds(db, groupId), null, null, detail)
  if (left.length === 0) {
    keepWorkouts(db, groupId)
    const elsewhere = (x: { group_id: string }) => x.group_id !== groupId
    db.groups = db.groups.filter((g) => g.id !== groupId)
    db.players = db.players.filter(elsewhere)
    db.wallets = db.wallets.filter(elsewhere)
    db.logs = db.logs.filter(elsewhere)
    db.rescues = db.rescues.filter(elsewhere)
    db.transactions = db.transactions.filter(elsewhere)
    db.notifications = db.notifications.filter(elsewhere)
  } else if (!left.some((m) => m.role === 'owner')) {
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
function whyNotFree(db: DemoDB, groupId: string, userId: string, date: E.ISODate): string | null {
  const own = findLog(db, groupId, userId, date)
  if (own && isClosedOut(own.status)) return 'You must do your own workout that day to help a friend'
  if (own?.status === 'PENDING' && own.skip_planned) return 'You have a rest day then. Cancel it before you help a friend'
  if (own?.mode === 'SPECIAL_EVENT') return "You're on the Special Event that day — helping uses the Regular workout"
  const gettingHelp = (r: RescueRequest) =>
    r.group_id === groupId && r.target_user_id === userId && r.request_date === date && r.status === 'OPEN' && r.accepted_at !== null
  return db.rescues.some(gettingHelp) ? "You're getting help that day yourself. Cancel that first" : null
}

/** he_open_rescue — refuse a settled day, and return the open request for it, if any. */
function openRescueOn(db: DemoDB, groupId: string, targetId: string, date: E.ISODate, callerId: string): RescueRequest | undefined {
  const log = getOrCreateLog(db, groupId, targetId, date)
  if (log.status !== 'PENDING') {
    const whose = targetId === callerId ? 'Your day is' : `${accountOf(db, targetId).display_name}'s day is`
    throw new BackendError(`${whose} already ${STATUS_WORDS[log.status]}`)
  }
  return db.rescues.find((r) => r.group_id === groupId && r.target_user_id === targetId && r.request_date === date && r.status === 'OPEN')
}

function addRescue(db: DemoDB, groupId: string, targetId: string, date: E.ISODate, acceptedAt: string | null): RescueRequest {
  const r: RescueRequest = {
    id: uuid(),
    group_id: groupId,
    request_date: date,
    target_user_id: targetId,
    mode: 'SOLO',
    status: 'OPEN',
    savior_1_id: null,
    savior_1_share_units: 0,
    savior_2_id: null,
    savior_2_share_units: 0,
    skip_recipient_id: null,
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
  if (isHelping(db, groupId, callerId, date)) throw new BackendError("You're helping a friend that day. Step out of that first")
  const existing = openRescueOn(db, groupId, callerId, date, callerId)
  if (existing) {
    if (!existing.accepted_at) answerHelp(db, callerId, existing.id, true)
    return existing.id
  }
  const r = addRescue(db, groupId, callerId, date, nowIso(db))
  notify(db, 'HELP_ASKED', groupId, callerId, memberIds(db, groupId, callerId), date, r.id)
  return r.id
}

/**
 * offer_help(p_target_user_id, p_date, p_group_id, p_mode) — offer to do a friend's workout, or join in
 * on one that has room. The first helper picks SOLO/COOP; a 2nd turns it COOP. Calling it again only
 * changes your pick. They have to say yes, unless they already did or asked for help themselves.
 */
export function offerHelp(db: DemoDB, callerId: string, targetId: string, date: E.ISODate, groupId: string, mode: E.RescueMode): RescueRequest {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to help in')
  assertActive(db, playerOf(db, groupId, callerId))
  if (targetId === callerId) throw new BackendError("You can't carry yourself")
  if (!inGroup(db, groupId, targetId)) throw new BackendError('That friend is not in this group')
  assertActive(db, playerOf(db, groupId, targetId))

  const why = whyNotFree(db, groupId, callerId, date)
  if (why) throw new BackendError(why)
  if (isHelping(db, groupId, targetId, date)) throw new BackendError(`${accountOf(db, targetId).display_name} is helping a friend that day`)

  // This takes the place of an offer of yours they said no to.
  for (const old of db.rescues) {
    if (old.group_id === groupId && old.target_user_id === targetId && old.request_date === date && isInvolved(old, callerId)) old.declined_at = null
  }
  const r = openRescueOn(db, groupId, targetId, date, callerId) ?? addRescue(db, groupId, targetId, date, null)
  const joins = r.savior_1_id !== callerId && r.savior_2_id !== callerId
  if (joins) {
    if (!r.savior_1_id) r.savior_1_id = callerId
    else if (!r.savior_2_id) r.savior_2_id = callerId
    else throw new BackendError('This friend already has two helpers')
  }
  const load = E.loadFor(date)
  const solo = mode === 'SOLO' && !r.savior_2_id
  const [a, b] = solo ? [load, 0] : E.coopShares(load)
  r.mode = solo ? 'SOLO' : 'COOP'
  r.savior_1_share_units = a
  r.savior_2_share_units = b
  if (joins && !r.accepted_at && !r.savior_2_id) notify(db, 'HELP_OFFER', groupId, callerId, [targetId], date, r.id)
  else if (joins) notify(db, 'HELP_JOINED', groupId, callerId, [targetId, r.savior_2_id && r.savior_1_id], date, r.id)
  return r
}

/**
 * answer_help(p_request_id, p_accept) — "Will you accept?" Yes or no, and they can change that either way
 * until the workout is done or the day is over. A no sets the helpers free, so a yes after it needs at
 * least one who still is.
 */
export function answerHelp(db: DemoDB, callerId: string, requestId: string, accept: boolean) {
  const r = rescueOf(db, requestId)
  const { group_id: groupId, request_date: date } = r
  const saidNo = r.status === 'CANCELLED' && r.declined_at !== null
  if (r.late || (r.status !== 'OPEN' && !saidNo)) throw new BackendError('This offer is closed')
  if (r.target_user_id !== callerId) throw new BackendError('Only the friend being helped can answer')
  if (!accept) {
    if (saidNo) return
    const kind = r.accepted_at ? 'HELP_CANCELLED' : 'HELP_DECLINED'
    r.status = 'CANCELLED'
    r.accepted_at = null
    // With no helper there is no yes to come back to: they can ask again.
    r.declined_at = r.savior_1_id ? nowIso(db) : null
    notify(db, kind, groupId, callerId, [r.savior_1_id, r.savior_2_id], date, r.id)
    return
  }
  if (r.status === 'OPEN' && r.accepted_at) return
  assertActive(db, playerOf(db, groupId, callerId))
  if (isHelping(db, groupId, callerId, date)) throw new BackendError("You're helping a friend that day. Step out of that first")
  if (saidNo) {
    if (openRescueOn(db, groupId, callerId, date, callerId)) throw new BackendError('There is other help for that day already. Say no to that first')
    const helpers = [r.savior_1_id, r.savior_2_id].filter((id) => id !== null)
    const free = helpers.filter((id) => inGroup(db, groupId, id) && !E.isOut(playerOf(db, groupId, id).status) && !whyNotFree(db, groupId, id, date))
    if (free.length === 0) {
      throw new BackendError(`${helpers.map((id) => accountOf(db, id).display_name).join(' and ')} can't help that day any more. You can still ask the group for help`)
    }
    r.savior_1_id = free[0]
    r.savior_2_id = free[1] ?? null
    r.status = 'OPEN'
    r.declined_at = null
  }
  r.accepted_at = nowIso(db)
  notify(db, 'HELP_ACCEPTED', groupId, callerId, [r.savior_1_id, r.savior_2_id], date, r.id)
}

/**
 * he_leave_rescue — without the friend (out of the game, or gone from the group) it is off for everyone.
 * When a helper steps out, the other one goes on. With nobody left, an offer (or half of a missed day) is
 * simply taken back, but a friend who said yes still needs someone: their request stays open for others to
 * take, or for the same helper to come back to.
 */
function leaveRescue(db: DemoDB, r: RescueRequest, userId: string) {
  if (userId === r.target_user_id) {
    r.status = 'CANCELLED'
    notify(db, 'HELP_CANCELLED', r.group_id, userId, [r.savior_1_id, r.savior_2_id], r.request_date, r.id)
    return
  }
  const other = userId === r.savior_1_id ? r.savior_2_id : r.savior_1_id
  const saidYes = r.accepted_at !== null && !r.late
  r.savior_1_id = other
  r.savior_2_id = null
  if (!other) {
    if (!saidYes) r.status = 'CANCELLED'
    r.mode = 'SOLO'
    r.savior_1_share_units = 0
    r.savior_2_share_units = 0
  }
  notify(db, 'HELP_LEFT', r.group_id, userId, [other, saidYes ? r.target_user_id : null], r.request_date, r.id)
}

/** cancel_rescue — the friend being helped says no after all, or a helper steps out. */
export function cancelRescue(db: DemoDB, callerId: string, requestId: string) {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN') throw new BackendError('This request for help is closed')
  assertParticipant(r, callerId)
  if (callerId === r.target_user_id) answerHelp(db, callerId, requestId, false)
  else leaveRescue(db, r, callerId)
}

function assertCanCarry(db: DemoDB, groupId: string, saviorId: string, date: E.ISODate) {
  const p = accountOf(db, saviorId)
  const own = findLog(db, groupId, saviorId, date)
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
  assertCanCarry(db, r.group_id, saviorId, r.request_date)
  const log = getOrCreateLog(db, r.group_id, saviorId, r.request_date)
  const others = log.rescue_carry_units + reservedLoad(db, r.group_id, saviorId, r.request_date, r.id)
  // Below 0 when their own 1× isn't done yet: that is part of what's still missing.
  const missing = E.loadUnits(shareOf(r, saviorId)) - E.carryCapacity(logMission(log), logUnits(log), others)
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

function settleCarry(db: DemoDB, log: DailyLog, share: number) {
  closeOwnRequest(db, log)
  if (log.status === 'PENDING') {
    log.status = 'CLEARED'
    log.finished_at = nowIso(db)
  }
  log.resolved_via = 'normal'
  log.rescue_carry_units += share
  log.updated_at = nowIso(db)
}

/**
 * he_finish_help — the friend's day is saved, and the load is part of what the helpers did. A solo helper gets the reward (rescueBonusOf) right
 * away; in a co-op the friend picks. Whoever didn't tap it is told. `by` null: nobody did, the day just closed.
 */
function finishHelp(db: DemoDB, r: RescueRequest, by: string | null) {
  const { group_id: g, target_user_id: friend, request_date: date } = r
  const helpers = helpersOf(r)
  markSaved(db, r)
  for (const id of helpers) settleCarry(db, getOrCreateLog(db, g, id, date), shareOf(r, id))
  r.status = 'COMPLETED'
  r.completed_at = nowIso(db)
  const others = helpers.filter((id) => id !== by)
  if (r.mode === 'SOLO') {
    playerOf(db, g, helpers[0]).banked_skips += E.rescueBonusOf(date)
    addTx(db, g, helpers[0], date, 'BANKED', E.rescueBonusOf(date), 'RESCUE_SOLO', r.id)
    r.skip_recipient_id = helpers[0]
    notify(db, 'HELP_SKIP', g, friend, others, date, r.id)
  } else notify(db, 'HELP_COUNTED', g, friend, others, date, r.id)
  if (by !== friend) notify(db, 'HELP_DONE', g, by ?? helpers[0], [friend], date, r.id)
}

/** complete_rescue_solo — savior did own 1× + target's 1× → the reward goes to the savior: +1 reserved, +2 for a Boss Day. */
export function completeRescueSolo(db: DemoDB, callerId: string, requestId: string): ActionResult {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN' || r.late || r.mode !== 'SOLO' || !r.savior_1_id) throw new BackendError('Nobody has offered to help yet')
  assertParticipant(r, callerId)
  assertAccepted(r)
  requireCarry(db, r.savior_1_id, r)
  finishHelp(db, r, callerId)
  return { message: `You helped a friend! ${E.rescueRewardText(r.request_date)}` }
}

/** complete_rescue_coop — both saviors did own 1× + their share. The one reward waits for the target's pick. */
export function completeRescueCoop(db: DemoDB, callerId: string, requestId: string): ActionResult {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN' || r.late || r.mode !== 'COOP' || !r.savior_1_id || !r.savior_2_id) {
    throw new BackendError('Co-op help needs two helpers')
  }
  assertParticipant(r, callerId)
  assertAccepted(r)
  requireCarry(db, r.savior_1_id, r)
  requireCarry(db, r.savior_2_id, r)
  finishHelp(db, r, callerId)
  return { message: `Co-op complete! The helped friend picks who gets the ${E.rescueRewardText(r.request_date)}` }
}

/** award_coop_skip — strictly one reward in total (+1 reserved, +2 for a Boss Day), for the helper the saved friend chooses. */
export function awardCoopSkip(db: DemoDB, callerId: string, requestId: string, recipientId: string, allowProxy: boolean) {
  const r = rescueOf(db, requestId)
  if (r.status !== 'COMPLETED' || r.mode !== 'COOP') throw new BackendError('This is not a completed co-op')
  if (r.skip_recipient_id) throw new BackendError('The skip was already awarded')
  if (callerId !== r.target_user_id && !allowProxy) throw new BackendError('Only the helped friend picks')
  if (recipientId !== r.savior_1_id && recipientId !== r.savior_2_id) throw new BackendError('Pick one of the helpers')
  r.skip_recipient_id = recipientId
  // Even if they have left the group since: the load was carried.
  const player = db.players.find((p) => p.group_id === r.group_id && p.user_id === recipientId)
  if (player) player.banked_skips += E.rescueBonusOf(r.request_date)
  addTx(db, r.group_id, recipientId, r.request_date, 'BANKED', E.rescueBonusOf(r.request_date), 'RESCUE_COOP', r.id)
  notify(db, 'HELP_SKIP', r.group_id, r.target_user_id, [recipientId], r.request_date, r.id)
}

export function confirmThankYou(db: DemoDB, callerId: string, requestId: string, fb: boolean, ig: boolean, allowProxy = false) {
  const r = rescueOf(db, requestId)
  if (r.target_user_id !== callerId && !allowProxy) throw new BackendError('Only the helped friend confirms the thank-you')
  if (r.status !== 'COMPLETED') throw new BackendError('Not completed yet')
  r.fb_story_posted = fb
  r.ig_story_posted = ig
  // The helpers are told once, when both are up.
  if (fb && ig && !db.notifications.some((n) => n.request_id === r.id && n.kind === 'THANK_YOU')) {
    notify(db, 'THANK_YOU', r.group_id, r.target_user_id, [r.savior_1_id, r.savior_2_id], r.request_date, r.id)
  }
}

export function markNotificationsRead(db: DemoDB, userId: string, upToId: number) {
  for (const n of db.notifications) if (n.user_id === userId && n.id <= upToId) n.read_at ??= nowIso(db)
}

// ---------------------------------------------------------------------------
// Closing days. Everything here goes by the date alone, so it makes no difference when it runs, or how many days at once.
// ---------------------------------------------------------------------------

/** he_rescues_received — missed days friends saved for someone in a month, over all their groups. */
export const rescuesReceived = (db: DemoDB, userId: string, ym: string) =>
  Math.max(0, ...db.wallets.filter((w) => w.user_id === userId && w.year_month === ym).map((w) => w.rescues_received))

function pushWallet(db: DemoDB, p: GroupPlayer, ym: string, skips: Pick<MonthlyWallet, 'expiring_skips_left' | 'banked_granted'>): MonthlyWallet {
  const w: MonthlyWallet = {
    group_id: p.group_id,
    user_id: p.user_id,
    year_month: ym,
    ...skips,
    grace_used: false,
    rescues_received: rescuesReceived(db, p.user_id, ym),
    created_at: nowIso(db),
  }
  db.wallets.push(w)
  return w
}

/**
 * he_add_wallet — the skips of the month `day` is in, once: 4 expiring (fewer for who joins it for the first time that month),
 * + 1 reserved for whoever is in the group from its 1st on.
 */
function addWallet(db: DemoDB, p: GroupPlayer, day: E.ISODate) {
  const ym = E.yearMonthOf(day)
  if (!E.isInChallenge(day) || walletIn(db, p, ym)) return
  const member = db.groupMembers.find(sameGame(p))
  const full = !!member && E.isFullMonth(E.firstDay(Date.parse(member.joined_at)), day)
  const expiring = E.expiringSkipsFor(firstDayOf(p), day)
  pushWallet(db, p, ym, { expiring_skips_left: expiring, banked_granted: full })
  addTx(db, p.group_id, p.user_id, `${ym}-01`, 'EXPIRING', expiring, 'MONTHLY_EXPIRING')
  if (full) {
    p.banked_skips += E.BANKED_SKIPS_PER_MONTH
    addTx(db, p.group_id, p.user_id, `${ym}-01`, 'BANKED', E.BANKED_SKIPS_PER_MONTH, 'MONTHLY_BANKED')
  }
  if (!E.isSeptGiftDay(`${ym}-01`)) return
  p.banked_skips += E.SEPT_GIFT_SKIPS
  addTx(db, p.group_id, p.user_id, `${ym}-01`, 'BANKED', E.SEPT_GIFT_SKIPS, 'SEPT_MIDWAY_GIFT')
}

const restsOf = (db: DemoDB, p: GroupPlayer) => plannedRests(db.logs.filter((l) => l.group_id === p.group_id), p.user_id)

function memberSince(db: DemoDB, p: GroupPlayer): E.ISODate {
  const joined = db.groupMembers.find(sameGame(p))?.joined_at
  return joined ? E.getEffectiveToday(Date.parse(joined)) : todayIn(db)
}

/** he_held_skips — what rest days scheduled from `from` on have set aside. */
const heldSkips = (db: DemoDB, p: GroupPlayer, from: E.ISODate) =>
  heldFor(restsOf(db, p), walletsOf(db, p), p.banked_skips, from, memberSince(db, p)).filter((x) => x.affordable)

/** he_free_skips — what can pay for a day when it closes, without what later rest days have set aside. */
export const freeSkips = (db: DemoDB, p: GroupPlayer, date: E.ISODate): number =>
  freeAtClose(restsOf(db, p), walletsOf(db, p), p.banked_skips, date, memberSince(db, p))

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
  if (isPersonal(db, p.group_id) || p.status === 'GRACE') return
  const ym = E.yearMonthOf(log.log_date)
  // There is a wallet, except for a month they were away for.
  const w = walletIn(db, p, ym) ?? pushWallet(db, p, ym, { expiring_skips_left: 0, banked_granted: false })
  const { status, start, deadline } = E.missedWindow(log.log_date, w.grace_used)
  w.grace_used = true
  Object.assign(p, { status, grace_start_date: start, grace_deadline_date: deadline, grace_month: status === 'GRACE' ? ym : null })
  notify(db, status === 'GRACE' ? 'GRACE_STARTED' : 'LAST_CHANCE', p.group_id, null, [p.user_id], log.log_date, null, { deadline })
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
        addTx(db, g, u, log.log_date, bucket, -n, reason, null, source)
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
    notify(db, 'SKIP_PULLED', g, null, [u], log.log_date, null, sources.length > 0 ? { ...spent, sources } : spent)
  }
  backIfClear(db, p)
}

/**
 * he_award_perfect_month — +1 reserved skip for someone who did all workouts of a month themselves, logged late or not. Once,
 * through the ledger, and never for the month they joined in.
 */
function awardPerfectMonth(db: DemoDB, p: GroupPlayer, last: E.ISODate) {
  if (!E.isFullMonth(firstDayOf(p), last) || hasTx(db, p.group_id, p.user_id, 'PERFECT_MONTH', last)) return
  if (!E.isPerfectMonth(last, (d) => E.isOwnWorkout(findLog(db, p.group_id, p.user_id, d)))) return
  p.banked_skips += E.PERFECT_MONTH_BONUS
  addTx(db, p.group_id, p.user_id, last, 'BANKED', E.PERFECT_MONTH_BONUS, 'PERFECT_MONTH')
  notify(db, 'PERFECT_MONTH', p.group_id, p.user_id, memberIds(db, p.group_id), last)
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
//   if (p.settled_through < last || isPersonal(db, p.group_id) || !E.isFullMonth(firstDayOf(p), last)) return
//   if (hasTx(db, p.group_id, p.user_id, 'VIDEO_MONTH', last) || !days.every((d) => E.hasVideo(findLog(db, p.group_id, p.user_id, d)))) return
//   p.banked_skips += E.VIDEO_MONTH_BONUS
//   addTx(db, p.group_id, p.user_id, last, 'BANKED', E.VIDEO_MONTH_BONUS, 'VIDEO_MONTH')
//   notify(db, 'VIDEO_MONTH', p.group_id, p.user_id, memberIds(db, p.group_id), last)
// }

/**
 * he_count_workout — a day that is over counts as worked out if they finished it in another of their groups. Here it takes their
 * own FINISHED. A Special Event goes first. `away`: see settlePlayer.
 */
function countWorkout(db: DemoDB, p: GroupPlayer, day: E.ISODate, away: boolean) {
  const { group_id: g, user_id: u } = p
  const log = getOrCreateLog(db, g, u, day)
  if (log.status !== 'PENDING') return
  const isEvent = (l: DailyLog) => l.mode === 'SPECIAL_EVENT'
  const [from] = db.logs
    .filter((l) => l.user_id === u && l.log_date === day && l.group_id !== g && (workedOut(l) || (away && E.isWorkoutDone(l.status))))
    .sort((a, b) => Number(isEvent(b)) - Number(isEvent(a)) || a.group_id.localeCompare(b.group_id))
  if (from && away) settleElsewhere(db, log, nowIso(db))
  else if (from) copyWorkout(db, u, day, from.group_id, g)
}

/** he_has_carried — a helper's workout of a day that is over had this load on top. What else they promised doesn't matter any more. */
function hasCarried(db: DemoDB, saviorId: string, r: RescueRequest): boolean {
  const log = findLog(db, r.group_id, saviorId, r.request_date)
  return log?.status === 'CLEARED' && log.mode === 'REGULAR' && logUnits(log) >= E.finishNeed(logMission(log), log.rescue_carry_units + shareOf(r, saviorId))
}

/**
 * he_close_help — help for days that are over, before those close for anyone. What was agreed on counts by itself once the
 * helpers did the load, so nobody has to remember to say so. Whatever else is still open is off, and both sides are told.
 */
function closeHelp(db: DemoDB, morning: E.ISODate) {
  const over = db.rescues
    .filter((r) => r.status === 'OPEN' && r.request_date < E.addDays(morning, r.late ? -1 : 0))
    .sort((a, b) => a.request_date.localeCompare(b.request_date) || (a.accepted_at ?? '~').localeCompare(b.accepted_at ?? '~') || a.id.localeCompare(b.id))
  for (const r of over) {
    if (r.status !== 'OPEN') continue // called off with the one before
    const { group_id: g, target_user_id: friend, request_date: date } = r
    const agreed = r.accepted_at !== null && !r.late
    if (agreed) {
      // Everyone's own workout first. A friend who did theirs after all calls the help off with it.
      for (const id of [friend, ...helpersOf(r)]) countWorkout(db, playerOf(db, g, id), date, false)
    }
    if (r.status !== 'OPEN') continue
    if (agreed && hasAllHelpers(r) && findLog(db, g, friend, date)?.status === 'PENDING' && helpersOf(r).every((id) => hasCarried(db, id, r))) {
      finishHelp(db, r, null)
      continue
    }
    r.status = 'CANCELLED'
    notify(db, 'HELP_EXPIRED', g, friend, helpersOf(r), date, r.id)
    if (agreed && r.savior_1_id) notify(db, 'HELP_FAILED', g, r.savior_1_id, [friend], date, r.id)
  }
}

/**
 * he_settle_player — close someone's days in one group before `today`, each the way it was at its own 4:00 AM: worked out
 * here or in another of their groups; then the cutoff of days they missed before; a scheduled rest; free skips; or MISSED.
 * `away`: they are only now back in this group. The clock never stopped. A day they worked out anywhere else, or cleared
 * there later, costs nothing here, but earns nothing either; and months they were away for bring no skips.
 */
export function settlePlayer(db: DemoDB, p: GroupPlayer, away: boolean, today: E.ISODate) {
  if (today < E.CHALLENGE_START || E.isOut(p.status)) return
  let day = E.addDays(p.settled_through, 1)
  if (!away) addWallet(db, p, day)
  for (; day < today && day <= E.CHALLENGE_END && !E.isOut(p.status); day = E.addDays(day, 1)) {
    const next = E.addDays(day, 1)
    if (!away || E.yearMonthOf(next) === E.yearMonthOf(today)) addWallet(db, p, next)
    countWorkout(db, p, day, away)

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
    notify(db, 'AUTO_SKIP', g, null, [u], day, null, { expiring: plan.fromExpiring, reserved: plan.fromBanked })
  } else missDay(db, p, log)
}

/** he_due_players — whose days have to be closed now, or who has no skips yet for this month. Only games that count. */
const isDue = (db: DemoDB, p: GroupPlayer, today: E.ISODate) =>
  !E.isOut(p.status) &&
  (p.settled_through < E.minDate(E.addDays(today, -1), E.CHALLENGE_END) ||
    (p.grace_deadline_date !== null && p.grace_deadline_date <= today) ||
    (E.isInChallenge(today) && !walletIn(db, p, E.yearMonthOf(today)))) &&
  inPlay(db, p.group_id, p.user_id)

/**
 * he_catch_up — close what is over, for everyone. It goes morning by morning, as if the app had been opened on each: what
 * someone did in one group can count in another, so all of their games have to be at the same day.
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
    addTx(db, groupId, userId, date, 'EXPIRING', log.expiring_skips_used, 'SKIP_RETURNED')
    addTx(db, groupId, userId, date, 'BANKED', log.banked_skips_used, 'SKIP_RETURNED')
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
  closeOwnRequest(db, log)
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
  const plan = E.payForMissed(
    E.fundsForMissed({
      missed: date,
      reserved: E.bankedOn(today, p.banked_skips, walletsOf(db, p)),
      expiringLeft: w?.expiring_skips_left ?? 0,
      scheduled: heldSkips(db, p, today),
    }),
    cancel,
  )
  if (!plan.affordable) throw new BackendError(`You're ${plan.short} skip${plan.short === 1 ? '' : 's'} short for that day`)
  if (w) w.expiring_skips_left -= plan.fromExpiring
  p.banked_skips -= plan.fromBanked
  const reason = E.skipCostOf(date) > 1 ? 'SKIP_BOSS_DAY' : 'SKIP_DAY'
  addTx(db, groupId, userId, date, 'EXPIRING', -plan.fromExpiring, reason)
  addTx(db, groupId, userId, date, 'BANKED', -plan.fromBanked, reason)
  for (const rest of rests) if (rest) Object.assign(rest, { skip_planned: false, updated_at: nowIso(db) })
  settleAsSkip(db, log, 'missed_skip', { expiring: plan.fromExpiring, reserved: plan.fromBanked })
  closeOwnRequest(db, log)
  backIfClear(db, p)
  // PICTURE/VIDEO OFF: awardVideoMonth(db, p, date)
}

/** ask_to_save(p_group_id, p_date) — ask the group to save the day I missed yesterday. Everyone's bell rings, once. */
export function askToSave(db: DemoDB, groupId: string, userId: string, date: E.ISODate) {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to ask for help in')
  const p = playerOf(db, groupId, userId)
  assertActive(db, p)
  const log = owedLogs(db, p).find((l) => l.log_date === date)
  if (!log || date !== E.addDays(todayIn(db), -1)) throw new BackendError('A missed day can only be saved on the day after it, until 4:00 AM')
  if (rescuesReceived(db, userId, E.yearMonthOf(date)) >= E.MAX_RESCUES_PER_MONTH) {
    throw new BackendError(`${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} monthly rescues used`)
  }
  if (log.save_asked_at) return
  log.save_asked_at = nowIso(db)
  log.updated_at = nowIso(db)
  notify(db, 'HELP_ASKED', groupId, userId, memberIds(db, groupId, userId), date)
}

/** rescue_missed_day(p_group_id, p_target_user_id, p_date, p_mode) — a friend's missed day, on the day after it. Calling this says my part is done. */
export function rescueMissedDay(db: DemoDB, callerId: string, groupId: string, targetId: string, date: E.ISODate, mode: E.RescueMode): RescueRequest {
  if (isPersonal(db, groupId)) throw new BackendError('Pick a group to help in')
  const me = playerOf(db, groupId, callerId)
  assertActive(db, me)
  if (targetId === callerId) throw new BackendError("You can't save yourself")
  if (!inGroup(db, groupId, targetId)) throw new BackendError('That friend is not in this group')
  const target = playerOf(db, groupId, targetId)
  assertActive(db, target)
  const today = todayIn(db)
  const ym = E.yearMonthOf(date)
  if (date !== E.addDays(today, -1)) throw new BackendError('A missed day can only be saved on the day after it, until 4:00 AM')
  const log = findLog(db, groupId, targetId, date)
  if (log?.status !== 'MISSED' || target.status === 'ACTIVE') throw new BackendError(`${accountOf(db, targetId).display_name} doesn't need saving for that day`)
  if (rescuesReceived(db, targetId, ym) >= E.MAX_RESCUES_PER_MONTH) {
    throw new BackendError(`${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} monthly rescues used`)
  }
  if (E.isInChallenge(today) && !E.isWorkoutDone(findLog(db, groupId, callerId, today)?.status)) {
    throw new BackendError('Finish your own workout of today first')
  }

  const load = E.loadFor(date)
  const shares = mode === 'SOLO' ? [load, 0] : E.coopShares(load)
  let r = db.rescues.find((x) => x.group_id === groupId && x.target_user_id === targetId && x.request_date === date && x.status === 'OPEN')
  if (!r) {
    r = addRescue(db, groupId, targetId, date, nowIso(db))
    Object.assign(r, { late: true, mode, savior_1_id: callerId, savior_1_share_units: shares[0], savior_2_share_units: shares[1] })
    if (mode === 'COOP') return r
  } else if (r.savior_1_id === callerId) {
    if (mode === 'COOP') return r
    // They did the other half as well.
    Object.assign(r, { mode, savior_1_share_units: shares[0], savior_2_share_units: shares[1] })
  } else {
    r.savior_2_id = callerId
    notify(db, 'HELP_JOINED', groupId, callerId, [r.savior_1_id], date, r.id)
  }

  applyTargets(log, E.missionFor(date, log.day_type))
  Object.assign(log, { status: 'SAVED', resolved_via: 'rescue', finished_at: nowIso(db), updated_at: nowIso(db) })
  for (const w of db.wallets) if (w.user_id === targetId && w.year_month === ym) w.rescues_received++
  if (r.mode === 'SOLO') {
    me.banked_skips += E.rescueBonusOf(date)
    addTx(db, groupId, callerId, date, 'BANKED', E.rescueBonusOf(date), 'RESCUE_SOLO', r.id)
    r.skip_recipient_id = callerId
  }
  r.status = 'COMPLETED'
  r.completed_at = nowIso(db)
  notify(db, 'RESCUED', groupId, callerId, [targetId], date, r.id)
  backIfClear(db, target)
  // PICTURE/VIDEO OFF: awardVideoMonth(db, target, date)
  return r
}

/** reinstate_member(p_group_id, p_target_user_id) — the owner brings someone back, with a Revived badge for good and the skips they had left. */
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
  notify(db, 'REINSTATED', groupId, userId, memberIds(db, groupId), null)
}

/** admin_set_member_status(…, 'ELIMINATED') — by group vote. */
export function eliminateMember(db: DemoDB, callerId: string, groupId: string, userId: string) {
  if (isPersonal(db, groupId) || accountOf(db, callerId).role !== 'admin' || !inGroup(db, groupId, callerId)) ownedGroup(db, callerId, groupId)
  if (!inGroup(db, groupId, userId)) throw new BackendError('That person is not in this group')
  eliminate(db, playerOf(db, groupId, userId), todayIn(db), db.now, 'Set by the group owner')
}
