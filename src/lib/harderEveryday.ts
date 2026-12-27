/**
 * Harder Everyday — pure, deterministic 2027 rule engine + 3-checkbox auto-balancer.
 *
 * Zero React / Supabase imports. Every date is an Asia/Manila (UTC+8, no DST) date
 * expressed as a 'YYYY-MM-DD' string, so browser timezones can never shift a day.
 * A challenge day runs until 4:00 AM the next morning (getEffectiveToday). Targets
 * are computed from the date — the 365 days are never stored. All scoring is integer-safe:
 *
 *   STRENGTH  strengthUnits = pullups*12 + pushups*3 + squats          (points × 3)
 *             (a squat is exactly 1/3 pt — 3 squats = 1 pt; shown rounded as 0.33)
 *   CARDIO    cardioPoints = distanceTenths*180 + plankSeconds*20 + jumps*9
 *             (LCM(1, 9, 20) = 180: 0.1 km = 9 sec plank = 20 jumps)
 *
 * supabase/schema.sql mirrors this file 1:1 (he_* helpers + RPCs).
 */

// ---------------------------------------------------------------------------
// Policy flags — if you flip one, flip its twin in supabase/schema.sql too
// (he_policy_sept_gift / he_policy_special_cardio_alt) so client and server agree.
// ---------------------------------------------------------------------------

/** Retired one-time +3 reserved-skip gift on Sept 1 (replaced by the earned Special Event bonuses). */
export const ENABLE_SEPT_GIFT = false
/**
 * When true, Special Event days also accept a cardio alternative for the +3
 * bonus: the day number in tenths of a km (Day 100 = 10.0 km, 200 = 20.0 km,
 * 300 = 30.0 km) with the usual run / plank / jumps mix.
 */
export const SPECIAL_EVENT_ALLOW_CARDIO_ALT = false

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const CHALLENGE_YEAR = 2027
export const TIMEZONE = 'Asia/Manila'
export const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000
export const CHALLENGE_START = '2027-01-01'
export const CHALLENGE_END = '2027-12-31'
export const SEPT_GIFT_DATE = '2027-09-01'
export const SEPT_GIFT_SKIPS = 3
export const EXPIRING_SKIPS_PER_MONTH = 4
/** Reserved skips are stored as "banked" in the database (banked_skips, bucket BANKED). */
export const BANKED_SKIPS_PER_MONTH = 1
/** The only days that can earn the flat +3 reserved-skip bonus. */
export const SPECIAL_EVENT_DAYS = [100, 200, 300] as const
export const SPECIAL_EVENT_BONUS = 3
/** Resting on a Month-End Boss Day (the last 2 days of each month) costs this many skips. Twin of he_skip_cost. */
export const BOSS_SKIP_COST = 2
export const RESCUE_BONUS = 1
/** A missed day can be saved by friends this many times a month, over all of someone's groups. Twin of he_max_rescues. */
export const MAX_RESCUES_PER_MONTH = 2
/** Full challenge days after a missed one to sort it out, once a month. */
export const GRACE_DAYS = 3
/** Shortest note that clears a missed day by itself. */
export const GRACE_NOTE_MIN = 3
/** Reserved skips for a perfect month: every day of it worked out, no skips used. */
export const PERFECT_MONTH_BONUS = 1
/** Strength scores in thirds of a point so a squat (1/3 pt) stays integer-exact: push-up 3, pull-up 12, squat 1. */
export const STRENGTH_UNITS_PER_POINT = 3
/** Instant of Jan 1, 2027 00:00 in Manila (= Dec 31, 2026 16:00 UTC). */
export const LAUNCH_INSTANT_MS = Date.UTC(2027, 0, 1) - MANILA_OFFSET_MS
const DAY_MS = 86_400_000
/** Challenge days end at 4:00 AM the next morning, so a late-night workout still counts for the day before. */
const ROLLOVER_MS = 4 * 60 * 60 * 1000
/** The cutoff in words. */
export const CUTOFF = '4:00 AM'
/** The evening reminders start at 9:00 PM in Manila: this long before the day closes. */
export const EVENING_MS = 7 * 60 * 60 * 1000

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3))
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ISODate = string
export type DayType = 'STRENGTH' | 'CARDIO_CORE'
/** REGULAR = the day's own workout; SPECIAL_EVENT = Days 100/200/300 bonus workout. */
export type DayMode = 'REGULAR' | 'SPECIAL_EVENT'
export type LogStatus = 'PENDING' | 'CLEARED' | 'SPECIAL_CLEARED' | 'SKIPPED' | 'SAVED' | 'MISSED'
export type SkipBucket = 'EXPIRING' | 'BANKED'
/** GRACE and LAST_CHANCE: still in the game, but with a missed day to sort out before a cutoff. */
export type MemberStatus = 'ACTIVE' | 'GRACE' | 'LAST_CHANCE' | 'ELIMINATED'
/** How a day got settled. 'elsewhere': worked out in another group while they were away from this one. */
export type ResolvedVia = 'normal' | 'skip' | 'auto_skip' | 'pulled_scheduled_skip' | 'rescue' | 'grace_self' | 'elsewhere'
export type RescueMode = 'SOLO' | 'COOP'
export type RescueStatus = 'OPEN' | 'COMPLETED' | 'CANCELLED'

export type StrengthKey = 'pushups' | 'pullups' | 'squats'
export type CardioKey = 'distanceTenths' | 'plankSeconds' | 'jumps'
export type ExerciseKey = StrengthKey | CardioKey

/** All values are non-negative integers (distance in tenths of a km, plank in seconds). */
export interface WorkoutValues {
  pushups: number
  pullups: number
  squats: number
  distanceTenths: number
  plankSeconds: number
  jumps: number
}

export interface ExerciseDef {
  key: ExerciseKey
  family: DayType
  label: string
  /** Short unit shown next to the label, e.g. "km" or "M:SS". */
  unitHint?: string
  /** Scaled integer units contributed by ONE step of `value`. */
  unitValue: number
  /** Stepper +/- increment (in value units). */
  step: number
  rateLabel: string
  singular: string
  plural: string
}

export interface DayInfo {
  date: ISODate
  monthIndex: number
  dayOfMonth: number
  daysInMonth: number
  dayOfYear: number
  weekday: number
  /** True day-of-year parity: odd = STRENGTH, even = CARDIO_CORE. Skips never shift it. */
  dayType: DayType
  /** Last 2 days of every month: target = the month's final day-of-year; resting costs BOSS_SKIP_COST skips. */
  isBoss: boolean
  /** Day-of-year of the month's last day (Jan = 31 … Dec = 365). */
  doyOfMonthEnd: number
  /** Regular target on STRENGTH days (push-ups), else 0. */
  targetPushups: number
  /** Regular target on CARDIO_CORE days (tenths of a km), else 0. */
  targetTenths: number
  /** 1× requirement of the REGULAR mission in scaled integer units. */
  requiredUnits: number
  skipCost: 1 | typeof BOSS_SKIP_COST
  /** Only true while ENABLE_SEPT_GIFT is on. */
  isSeptGiftDay: boolean
  /** Days 100 / 200 / 300 — the only days that can earn +3 reserved skips. */
  isSpecialEvent: boolean
  /** Special Event push-up target (100 / 200 / 300), else 0. */
  specialPushups: number
  /** First normal day of the month: push-ups (monthIndex*10 + 1) and tenths (monthIndex*10). */
  monthStartPushups: number
  monthStartTenths: number
}

/** What actually has to be done on a date in a given mode. */
export interface Mission {
  date: ISODate
  mode: DayMode
  /** Exercise family that scores this mission. */
  family: DayType
  /** 1× target: push-ups (STRENGTH family) or tenths of a km (CARDIO_CORE family). */
  target: number
  /** 1× requirement in scaled integer units. */
  requiredUnits: number
  /** Reserved skips granted for clearing (Special Event: +3, otherwise 0). */
  clearBonus: number
  /**
   * The exercises that count: the family's three (mix & match), or push-ups alone for a
   * Special Event — it can't be split into pull-ups or squats.
   */
  exercises: readonly ExerciseDef[]
}

export interface WalletState {
  expiringLeft: number
  banked: number
}

// ---------------------------------------------------------------------------
// Date utilities (string based, UTC arithmetic only — never local time)
// ---------------------------------------------------------------------------

const pad2 = (n: number) => String(n).padStart(2, '0')

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function daysInMonth(year: number, monthIndex: number): number {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return lengths[monthIndex]
}

export function toISODate(year: number, monthIndex: number, day: number): ISODate {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`
}

export function parseISODate(iso: ISODate): { year: number; monthIndex: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) throw new Error(`Invalid date: ${iso}`)
  const year = Number(m[1])
  const monthIndex = Number(m[2]) - 1
  const day = Number(m[3])
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > daysInMonth(year, monthIndex)) {
    throw new Error(`Invalid date: ${iso}`)
  }
  return { year, monthIndex, day }
}

export function isValidISODate(iso: string): boolean {
  try {
    parseISODate(iso)
    return true
  } catch {
    return false
  }
}

function utcMs(iso: ISODate): number {
  const { year, monthIndex, day } = parseISODate(iso)
  return Date.UTC(year, monthIndex, day)
}

function fromUtcMs(ms: number): ISODate {
  const d = new Date(ms)
  return toISODate(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
}

export function addDays(iso: ISODate, days: number): ISODate {
  return fromUtcMs(utcMs(iso) + days * DAY_MS)
}

/** Whole days from `a` to `b` (b - a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((utcMs(b) - utcMs(a)) / DAY_MS)
}

export const compareDates = (a: ISODate, b: ISODate) => (a < b ? -1 : a > b ? 1 : 0)
export const minDate = (a: ISODate, b: ISODate) => (a <= b ? a : b)
export const maxDate = (a: ISODate, b: ISODate) => (a >= b ? a : b)

export function dayOfYear(iso: ISODate): number {
  const { year } = parseISODate(iso)
  return diffDays(toISODate(year, 0, 1), iso) + 1
}

export function dateFromDayOfYear(n: number, year = CHALLENGE_YEAR): ISODate {
  return addDays(toISODate(year, 0, 1), n - 1)
}

export const weekdayOf = (iso: ISODate) => new Date(utcMs(iso)).getUTCDay()
export const yearMonthOf = (iso: ISODate) => iso.slice(0, 7)
export const isInChallenge = (iso: ISODate) => iso >= CHALLENGE_START && iso <= CHALLENGE_END
export const clampToChallenge = (iso: ISODate) => minDate(maxDate(iso, CHALLENGE_START), CHALLENGE_END)

/** The date on a calendar in Manila at a given instant: only to say when something happened. Rules go by getEffectiveToday. */
export function manilaDate(nowMs: number = Date.now()): ISODate {
  return fromUtcMs(Math.floor((nowMs + MANILA_OFFSET_MS) / DAY_MS) * DAY_MS)
}

/**
 * The challenge day it is: the Manila date 4 hours ago, so until 4:00 AM it is still the day before. Only Day 1 opens
 * at midnight sharp, which makes it 28 hours long. Twin of he_effective_today in supabase/schema.sql.
 */
export function getEffectiveToday(nowMs: number = Date.now()): ISODate {
  const day = manilaDate(nowMs - ROLLOVER_MS)
  return nowMs >= LAUNCH_INSTANT_MS ? maxDate(day, CHALLENGE_START) : day
}

/** The instant a challenge day closes: 4:00 AM in Manila the next morning. */
export const closesAt = (iso: ISODate): number => utcMs(iso) + DAY_MS + ROLLOVER_MS - MANILA_OFFSET_MS

export const msUntilRollover = (nowMs: number = Date.now()) => closesAt(getEffectiveToday(nowMs)) - nowMs

/** Between midnight and 4:00 AM: the calendar has moved on, the challenge day hasn't. */
export const isLateNight = (nowMs: number = Date.now()) => manilaDate(nowMs) > getEffectiveToday(nowMs)

/** From 9:00 PM until the challenge day closes: time to remind whoever isn't done yet. */
export const isEvening = (nowMs: number = Date.now()) => msUntilRollover(nowMs) <= EVENING_MS

export const msUntilLaunch = (nowMs: number = Date.now()) => Math.max(0, LAUNCH_INSTANT_MS - nowMs)

export function splitDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}

export function formatClock(ms: number): string {
  const { days, hours, minutes, seconds } = splitDuration(ms)
  const hh = days * 24 + hours
  return `${pad2(hh)}:${pad2(minutes)}:${pad2(seconds)}`
}

export function formatLongDate(iso: ISODate): string {
  const { monthIndex, day } = parseISODate(iso)
  return `${MONTH_NAMES[monthIndex]} ${day}`
}

export function formatShortDate(iso: ISODate): string {
  const { monthIndex, day } = parseISODate(iso)
  return `${MONTH_SHORT[monthIndex]} ${day}`
}

export const formatWeekdayDate = (iso: ISODate) => `${WEEKDAY_SHORT[weekdayOf(iso)]}, ${formatShortDate(iso)}`

/** A cutoff: "Apr 15 · 4:00 AM". */
export const formatCutoff = (iso: ISODate) => `${formatShortDate(iso)} · ${CUTOFF}`

// ---------------------------------------------------------------------------
// Daily targets
// ---------------------------------------------------------------------------

export const ceilDiv = (a: number, b: number) => (a <= 0 ? 0 : Math.floor((a + b - 1) / b))

export const dayTypeOf = (iso: ISODate): DayType => (dayOfYear(iso) % 2 === 1 ? 'STRENGTH' : 'CARDIO_CORE')

/** Month-End Boss Days: the last 2 days of every month. */
export function isBossDay(iso: ISODate): boolean {
  const { year, monthIndex, day } = parseISODate(iso)
  return day >= daysInMonth(year, monthIndex) - 1
}

export function doyOfMonthEnd(iso: ISODate): number {
  const { year, monthIndex } = parseISODate(iso)
  return dayOfYear(toISODate(year, monthIndex, daysInMonth(year, monthIndex)))
}

/**
 * Regular target for the day's own type.
 *  Normal days  — STRENGTH: monthIndex*10 + dayOfMonth push-ups
 *               — CARDIO:   monthIndex*10 + (dayOfMonth - 1) tenths of a km
 *  Boss days    — the month's final day-of-year (push-ups or tenths, by parity)
 */
export function regularTarget(iso: ISODate): number {
  if (isBossDay(iso)) return doyOfMonthEnd(iso)
  const { monthIndex, day } = parseISODate(iso)
  return dayTypeOf(iso) === 'STRENGTH' ? monthIndex * 10 + day : monthIndex * 10 + (day - 1)
}

export const isSpecialEventDay = (iso: ISODate) => (SPECIAL_EVENT_DAYS as readonly number[]).includes(dayOfYear(iso))

/** Boss days cost BOSS_SKIP_COST; Days 100/200/300 (never month-end in 2027) and every other day cost 1. */
export const skipCostOf = (iso: ISODate): 1 | typeof BOSS_SKIP_COST => (isSpecialEventDay(iso) ? 1 : isBossDay(iso) ? BOSS_SKIP_COST : 1)
export const isSeptGiftDay = (iso: ISODate) => ENABLE_SEPT_GIFT && iso === SEPT_GIFT_DATE

export const unitsForTarget = (family: DayType, target: number) => (family === 'STRENGTH' ? target * STRENGTH_UNITS_PER_POINT : target * 180)

export function getDayInfo(iso: ISODate): DayInfo {
  const { year, monthIndex, day } = parseISODate(iso)
  const dayType = dayTypeOf(iso)
  const target = regularTarget(iso)
  const doy = dayOfYear(iso)
  const special = isSpecialEventDay(iso)
  return {
    date: iso,
    monthIndex,
    dayOfMonth: day,
    daysInMonth: daysInMonth(year, monthIndex),
    dayOfYear: doy,
    weekday: weekdayOf(iso),
    dayType,
    isBoss: isBossDay(iso),
    doyOfMonthEnd: doyOfMonthEnd(iso),
    targetPushups: dayType === 'STRENGTH' ? target : 0,
    targetTenths: dayType === 'CARDIO_CORE' ? target : 0,
    requiredUnits: unitsForTarget(dayType, target),
    skipCost: skipCostOf(iso),
    isSeptGiftDay: isSeptGiftDay(iso),
    isSpecialEvent: special,
    specialPushups: special ? doy : 0,
    monthStartPushups: monthIndex * 10 + 1,
    monthStartTenths: monthIndex * 10,
  }
}

/**
 * The mission for a date. REGULAR follows DOY parity (+ boss override).
 * SPECIAL_EVENT (Days 100/200/300 only) is `dayOfYear` push-ups via the
 * strength mix — or, with SPECIAL_EVENT_ALLOW_CARDIO_ALT, `dayOfYear` tenths.
 */
export function missionFor(iso: ISODate, mode: DayMode = 'REGULAR', family?: DayType): Mission {
  const info = getDayInfo(iso)
  if (mode === 'SPECIAL_EVENT') {
    if (!info.isSpecialEvent) throw new Error('Special Event is only on Days 100, 200 and 300')
    const fam: DayType = family === 'CARDIO_CORE' && SPECIAL_EVENT_ALLOW_CARDIO_ALT ? 'CARDIO_CORE' : 'STRENGTH'
    return {
      date: iso,
      mode,
      family: fam,
      target: info.dayOfYear,
      requiredUnits: unitsForTarget(fam, info.dayOfYear),
      clearBonus: SPECIAL_EVENT_BONUS,
      exercises: fam === 'STRENGTH' ? SPECIAL_EVENT_EXERCISES : CARDIO_EXERCISES,
    }
  }
  const target = info.dayType === 'STRENGTH' ? info.targetPushups : info.targetTenths
  return {
    date: iso,
    mode: 'REGULAR',
    family: info.dayType,
    target,
    requiredUnits: info.requiredUnits,
    clearBonus: 0,
    exercises: exercisesFor(info.dayType),
  }
}

/** Regular 1× requirement in scaled units (rescue loads always use this). */
export const requiredUnitsFor = (iso: ISODate) => getDayInfo(iso).requiredUnits

// ---------------------------------------------------------------------------
// Exercises & scoring
// ---------------------------------------------------------------------------

export const STRENGTH_EXERCISES: readonly ExerciseDef[] = [
  { key: 'pushups', family: 'STRENGTH', label: 'Push-ups', unitValue: 3, step: 1, rateLabel: '1 pt each', singular: 'push-up', plural: 'push-ups' },
  { key: 'pullups', family: 'STRENGTH', label: 'Pull-ups', unitValue: 12, step: 1, rateLabel: '4 pts each', singular: 'pull-up', plural: 'pull-ups' },
  { key: 'squats', family: 'STRENGTH', label: 'Squats', unitValue: 1, step: 1, rateLabel: '0.33 pt each · 3 = 1 pt', singular: 'squat', plural: 'squats' },
]

export const CARDIO_EXERCISES: readonly ExerciseDef[] = [
  { key: 'distanceTenths', family: 'CARDIO_CORE', label: 'Run / Walk', unitHint: 'km', unitValue: 180, step: 1, rateLabel: '0.1 km steps · walk or run', singular: 'km', plural: 'km' },
  { key: 'plankSeconds', family: 'CARDIO_CORE', label: 'Plank', unitHint: 'M:SS', unitValue: 20, step: 9, rateLabel: '9 sec = 0.1 km', singular: 'plank', plural: 'plank' },
  { key: 'jumps', family: 'CARDIO_CORE', label: 'Skip Rope / Jumping Jacks', unitHint: 'jumps', unitValue: 9, step: 20, rateLabel: '20 jumps = 0.1 km', singular: 'jump', plural: 'jumps' },
]

const ALL_EXERCISES = [...STRENGTH_EXERCISES, ...CARDIO_EXERCISES]
export const exercisesFor = (family: DayType) => (family === 'STRENGTH' ? STRENGTH_EXERCISES : CARDIO_EXERCISES)
/** A Special Event done as strength is the day number in push-ups — no splitting into pull-ups or squats. */
export const SPECIAL_EVENT_EXERCISES: readonly ExerciseDef[] = STRENGTH_EXERCISES.filter((d) => d.key === 'pushups')
export const exerciseDef = (key: ExerciseKey) => ALL_EXERCISES.find((e) => e.key === key) as ExerciseDef

export const emptyWorkout = (): WorkoutValues => ({ pushups: 0, pullups: 0, squats: 0, distanceTenths: 0, plankSeconds: 0, jumps: 0 })

export const strengthUnits = (v: Pick<WorkoutValues, StrengthKey>) => v.pullups * 12 + v.pushups * 3 + v.squats
export const cardioPoints = (v: Pick<WorkoutValues, CardioKey>) => v.distanceTenths * 180 + v.plankSeconds * 20 + v.jumps * 9
export const workoutUnits = (family: DayType, v: WorkoutValues) =>
  family === 'STRENGTH' ? strengthUnits(v) : cardioPoints(v)

/** Units toward a mission: only its own exercises count (a Special Event ignores pull-ups and squats). */
export const missionUnits = (mission: Mission, v: WorkoutValues) =>
  mission.exercises.reduce((sum, d) => sum + v[d.key] * d.unitValue, 0)

/** Matches SQL: round(distance_km * 10)::int (numeric(5,1) is already exact). */
export const kmToTenths = (km: number) => Math.round(km * 10)
export const tenthsToKm = (tenths: number) => Math.round(tenths) / 10

/** Which family a saved Special Event log is scored in (cardio only with the policy flag). */
export function specialFamilyOf(v: WorkoutValues): DayType {
  if (!SPECIAL_EVENT_ALLOW_CARDIO_ALT) return 'STRENGTH'
  return strengthUnits(v) === 0 && cardioPoints(v) > 0 ? 'CARDIO_CORE' : 'STRENGTH'
}

/** Mission for stored values (resolves the Special Event family from the values). */
export function missionForValues(iso: ISODate, mode: DayMode, v: WorkoutValues): Mission {
  return mode === 'SPECIAL_EVENT' ? missionFor(iso, mode, specialFamilyOf(v)) : missionFor(iso, 'REGULAR')
}

/** Clamp to integers 0..99,999 and zero every exercise the mission doesn't count. */
export function sanitizeWorkout(mission: Mission, v: Partial<WorkoutValues>): WorkoutValues {
  const n = (x: number | undefined) => (Number.isFinite(x) ? Math.max(0, Math.min(99_999, Math.round(x as number))) : 0)
  const out = emptyWorkout()
  for (const def of mission.exercises) out[def.key] = n(v[def.key])
  return out
}

export interface WorkoutEvaluation {
  units: number
  required: number
  percent: number
  cleared: boolean
}

export function evaluateWorkout(mission: Mission, v: WorkoutValues): WorkoutEvaluation {
  const units = missionUnits(mission, v)
  const required = mission.requiredUnits
  return {
    units,
    required,
    percent: required > 0 ? Math.floor((units * 100) / required) : 0,
    cleared: units >= required,
  }
}

/** Reps / tenths / seconds needed if ONE exercise covers `multiplier`× the mission. */
export function singleExerciseTarget(mission: Mission, key: ExerciseKey, multiplier = 1): number {
  return ceilDiv(mission.requiredUnits * multiplier, exerciseDef(key).unitValue)
}

// ---------------------------------------------------------------------------
// Auto-balancer (3-checkbox splitter)
// ---------------------------------------------------------------------------

/**
 * Split `total` units across `defs` proportionally to `weights` using integer
 * math. Coarsest exercises are allocated first (floored), and the finest
 * exercise absorbs the remainder rounded UP — so the result always meets the
 * target (never short) with the smallest overshoot (< one rep of the finest).
 */
function allocate(defs: readonly ExerciseDef[], weights: readonly number[], total: number): Map<ExerciseKey, number> {
  const order = defs
    .map((def, i) => ({ def, weight: Math.max(0, weights[i] ?? 0) }))
    .sort((a, b) => b.def.unitValue - a.def.unitValue)
  if (order.every((o) => o.weight === 0)) order.forEach((o) => (o.weight = 1))
  const out = new Map<ExerciseKey, number>()
  let remaining = Math.max(0, total)
  let weightLeft = order.reduce((s, o) => s + o.weight, 0)
  order.forEach((o, i) => {
    const unit = o.def.unitValue
    if (remaining <= 0) {
      out.set(o.def.key, 0)
    } else if (i === order.length - 1) {
      out.set(o.def.key, ceilDiv(remaining, unit))
      remaining = 0
    } else {
      const share = weightLeft > 0 ? (remaining * o.weight) / weightLeft : 0
      const reps = Math.min(Math.floor(share / unit), Math.floor(remaining / unit))
      out.set(o.def.key, reps)
      remaining -= reps * unit
    }
    weightLeft -= o.weight
  })
  return out
}

function applyAllocation(base: WorkoutValues, alloc: Map<ExerciseKey, number>): WorkoutValues {
  const next = { ...base }
  alloc.forEach((value, key) => (next[key] = value))
  return next
}

/** Zero the family's unchecked rows; values of the other family are kept as-is. */
function zeroUnchecked(family: DayType, values: WorkoutValues, checked: readonly ExerciseKey[]): WorkoutValues {
  const next = { ...values }
  for (const def of exercisesFor(family)) if (!checked.includes(def.key)) next[def.key] = 0
  return next
}

const defsFor = (family: DayType, keys: readonly ExerciseKey[]) => exercisesFor(family).filter((d) => keys.includes(d.key))

/** Fresh equal split of `totalUnits` across the checked exercises of `family`. */
export function autoFill(
  family: DayType,
  checked: readonly ExerciseKey[],
  totalUnits: number,
  base: WorkoutValues = emptyWorkout(),
): WorkoutValues {
  const cleared = zeroUnchecked(family, base, [])
  const defs = defsFor(family, checked)
  if (defs.length === 0) return cleared
  return applyAllocation(cleared, allocate(defs, defs.map(() => 1), totalUnits))
}

/**
 * The user set `changedKey` to `newValue`: keep it, then recompute the other
 * checked rows (by their current ratio) so the total lands on `totalUnits`.
 */
export function rebalance(
  family: DayType,
  values: WorkoutValues,
  checked: readonly ExerciseKey[],
  changedKey: ExerciseKey,
  newValue: number,
  totalUnits: number,
): WorkoutValues {
  const next = zeroUnchecked(family, { ...values, [changedKey]: Math.max(0, Math.round(newValue)) }, checked)
  const others = defsFor(family, checked).filter((d) => d.key !== changedKey)
  if (others.length === 0) return next
  const fixedUnits = next[changedKey] * exerciseDef(changedKey).unitValue
  const weights = others.map((d) => values[d.key] * d.unitValue)
  return applyAllocation(next, allocate(others, weights, totalUnits - fixedUnits))
}

/** A box was unchecked (or the target changed): zero unchecked rows and refill the checked ones. */
export function redistribute(
  family: DayType,
  values: WorkoutValues,
  checked: readonly ExerciseKey[],
  totalUnits: number,
): WorkoutValues {
  const next = zeroUnchecked(family, values, checked)
  const defs = defsFor(family, checked)
  if (defs.length === 0) return next
  return applyAllocation(next, allocate(defs, defs.map((d) => next[d.key] * d.unitValue), totalUnits))
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatPlank(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`
}

export const formatCount = (n: number) => Math.max(0, Math.round(n)).toLocaleString('en-US')

/** "0.1 km", "36.5 km", "1,408.9 km" (display only — stepper inputs use formatExerciseValue). */
export const formatKm = (tenths: number) =>
  `${(Math.max(0, Math.round(tenths)) / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`

/** Cardio points → km ("1.0", or "0.25" when not a whole 0.1 km). */
export function formatKmUnits(units: number): string {
  const u = Math.max(0, units)
  return u % 180 === 0 ? (u / 1800).toFixed(1) : (u / 1800).toFixed(2)
}

/** Strength units (thirds of a point) → points string, rounded to 2 decimals: "15", "15.33", "0.67". */
export function formatPoints(units: number): string {
  const u = Math.max(0, units)
  return u % STRENGTH_UNITS_PER_POINT === 0 ? String(u / STRENGTH_UNITS_PER_POINT) : (u / STRENGTH_UNITS_PER_POINT).toFixed(2)
}

/** Units → human amount in the family's main currency. */
export function formatUnits(family: DayType, units: number): string {
  return family === 'STRENGTH' ? `${formatPoints(units)} pts` : `${formatKmUnits(units)} km`
}

export function formatExerciseValue(key: ExerciseKey, value: number): string {
  if (key === 'distanceTenths') return (value / 10).toFixed(1)
  if (key === 'plankSeconds') return formatPlank(value)
  return String(value)
}

/** Parse what a user typed into a stepper input back into integer value units. */
export function parseExerciseInput(key: ExerciseKey, raw: string): number | null {
  const text = raw.trim().replace(/,/g, key === 'distanceTenths' ? '.' : '')
  if (text === '') return 0
  if (key === 'plankSeconds') {
    const mmss = /^(\d{1,3}):([0-5]?\d)$/.exec(text)
    if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2])
    const n = Number(text)
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
  }
  const n = Number(text)
  if (!Number.isFinite(n) || n < 0) return null
  return key === 'distanceTenths' ? kmToTenths(n) : Math.round(n)
}

/** "12 push-ups + 2 pull-ups" / "1.0 km + 0:45 plank + 100 jumps" for one family. */
export function summarizeWorkout(family: DayType, v: WorkoutValues): string {
  const parts: string[] = []
  if (family === 'STRENGTH') {
    for (const d of STRENGTH_EXERCISES) {
      const n = v[d.key]
      if (n > 0) parts.push(`${formatCount(n)} ${n === 1 ? d.singular : d.plural}`)
    }
  } else {
    if (v.distanceTenths > 0) parts.push(formatKm(v.distanceTenths))
    if (v.plankSeconds > 0) parts.push(`${formatPlank(v.plankSeconds)} plank`)
    if (v.jumps > 0) parts.push(`${formatCount(v.jumps)} ${v.jumps === 1 ? 'jump' : 'jumps'}`)
  }
  return parts.join(' + ')
}

/** "31 PUSH-UPS!" / "3.1 KM!" */
export function missionHeadline(mission: Mission, multiplier = 1): string {
  const t = mission.target * multiplier
  return mission.family === 'STRENGTH' ? `${formatCount(t)} PUSH-UP${t === 1 ? '' : 'S'}!` : `${(t / 10).toFixed(1)} KM!`
}

/** "31 push-ups", "3.1 km" — plain target text. */
export function targetText(family: DayType, target: number): string {
  return family === 'STRENGTH' ? `${formatCount(target)} push-up${target === 1 ? '' : 's'}` : formatKm(target)
}

/** Pure single-exercise equivalents: ["31 push-ups", "8 pull-ups", "93 squats"] (a Special Event: ["100 push-ups"]). */
export function missionEquivalents(mission: Mission, multiplier = 1): string[] {
  if (mission.family === 'STRENGTH') {
    return mission.exercises.map((d) => {
      const n = singleExerciseTarget(mission, d.key, multiplier)
      return `${formatCount(n)} ${n === 1 ? d.singular : d.plural}`
    })
  }
  const tenths = mission.target * multiplier
  return [`${formatKm(tenths)} run/walk`, `${formatPlank(tenths * 9)} plank`, `${formatCount(tenths * 20)} jumps`]
}

// ---------------------------------------------------------------------------
// Skip economy, rescues & accountability
// ---------------------------------------------------------------------------

export const totalSkips = (w: WalletState) => w.expiringLeft + w.banked

/**
 * Reserved skips someone can use on a day. A month's skip counts from its 1st: one that is already there for a
 * later month doesn't yet. That happens when a month's last day is closed after the next one has begun, and
 * while testing jumps around in time.
 */
export function bankedOn(iso: ISODate, banked: number, wallets: readonly { year_month: string; banked_granted: boolean }[]): number {
  const later = wallets.filter((w) => w.banked_granted && w.year_month > yearMonthOf(iso)).length
  return Math.max(0, banked - later * BANKED_SKIPS_PER_MONTH)
}

/** Expiring skips always burn first; reserved covers the rest (mixing allowed on Boss Days). */
export function planSkipSpend(cost: number, wallet: WalletState) {
  const fromExpiring = Math.min(cost, Math.max(0, wallet.expiringLeft))
  const fromBanked = cost - fromExpiring
  return { cost, fromExpiring, fromBanked, affordable: fromBanked <= wallet.banked }
}

export interface ScheduledSkip extends ReturnType<typeof planSkipSpend> {
  date: ISODate
  /** Skips missing when it can't be afforded (nothing is spent on that day then). */
  short: number
}

/**
 * What scheduled rest days will use when their days close, oldest first: each burns its own month's
 * expiring skips, then reserved ones. `months[0–11]` holds the expiring skips left in each month and
 * the reserved skips that month has yet to add.
 */
export function forecastSkips(
  dates: readonly ISODate[],
  reserved: number,
  months: readonly { expiringLeft: number; reservedToCome: number }[],
): ScheduledSkip[] {
  let banked = reserved
  return months.flatMap((m, monthIndex) => {
    banked += m.reservedToCome
    let expiringLeft = m.expiringLeft
    return dates
      .filter((d) => parseISODate(d).monthIndex === monthIndex)
      .sort()
      .map((date) => {
        const plan = planSkipSpend(skipCostOf(date), { expiringLeft, banked })
        const short = plan.affordable ? 0 : plan.fromBanked - banked
        if (plan.affordable) {
          expiringLeft -= plan.fromExpiring
          banked -= plan.fromBanked
        }
        return { ...plan, date, short }
      })
  })
}

export const canAffordSkip = (iso: ISODate, wallet: WalletState) => planSkipSpend(skipCostOf(iso), wallet).affordable

// ---------------------------------------------------------------------------
// Missed days: grace, last chance and the skips that can still pay for them
// ---------------------------------------------------------------------------

export const isOut = (s: MemberStatus | null | undefined) => s === 'ELIMINATED'
/** In the game, with a missed day to sort out. */
export const owesDays = (s: MemberStatus | null | undefined) => s === 'GRACE' || s === 'LAST_CHANCE'

/**
 * The time there is to sort out a missed day: 3 full days of grace once a month (that of the missed day), else one last
 * day on which a friend can still save it. `deadline` is the day whose 4:00 AM ends it. Twin of he_miss_day.
 */
export function missedWindow(missed: ISODate, graceUsed: boolean): { status: 'GRACE' | 'LAST_CHANCE'; start: ISODate; deadline: ISODate } {
  const days = graceUsed ? 1 : GRACE_DAYS
  return { status: graceUsed ? 'LAST_CHANCE' : 'GRACE', start: addDays(missed, 1), deadline: addDays(missed, days + 1) }
}

/** Which grace day it is, 1 to 3. */
export const graceDay = (today: ISODate, start: ISODate) => Math.min(GRACE_DAYS, Math.max(1, diffDays(start, today) + 1))

/** One skip that pays for (part of) a missed day. */
export interface OwedCredit {
  missed: ISODate
  bucket: SkipBucket
  /** The scheduled rest day that gave it up, or null for a skip that was free. */
  source: ISODate | null
}

/**
 * How the days someone still owes are paid at the cutoff, 4:00 AM on `at`: one credit per skip, or null when it isn't
 * enough for all of them, and then nothing is touched. Oldest day first. Each takes the free expiring skips of its own month,
 * then free reserved ones; after that, rest days scheduled from `at` on give theirs up: same-month expiring before
 * reserved, the soonest day first. A rest on `at` itself, which has just begun, only goes when nothing else is left.
 * What a pulled Boss Day has too much is simply free again. Twin of he_plan_owed in supabase/schema.sql.
 */
export function planOwed(args: {
  owed: readonly ISODate[]
  at: ISODate
  /** Reserved skips in hand at the cutoff. */
  reserved: number
  /** Expiring skips left in a month ("2027-04"). */
  expiringLeft: (yearMonth: string) => number
  /** What scheduled rest days have set aside (forecastSkips), soonest first. */
  scheduled: readonly ScheduledSkip[]
}): OwedCredit[] | null {
  const { at } = args
  // Scheduled days can count on reserved skips that later months will add. Only the ones in hand can pay now.
  let inHand = args.reserved
  const held = args.scheduled
    .filter((x) => x.affordable)
    .map((x) => {
      const fromBanked = Math.min(x.fromBanked, inHand)
      inHand -= fromBanked
      return { date: x.date, month: yearMonthOf(x.date), fromExpiring: x.fromExpiring, fromBanked }
    })
  const pools: { bucket: SkipBucket; month: string | null; source: ISODate | null; left: number; free: boolean }[] = []
  for (const month of new Set(args.owed.map(yearMonthOf))) {
    const setAside = held.reduce((n, h) => n + (h.month === month ? h.fromExpiring : 0), 0)
    pools.push({ bucket: 'EXPIRING', month, source: null, left: args.expiringLeft(month) - setAside, free: true })
  }
  pools.push({ bucket: 'BANKED', month: null, source: null, left: inHand, free: true })
  for (const h of held) {
    if (h.date < at) continue
    pools.push({ bucket: 'EXPIRING', month: h.month, source: h.date, left: h.fromExpiring, free: false })
    pools.push({ bucket: 'BANKED', month: null, source: h.date, left: h.fromBanked, free: false })
  }
  const rank = (p: (typeof pools)[number]) =>
    [p.free ? 0 : 1, !p.free && p.source === at ? 1 : 0, p.bucket === 'EXPIRING' ? 0 : 1, p.source ?? ''].join('|')
  const credits: OwedCredit[] = []
  for (const missed of [...args.owed].sort()) {
    for (let i = 0; i < skipCostOf(missed); i++) {
      const [best] = pools
        .filter((p) => p.left > 0 && (p.bucket === 'BANKED' || p.month === yearMonthOf(missed)))
        .sort((a, b) => (rank(a) < rank(b) ? -1 : 1))
      if (!best) return null
      best.left--
      if (best.source) for (const p of pools) if (p.source === best.source) p.free = true
      credits.push({ missed, bucket: best.bucket, source: best.source })
    }
  }
  return credits
}

/** The rest days a plan calls off, soonest first. */
export const pulledDays = (credits: readonly OwedCredit[]): ISODate[] =>
  [...new Set(credits.map((c) => c.source).filter((d) => d !== null))].sort()

/** Co-op saviors split the target's REGULAR 1× load: [savior1, savior2]. */
export function coopShares(requiredUnits: number): [number, number] {
  const half = Math.floor(requiredUnits / 2)
  return [requiredUnits - half, half]
}

/** Units of a savior's REGULAR log still free to carry someone: beyond their own 1× and other carries. */
export function carryCapacity(args: { units: number; requiredUnits: number; carryUnits: number; reservedUnits?: number }): number {
  return args.units - args.requiredUnits - args.carryUnits - (args.reservedUnits ?? 0)
}

/** Load needed to keep a finished log valid: the 1× mission plus any committed carries. */
export function finishNeed(mission: Mission, carryUnits: number): number {
  return mission.requiredUnits + carryUnits
}

export const isWorkoutDone = (s: LogStatus | undefined | null) =>
  s === 'CLEARED' || s === 'SPECIAL_CLEARED'
/** Worked out on the day itself, in this group's game: what a perfect month is made of. */
export const isDoneOnTime = (l: { status: LogStatus; resolved_via: ResolvedVia | null } | undefined) =>
  isWorkoutDone(l?.status) && (l?.resolved_via ?? 'normal') === 'normal'
/** A perfect month: all of its days worked out on time. A rest, a day a friend covered, one you cleared later or one before you joined breaks it. */
export const isPerfectMonth = (iso: ISODate, onTime: (date: ISODate) => boolean) => monthDates(iso).every(onTime)
export const isSettledStatus = (s: LogStatus | undefined | null) =>
  isWorkoutDone(s) || s === 'SKIPPED' || s === 'SAVED'

export interface VideoStats {
  /** Settled days with their video. */
  verified: number
  /** How many of them in a row, up to now. */
  streak: number
}

/**
 * Verified videos over someone's settled days. The first one without a video starts the streak over, but `today`
 * can't break it yet: its video can still come. Missed days don't count either way. Twin of video_stats in supabase/schema.sql.
 */
export function videoStats(days: readonly { date: ISODate; posted: boolean }[], today: ISODate): VideoStats {
  const gap = days.reduce((last, d) => (!d.posted && d.date < today && d.date > last ? d.date : last), '')
  const posted = days.filter((d) => d.posted)
  return { verified: posted.length, streak: posted.filter((d) => d.date > gap).length }
}

// ---------------------------------------------------------------------------
// Calendar helpers
// ---------------------------------------------------------------------------

/** Sunday-first weeks for a 2027 month; `null` pads the edges. */
export function monthGrid(monthIndex: number, year = CHALLENGE_YEAR): (ISODate | null)[][] {
  const first = toISODate(year, monthIndex, 1)
  const cells: (ISODate | null)[] = Array.from({ length: weekdayOf(first) }, () => null)
  for (let d = 1; d <= daysInMonth(year, monthIndex); d++) cells.push(toISODate(year, monthIndex, d))
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (ISODate | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** Every date of the month `iso` is in. */
export function monthDates(iso: ISODate): ISODate[] {
  const { year, monthIndex } = parseISODate(iso)
  return Array.from({ length: daysInMonth(year, monthIndex) }, (_, i) => toISODate(year, monthIndex, i + 1))
}

export function challengeDates(): ISODate[] {
  return Array.from({ length: dayOfYear(CHALLENGE_END) }, (_, i) => dateFromDayOfYear(i + 1))
}

export interface PathTotals {
  pushups: number
  strengthDays: number
  cardioTenths: number
  cardioDays: number
}

/** Year totals at 1×: the all-regular path, and the path with all 3 Special Events done as push-ups. */
export function yearTotals(): { regular: PathTotals; withSpecials: PathTotals } {
  const regular: PathTotals = { pushups: 0, strengthDays: 0, cardioTenths: 0, cardioDays: 0 }
  const withSpecials: PathTotals = { ...regular }
  for (const iso of challengeDates()) {
    const info = getDayInfo(iso)
    for (const path of [regular, withSpecials]) {
      const special = path === withSpecials && info.isSpecialEvent
      if (special) {
        path.strengthDays++
        path.pushups += info.specialPushups
      } else if (info.dayType === 'STRENGTH') {
        path.strengthDays++
        path.pushups += info.targetPushups
      } else {
        path.cardioDays++
        path.cardioTenths += info.targetTenths
      }
    }
  }
  return { regular, withSpecials }
}

/** Key test dates for the Preview Date switcher. Hints are computed, so they never drift from the rules. */
export const PREVIEW_PRESETS: readonly { date: ISODate; tag: string }[] = [
  { date: '2027-01-01', tag: 'Day 1' },
  { date: '2027-01-02', tag: 'Day 2' },
  { date: '2027-01-30', tag: 'Jan Boss 🔒' },
  { date: '2027-01-31', tag: 'Jan Boss 🔒' },
  { date: '2027-02-01', tag: 'New month 🏅' },
  { date: '2027-02-02', tag: 'Parity flip' },
  { date: '2027-04-10', tag: 'Day 100 ⭐' },
  { date: '2027-07-19', tag: 'Day 200 ⭐' },
  { date: '2027-10-27', tag: 'Day 300 ⭐' },
  { date: '2027-12-30', tag: 'Final Boss 🔒' },
  { date: '2027-12-31', tag: 'Final Boss 🔒' },
]

/** "31 push-ups" / "0.1 km" / "3.9 km or 100 push-ups" for a preview chip. */
export function previewHint(iso: ISODate): string {
  const info = getDayInfo(iso)
  const regular = missionFor(iso)
  const base = targetText(regular.family, regular.target)
  return info.isSpecialEvent ? `${base} or ${targetText('STRENGTH', info.specialPushups)}` : base
}
