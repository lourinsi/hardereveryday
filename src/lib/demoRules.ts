/**
 * In-memory mirror of the supabase/schema.sql RPCs, used by Local Demo Mode.
 * Every function mutates a DemoDB in place and enforces the same rules as the
 * SECURITY DEFINER Postgres functions (same names, same error cases).
 */
import * as E from './harderEveryday'
import {
  BackendError,
  type ActionResult,
  type DailyLog,
  type LogWorkoutInput,
  type MonthlyWallet,
  type Profile,
  type RescueRequest,
  type SkipTransaction,
} from './types'

export interface DemoDB {
  /** 4 = strength scored in thirds of a point (squat 1/3 pt); 3 was halves (squat 0.5 pt). */
  version: 4
  profiles: Profile[]
  wallets: MonthlyWallet[]
  logs: DailyLog[]
  rescues: RescueRequest[]
  transactions: SkipTransaction[]
  closures: Record<string, { statuses?: boolean; videos?: boolean }>
  /** Friends' (and autopilot) past days are finalized through this date. */
  simulatedThrough: E.ISODate | null
  nextTxId: number
}

const nowIso = () => new Date().toISOString()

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
  SAVED: 'saved',
  MISSED: 'missed',
}

const isClosedOut = (s: E.LogStatus) => s === 'SKIPPED' || s === 'SAVED' || s === 'MISSED'

// ---------------------------------------------------------------------------
// Row helpers
// ---------------------------------------------------------------------------

export function profileOf(db: DemoDB, id: string): Profile {
  const p = db.profiles.find((x) => x.id === id)
  if (!p) throw new BackendError('Member not found')
  return p
}

function assertActive(p: Profile) {
  if (p.status !== 'ACTIVE') throw new BackendError(`${p.display_name} is eliminated (owes libre food 🍕)`)
}

export function findLog(db: DemoDB, userId: string, date: E.ISODate): DailyLog | undefined {
  return db.logs.find((l) => l.user_id === userId && l.log_date === date)
}

/** Mirrors the he_daily_logs_defaults trigger: targets always follow (date, mode). */
function applyTargets(log: DailyLog, mission: E.Mission) {
  log.day_type = E.dayTypeOf(log.log_date)
  log.mode = mission.mode
  log.target_pushups = mission.family === 'STRENGTH' ? mission.target : 0
  log.target_tenths = mission.family === 'CARDIO_CORE' ? mission.target : 0
}

export function getOrCreateLog(db: DemoDB, userId: string, date: E.ISODate): DailyLog {
  const found = findLog(db, userId, date)
  if (found) return found
  const log: DailyLog = {
    user_id: userId,
    log_date: date,
    day_type: E.dayTypeOf(date),
    mode: 'REGULAR',
    target_pushups: 0,
    target_tenths: 0,
    status: 'PENDING',
    skip_planned: false,
    pullups: 0,
    pushups: 0,
    squats: 0,
    distance_km: 0,
    plank_seconds: 0,
    jumps: 0,
    video_posted: false,
    note: null,
    missed_video_reason: null,
    expiring_skips_used: 0,
    banked_skips_used: 0,
    rescue_carry_units: 0,
    finished_at: null,
    updated_at: nowIso(),
  }
  applyTargets(log, E.missionFor(date))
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

export const logMission = (log: DailyLog) => E.missionForValues(log.log_date, log.mode, logValues(log))
export const logUnits = (log: DailyLog) => E.missionUnits(logMission(log), logValues(log))

function walletOf(db: DemoDB, userId: string, ym: string): MonthlyWallet {
  const w = db.wallets.find((x) => x.user_id === userId && x.year_month === ym)
  if (!w) throw new BackendError(`No ${ym} wallet yet`)
  return w
}

export function addTx(
  db: DemoDB,
  userId: string,
  date: E.ISODate | null,
  bucket: E.SkipBucket,
  delta: number,
  reason: string,
  refId: string | null = null,
) {
  if (delta === 0) return
  db.transactions.push({ id: db.nextTxId++, user_id: userId, log_date: date, bucket, delta, reason, ref_id: refId, created_at: nowIso() })
}

const hasTx = (db: DemoDB, userId: string, reason: string, date?: E.ISODate) =>
  db.transactions.some((t) => t.user_id === userId && t.reason === reason && (date === undefined || t.log_date === date))

/** Sum of carry shares a savior has claimed in still-OPEN rescues that day. */
export function reservedUnits(db: DemoDB, userId: string, date: E.ISODate, excludeId?: string): number {
  return db.rescues
    .filter((r) => r.request_date === date && r.status === 'OPEN' && r.id !== excludeId)
    .reduce((sum, r) => sum + (r.savior_1_id === userId ? r.savior_1_share_units : 0) + (r.savior_2_id === userId ? r.savior_2_share_units : 0), 0)
}

function eliminate(db: DemoDB, userId: string, date: E.ISODate, reason: string) {
  const p = profileOf(db, userId)
  if (p.status === 'ELIMINATED') return
  p.status = 'ELIMINATED'
  p.eliminated_date = date
  p.eliminated_reason = reason
}

// ---------------------------------------------------------------------------
// RPC mirrors
// ---------------------------------------------------------------------------

/** ensure_wallets_for_month — backfills every month Jan..ym for ACTIVE members (4 expiring + 1 reserved). */
export function ensureWalletsThrough(db: DemoDB, ym: string) {
  if (!/^2027-(0[1-9]|1[0-2])$/.test(ym)) throw new BackendError(`Bad month ${ym}`)
  const target = Number(ym.slice(5, 7))
  for (let m = 1; m <= target; m++) {
    const month = `2027-${String(m).padStart(2, '0')}`
    const first = `${month}-01`
    for (const p of db.profiles) {
      if (p.status !== 'ACTIVE') continue
      let w = db.wallets.find((x) => x.user_id === p.id && x.year_month === month)
      if (!w) {
        w = { user_id: p.id, year_month: month, expiring_skips_left: E.EXPIRING_SKIPS_PER_MONTH, banked_granted: false, created_at: nowIso() }
        db.wallets.push(w)
        addTx(db, p.id, first, 'EXPIRING', E.EXPIRING_SKIPS_PER_MONTH, 'MONTHLY_EXPIRING')
      }
      if (!w.banked_granted) {
        w.banked_granted = true
        p.banked_skips += E.BANKED_SKIPS_PER_MONTH
        addTx(db, p.id, first, 'BANKED', E.BANKED_SKIPS_PER_MONTH, 'MONTHLY_BANKED')
      }
    }
  }
  // Retired by default (ENABLE_SEPT_GIFT). Idempotent through the append-only ledger.
  if (E.ENABLE_SEPT_GIFT && target >= 9) {
    for (const p of db.profiles) {
      if (p.status !== 'ACTIVE' || hasTx(db, p.id, 'SEPT_MIDWAY_GIFT')) continue
      p.banked_skips += E.SEPT_GIFT_SKIPS
      addTx(db, p.id, E.SEPT_GIFT_DATE, 'BANKED', E.SEPT_GIFT_SKIPS, 'SEPT_MIDWAY_GIFT')
    }
  }
}

export function walletState(db: DemoDB, userId: string, date: E.ISODate): E.WalletState {
  const w = db.wallets.find((x) => x.user_id === userId && x.year_month === E.yearMonthOf(date))
  return { expiringLeft: w?.expiring_skips_left ?? 0, banked: profileOf(db, userId).banked_skips }
}

/**
 * Mark a log finished. Only a Special Event pays a bonus — finishing a Regular
 * day earns nothing extra (the other way to earn skips is Save a Friend):
 *  SPECIAL_EVENT → SPECIAL_CLEARED, +3 reserved (once per member & day)
 *  REGULAR       → CLEARED
 */
function finishLog(db: DemoDB, userId: string, log: DailyLog, mission: E.Mission): ActionResult {
  log.finished_at ??= nowIso()
  if (mission.mode !== 'SPECIAL_EVENT') {
    log.status = 'CLEARED'
    return { status: log.status }
  }
  log.status = 'SPECIAL_CLEARED'
  if (hasTx(db, userId, 'SPECIAL_EVENT_BONUS', log.log_date)) return { status: log.status, specialBonus: 0 }
  profileOf(db, userId).banked_skips += E.SPECIAL_EVENT_BONUS
  addTx(db, userId, log.log_date, 'BANKED', E.SPECIAL_EVENT_BONUS, 'SPECIAL_EVENT_BONUS')
  return { status: log.status, specialBonus: E.SPECIAL_EVENT_BONUS }
}

/** log_workout(p_date, …, p_jumps, p_is_special_event, …, p_mark_finished) */
export function logWorkout(db: DemoDB, userId: string, input: LogWorkoutInput): ActionResult {
  const p = profileOf(db, userId)
  assertActive(p)
  const info = E.getDayInfo(input.date)
  const mode: E.DayMode = input.mode === 'SPECIAL_EVENT' ? 'SPECIAL_EVENT' : 'REGULAR'
  if (mode === 'SPECIAL_EVENT' && !info.isSpecialEvent) {
    throw new BackendError('Special Event is only on Days 100, 200 and 300')
  }
  ensureWalletsThrough(db, E.yearMonthOf(input.date))
  const log = getOrCreateLog(db, userId, input.date)
  if (isClosedOut(log.status)) throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  if (E.isWorkoutDone(log.status) && log.mode !== mode) {
    throw new BackendError(`You already finished today's ${log.mode === 'SPECIAL_EVENT' ? 'Special Event' : 'Regular workout'} — that choice is locked`)
  }
  if (input.markFinished && log.skip_planned) throw new BackendError('Untick your scheduled skip before finishing this workout')
  const reserved = reservedUnits(db, userId, input.date)
  if (mode === 'SPECIAL_EVENT' && (log.rescue_carry_units > 0 || reserved > 0)) {
    throw new BackendError("You're carrying a friend today — rescues use the Regular workout, so the Special Event is off")
  }
  const mission = E.missionForValues(input.date, mode, input.values)
  // Same as log_workout: the Special Event can't be split, so pull-ups / squats are refused, not dropped.
  if (E.exercisesFor(mission.family).some((d) => !mission.exercises.includes(d) && (input.values[d.key] ?? 0) > 0)) {
    throw new BackendError('The Special Event is push-ups only — no pull-ups or squats')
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
  const result = finishing ? finishLog(db, userId, log, mission) : { status: log.status }
  log.updated_at = nowIso()
  return result
}

/** use_skip(p_date) — 3 skips on boss days, 1 on Days 100/200/300 and normal days; expiring burns first. */
export function spendSkip(db: DemoDB, userId: string, date: E.ISODate, auto = false): ActionResult {
  const p = profileOf(db, userId)
  assertActive(p)
  ensureWalletsThrough(db, E.yearMonthOf(date))
  const log = getOrCreateLog(db, userId, date)
  if (log.status !== 'PENDING') throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  const w = walletOf(db, userId, E.yearMonthOf(date))
  const cost = E.skipCostOf(date)
  const boss = cost === E.BOSS_SKIP_COST
  const plan = E.planSkipSpend(cost, { expiringLeft: w.expiring_skips_left, banked: p.banked_skips })
  if (!plan.affordable) {
    throw new BackendError(boss ? `Month-End Boss Day: resting costs ${E.BOSS_SKIP_COST} skips` : 'No skips left')
  }
  w.expiring_skips_left -= plan.fromExpiring
  p.banked_skips -= plan.fromBanked
  log.status = 'SKIPPED'
  log.expiring_skips_used = plan.fromExpiring
  log.banked_skips_used = plan.fromBanked
  log.finished_at = nowIso()
  log.updated_at = nowIso()
  if (auto) log.note = 'Auto-skip at midnight'
  const reason = (boss ? 'SKIP_BOSS_DAY' : 'SKIP_DAY') + (auto ? '_AUTO' : '')
  addTx(db, userId, date, 'EXPIRING', -plan.fromExpiring, reason)
  addTx(db, userId, date, 'BANKED', -plan.fromBanked, reason)
  for (const r of db.rescues) {
    if (r.target_user_id === userId && r.request_date === date && r.status === 'OPEN') r.status = 'CANCELLED'
  }
  return { status: 'SKIPPED', message: `Rest day! −${cost} skip${cost > 1 ? 's' : ''}` }
}

export function setSkipPlanned(db: DemoDB, userId: string, date: E.ISODate, planned: boolean) {
  assertActive(profileOf(db, userId))
  const log = getOrCreateLog(db, userId, date)
  if (log.status !== 'PENDING') throw new BackendError(`This day is already ${STATUS_WORDS[log.status]}`)
  log.skip_planned = planned
  log.updated_at = nowIso()
}

export function setVideoPosted(db: DemoDB, userId: string, date: E.ISODate, posted: boolean) {
  assertActive(profileOf(db, userId))
  const log = getOrCreateLog(db, userId, date)
  if (log.status === 'MISSED') throw new BackendError('This day was missed')
  log.video_posted = posted
  log.updated_at = nowIso()
}

export function setMissedVideoReason(db: DemoDB, userId: string, date: E.ISODate, reason: string, today: E.ISODate) {
  const text = reason.trim()
  if (!text) throw new BackendError('Write a short reason')
  if (today < date || today > E.videoReasonDeadline(date)) throw new BackendError('Too late to explain this video')
  const log = getOrCreateLog(db, userId, date)
  log.missed_video_reason = text.slice(0, 280)
  log.updated_at = nowIso()
}

function rescueOf(db: DemoDB, id: string): RescueRequest {
  const r = db.rescues.find((x) => x.id === id)
  if (!r) throw new BackendError('Rescue not found')
  return r
}

/** request_rescue(p_target_user_id, p_date) — only when the target can't afford today's skip. */
export function requestRescue(db: DemoDB, callerId: string, targetId: string, date: E.ISODate): string {
  assertActive(profileOf(db, callerId))
  const target = profileOf(db, targetId)
  assertActive(target)
  if (!E.unlocksActive(date)) throw new BackendError('Save a Friend unlocks May 1, 2027')
  ensureWalletsThrough(db, E.yearMonthOf(date))
  const existing = db.rescues.find((r) => r.target_user_id === targetId && r.request_date === date && r.status !== 'CANCELLED')
  if (existing) return existing.id
  const log = getOrCreateLog(db, targetId, date)
  if (log.status !== 'PENDING') throw new BackendError(`${target.display_name}'s day is already ${STATUS_WORDS[log.status]}`)
  if (E.canAffordSkip(date, walletState(db, targetId, date))) {
    throw new BackendError(`${target.display_name} still has enough skips — no rescue needed`)
  }
  const r: RescueRequest = {
    id: uuid(),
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
    created_at: nowIso(),
    completed_at: null,
  }
  db.rescues.push(r)
  return r.id
}

function assertCanCarry(db: DemoDB, saviorId: string, date: E.ISODate) {
  const p = profileOf(db, saviorId)
  const own = findLog(db, saviorId, date)
  const you = p.id === 'me'
  if (own && isClosedOut(own.status)) {
    throw new BackendError(you ? 'You must do your own workout today to carry a friend' : `${p.display_name} didn't work out today`)
  }
  if (own?.mode === 'SPECIAL_EVENT') {
    throw new BackendError(
      you ? "You're on the Special Event today — rescues use the Regular workout" : `${p.display_name} is on the Special Event today`,
    )
  }
}

/** claim_rescue(p_request_id, p_mode) — first savior picks SOLO/COOP; a 2nd turns it COOP. */
export function claimRescue(db: DemoDB, callerId: string, requestId: string, mode: E.RescueMode) {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN') throw new BackendError('This rescue is closed')
  if (r.target_user_id === callerId) throw new BackendError("You can't carry yourself")
  assertActive(profileOf(db, callerId))
  assertCanCarry(db, callerId, r.request_date)
  const required = E.requiredUnitsFor(r.request_date)
  const [a, b] = E.coopShares(required)
  if (!r.savior_1_id || r.savior_1_id === callerId) {
    r.savior_1_id = callerId
    if (mode === 'SOLO' && !r.savior_2_id) {
      r.mode = 'SOLO'
      r.savior_1_share_units = required
      r.savior_2_share_units = 0
    } else {
      r.mode = 'COOP'
      r.savior_1_share_units = a
      r.savior_2_share_units = b
    }
  } else if (!r.savior_2_id && r.savior_1_id !== callerId) {
    r.savior_2_id = callerId
    r.mode = 'COOP'
    r.savior_1_share_units = a
    r.savior_2_share_units = b
  } else {
    throw new BackendError('This rescue already has two saviors')
  }
}

/** cancel_rescue — target cancels; a savior steps out (partner is promoted). */
export function cancelRescue(db: DemoDB, callerId: string, requestId: string) {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN') throw new BackendError('This rescue is closed')
  if (callerId === r.target_user_id) {
    r.status = 'CANCELLED'
  } else if (callerId === r.savior_2_id) {
    r.savior_2_id = null
  } else if (callerId === r.savior_1_id) {
    r.savior_1_id = r.savior_2_id
    r.savior_2_id = null
    if (!r.savior_1_id) {
      r.mode = 'SOLO'
      r.savior_1_share_units = 0
      r.savior_2_share_units = 0
    }
  } else {
    throw new BackendError('You are not part of this rescue')
  }
}

function commitCarry(db: DemoDB, saviorId: string, r: RescueRequest, share: number) {
  const p = profileOf(db, saviorId)
  assertActive(p)
  assertCanCarry(db, saviorId, r.request_date)
  const log = getOrCreateLog(db, saviorId, r.request_date)
  const capacity = E.carryCapacity({
    units: logUnits(log),
    requiredUnits: E.requiredUnitsFor(r.request_date),
    carryUnits: log.rescue_carry_units,
    reservedUnits: reservedUnits(db, saviorId, r.request_date, r.id),
  })
  if (capacity < share) {
    const who = p.id === 'me' ? 'You need' : `${p.display_name} needs`
    // capacity < 0 means their own 1× isn't done yet: that is part of what's still missing.
    throw new BackendError(`${who} ${E.formatUnits(log.day_type, share - capacity)} more to carry this load`)
  }
  return log
}

/** Saved players get SAVED on the Regular track — never the +3 Special Event bonus. */
function markSaved(db: DemoDB, r: RescueRequest) {
  const target = getOrCreateLog(db, r.target_user_id, r.request_date)
  if (target.status !== 'PENDING') throw new BackendError('Target day is already settled')
  applyTargets(target, E.missionFor(r.request_date))
  target.status = 'SAVED'
  target.finished_at = nowIso()
  target.updated_at = nowIso()
}

function assertParticipant(r: RescueRequest, callerId: string) {
  if (![r.target_user_id, r.savior_1_id, r.savior_2_id].includes(callerId)) {
    throw new BackendError('You are not part of this rescue')
  }
}

function settleCarry(log: DailyLog, share: number) {
  if (log.status === 'PENDING') {
    log.status = 'CLEARED'
    log.finished_at = nowIso()
  }
  log.rescue_carry_units += share
  log.updated_at = nowIso()
}

/** complete_rescue_solo — savior did own 1× + target's 1× → strictly +1 reserved to the savior. */
export function completeRescueSolo(db: DemoDB, callerId: string, requestId: string): ActionResult {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN' || r.mode !== 'SOLO' || !r.savior_1_id) throw new BackendError('Rescue is not ready')
  assertParticipant(r, callerId)
  if (!E.unlocksActive(r.request_date)) throw new BackendError('Save a Friend unlocks May 1, 2027')
  const log = commitCarry(db, r.savior_1_id, r, r.savior_1_share_units)
  markSaved(db, r)
  settleCarry(log, r.savior_1_share_units)
  profileOf(db, r.savior_1_id).banked_skips += E.RESCUE_BONUS
  addTx(db, r.savior_1_id, r.request_date, 'BANKED', E.RESCUE_BONUS, 'RESCUE_SOLO', r.id)
  r.skip_recipient_id = r.savior_1_id
  r.status = 'COMPLETED'
  r.completed_at = nowIso()
  return { message: 'Rescue complete! +1 reserved skip' }
}

/** complete_rescue_coop — both saviors did own 1× + their share. The single +1 waits for the target's pick. */
export function completeRescueCoop(db: DemoDB, callerId: string, requestId: string): ActionResult {
  const r = rescueOf(db, requestId)
  if (r.status !== 'OPEN' || r.mode !== 'COOP' || !r.savior_1_id || !r.savior_2_id) {
    throw new BackendError('Co-op rescue needs two saviors')
  }
  assertParticipant(r, callerId)
  if (!E.unlocksActive(r.request_date)) throw new BackendError('Save a Friend unlocks May 1, 2027')
  const l1 = commitCarry(db, r.savior_1_id, r, r.savior_1_share_units)
  const l2 = commitCarry(db, r.savior_2_id, r, r.savior_2_share_units)
  markSaved(db, r)
  settleCarry(l1, r.savior_1_share_units)
  settleCarry(l2, r.savior_2_share_units)
  r.status = 'COMPLETED'
  r.completed_at = nowIso()
  return { message: 'Co-op rescue complete! The saved friend picks who gets the +1 skip' }
}

/** award_coop_skip — strictly +1 reserved total, chosen by the saved friend. */
export function awardCoopSkip(db: DemoDB, callerId: string, requestId: string, recipientId: string, allowProxy: boolean) {
  const r = rescueOf(db, requestId)
  if (r.status !== 'COMPLETED' || r.mode !== 'COOP') throw new BackendError('Rescue is not a completed co-op')
  if (r.skip_recipient_id) throw new BackendError('The skip was already awarded')
  if (callerId !== r.target_user_id && !allowProxy) throw new BackendError('Only the saved friend picks')
  if (recipientId !== r.savior_1_id && recipientId !== r.savior_2_id) throw new BackendError('Pick one of the saviors')
  r.skip_recipient_id = recipientId
  profileOf(db, recipientId).banked_skips += E.RESCUE_BONUS
  addTx(db, recipientId, r.request_date, 'BANKED', E.RESCUE_BONUS, 'RESCUE_COOP', r.id)
}

export function confirmThankYou(db: DemoDB, callerId: string, requestId: string, fb: boolean, ig: boolean, allowProxy = false) {
  const r = rescueOf(db, requestId)
  if (r.target_user_id !== callerId && !allowProxy) throw new BackendError('Only the saved friend confirms the thank-you')
  if (r.status !== 'COMPLETED') throw new BackendError('Rescue not completed yet')
  r.fb_story_posted = fb
  r.ig_story_posted = ig
}

/**
 * close_day — settle a past day for everyone:
 *  planned skip (if affordable) → SKIPPED; saved progress that meets the target →
 *  finished exactly as tapping FINISHED (a Special Event still pays +3); else auto-skip if affordable,
 *  else MISSED → ELIMINATED. After the grace day: no video and no reason → ELIMINATED.
 */
export function closeDay(db: DemoDB, date: E.ISODate, today: E.ISODate) {
  if (!E.isInChallenge(date) || date >= today) return
  const c = (db.closures[date] ??= {})
  if (!c.statuses) {
    ensureWalletsThrough(db, E.yearMonthOf(date))
    for (const r of db.rescues) if (r.request_date === date && r.status === 'OPEN') r.status = 'CANCELLED'
    for (const p of db.profiles) {
      if (p.status !== 'ACTIVE') continue
      const log = getOrCreateLog(db, p.id, date)
      if (log.status !== 'PENDING') continue
      const affordable = E.canAffordSkip(date, walletState(db, p.id, date))
      if (log.skip_planned && affordable) {
        spendSkip(db, p.id, date, true)
        continue
      }
      const mission = logMission(log)
      const units = logUnits(log)
      if (units >= E.finishNeed(mission, log.rescue_carry_units)) {
        finishLog(db, p.id, log, mission)
        log.updated_at = nowIso()
      } else if (affordable) {
        spendSkip(db, p.id, date, true)
      } else {
        log.status = 'MISSED'
        log.updated_at = nowIso()
        eliminate(db, p.id, date, `Missed ${E.formatShortDate(date)} with no skips left & no rescue — owes libre food 🍕`)
      }
    }
    c.statuses = true
  }
  if (!c.videos && today > E.videoReasonDeadline(date)) {
    for (const p of db.profiles) {
      if (p.status !== 'ACTIVE') continue
      const log = findLog(db, p.id, date)
      if (log && E.isSettledStatus(log.status) && !log.video_posted && !log.missed_video_reason?.trim()) {
        eliminate(db, p.id, date, `No GC video or explanation for ${E.formatShortDate(date)} — owes libre food 🍕`)
      }
    }
    c.videos = true
  }
}

export function adminSetStatus(db: DemoDB, callerId: string, userId: string, status: E.MemberStatus, today: E.ISODate) {
  if (profileOf(db, callerId).role !== 'admin') throw new BackendError('Admins only')
  const p = profileOf(db, userId)
  p.status = status
  if (status === 'ACTIVE') {
    p.eliminated_date = null
    p.eliminated_reason = null
  } else {
    p.eliminated_date = today
    p.eliminated_reason = p.eliminated_reason ?? 'Set by admin'
  }
}
