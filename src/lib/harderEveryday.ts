/**
 * Harder Everyday — pure, deterministic 2027 rule engine + checkbox auto-balancer.
 *
 * Zero React / Supabase imports. Every calendar date is an Asia/Manila (UTC+8,
 * no DST) calendar date expressed as a 'YYYY-MM-DD' string, so browser
 * timezones can never shift a day. All workout math uses integer "units":
 *   STRENGTH  units = pullups*40 + pushups*10 + squats*5   (points ×10)
 *   CARDIO    units = distanceTenths*6 + plankSeconds      (seconds; 0.1 km = 6 s)
 * This file is mirrored 1:1 by the SQL helpers in supabase/schema.sql.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const CHALLENGE_YEAR = 2027
export const TIMEZONE = 'Asia/Manila'
export const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000
export const CHALLENGE_START = '2027-01-01'
export const CHALLENGE_END = '2027-12-31'
export const UNLOCK_DATE = '2027-05-01'
export const SEPT_GIFT_DATE = '2027-09-01'
export const EXPIRING_SKIPS_PER_MONTH = 4
export const BANKED_SKIPS_PER_MONTH = 1
export const SEPT_GIFT_SKIPS = 3
/** Instant of Jan 1, 2027 00:00 in Manila (= Dec 31, 2026 16:00 UTC). */
export const LAUNCH_INSTANT_MS = Date.UTC(2027, 0, 1) - MANILA_OFFSET_MS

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
export type LogStatus = 'PENDING' | 'CLEARED' | 'FARMED_2X' | 'SKIPPED' | 'SAVED' | 'MISSED'
export type SkipBucket = 'EXPIRING' | 'BANKED'
export type MemberStatus = 'ACTIVE' | 'ELIMINATED'
export type RescueMode = 'SOLO' | 'COOP'
export type RescueStatus = 'OPEN' | 'COMPLETED' | 'CANCELLED'

export type StrengthKey = 'pushups' | 'pullups' | 'squats'
export type CardioKey = 'distanceTenths' | 'plankSeconds'
export type ExerciseKey = StrengthKey | CardioKey

/** All values are non-negative integers (distance in tenths of a km). */
export interface WorkoutValues {
  pushups: number
  pullups: number
  squats: number
  distanceTenths: number
  plankSeconds: number
}

export interface ExerciseDef {
  key: ExerciseKey
  dayType: DayType
  label: string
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
  dayType: DayType
  monthStart: number
  /** Strength base (push-ups) — Jan 1 = 15 … Dec 31 = 100. */
  base: number
  /** Cardio target in tenths of a km (Jan 2 = 15, Dec 30 = 100). */
  cardioTargetTenths: number
  /** 1× requirement in scaled integer units for this day's type. */
  requiredUnits: number
  isLocked: boolean
  skipCost: 1 | 2
  unlocksActive: boolean
  isUnlockDay: boolean
  isSeptGiftDay: boolean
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
  return fromUtcMs(utcMs(iso) + days * 86_400_000)
}

/** Whole days from `a` to `b` (b - a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((utcMs(b) - utcMs(a)) / 86_400_000)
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

/** Today's calendar date in Manila for a given instant. */
export function manilaToday(nowMs: number = Date.now()): ISODate {
  return fromUtcMs(Math.floor((nowMs + MANILA_OFFSET_MS) / 86_400_000) * 86_400_000)
}

export function msUntilManilaMidnight(nowMs: number = Date.now()): number {
  const local = nowMs + MANILA_OFFSET_MS
  return 86_400_000 - (((local % 86_400_000) + 86_400_000) % 86_400_000)
}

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

// ---------------------------------------------------------------------------
// Daily targets
// ---------------------------------------------------------------------------

export const ceilDiv = (a: number, b: number) => (a <= 0 ? 0 : Math.floor((a + b - 1) / b))

export const dayTypeOf = (iso: ISODate): DayType => (dayOfYear(iso) % 2 === 1 ? 'STRENGTH' : 'CARDIO_CORE')

/** monthStart = 15 + monthIndex*5; base = monthStart + (dayOfMonth - 1). */
export function strengthBase(iso: ISODate): number {
  const { monthIndex, day } = parseISODate(iso)
  return 15 + monthIndex * 5 + (day - 1)
}

export function cardioTargetTenths(iso: ISODate): number {
  if (iso === '2027-01-02') return 15
  if (iso === '2027-12-30') return 100
  return strengthBase(iso)
}

export function isLockedDay(iso: ISODate): boolean {
  const { year, monthIndex, day } = parseISODate(iso)
  return day >= daysInMonth(year, monthIndex) - 1
}

export const skipCostOf = (iso: ISODate): 1 | 2 => (isLockedDay(iso) ? 2 : 1)
export const unlocksActive = (iso: ISODate) => iso >= UNLOCK_DATE

export function requiredUnitsFor(iso: ISODate): number {
  return dayTypeOf(iso) === 'STRENGTH' ? strengthBase(iso) * 10 : cardioTargetTenths(iso) * 6
}

export function getDayInfo(iso: ISODate): DayInfo {
  const { year, monthIndex, day } = parseISODate(iso)
  const dayType = dayTypeOf(iso)
  const base = strengthBase(iso)
  const cardio = cardioTargetTenths(iso)
  return {
    date: iso,
    monthIndex,
    dayOfMonth: day,
    daysInMonth: daysInMonth(year, monthIndex),
    dayOfYear: dayOfYear(iso),
    weekday: weekdayOf(iso),
    dayType,
    monthStart: 15 + monthIndex * 5,
    base,
    cardioTargetTenths: cardio,
    requiredUnits: dayType === 'STRENGTH' ? base * 10 : cardio * 6,
    isLocked: isLockedDay(iso),
    skipCost: skipCostOf(iso),
    unlocksActive: unlocksActive(iso),
    isUnlockDay: iso === UNLOCK_DATE,
    isSeptGiftDay: iso === SEPT_GIFT_DATE,
  }
}

// ---------------------------------------------------------------------------
// Exercises & scoring
// ---------------------------------------------------------------------------

export const STRENGTH_EXERCISES: readonly ExerciseDef[] = [
  { key: 'pushups', dayType: 'STRENGTH', label: 'Push-ups', unitValue: 10, step: 1, rateLabel: '1 pt each', singular: 'Push-up', plural: 'Push-ups' },
  { key: 'pullups', dayType: 'STRENGTH', label: 'Pull-ups', unitValue: 40, step: 1, rateLabel: '4 pts each', singular: 'Pull-up', plural: 'Pull-ups' },
  { key: 'squats', dayType: 'STRENGTH', label: 'Squats', unitValue: 5, step: 1, rateLabel: '0.5 pt each · 2 = 1 pt', singular: 'Squat', plural: 'Squats' },
]

export const CARDIO_EXERCISES: readonly ExerciseDef[] = [
  { key: 'distanceTenths', dayType: 'CARDIO_CORE', label: 'Run / Walk', unitValue: 6, step: 1, rateLabel: '0.1 km steps · walk or run', singular: 'km', plural: 'km' },
  { key: 'plankSeconds', dayType: 'CARDIO_CORE', label: 'Plank', unitValue: 1, step: 6, rateLabel: '6 sec = 0.1 km', singular: 'plank', plural: 'plank' },
]

const ALL_EXERCISES = [...STRENGTH_EXERCISES, ...CARDIO_EXERCISES]
export const exercisesFor = (dayType: DayType) => (dayType === 'STRENGTH' ? STRENGTH_EXERCISES : CARDIO_EXERCISES)
export const exerciseDef = (key: ExerciseKey) => ALL_EXERCISES.find((e) => e.key === key) as ExerciseDef

export const emptyWorkout = (): WorkoutValues => ({ pushups: 0, pullups: 0, squats: 0, distanceTenths: 0, plankSeconds: 0 })

export const strengthUnits = (v: Pick<WorkoutValues, StrengthKey>) => v.pullups * 40 + v.pushups * 10 + v.squats * 5
export const cardioUnits = (v: Pick<WorkoutValues, CardioKey>) => v.distanceTenths * 6 + v.plankSeconds
export const workoutUnits = (dayType: DayType, v: WorkoutValues) =>
  dayType === 'STRENGTH' ? strengthUnits(v) : cardioUnits(v)

/** Matches SQL: round(distance_km * 10)::int (numeric(5,1) is already exact). */
export const kmToTenths = (km: number) => Math.round(km * 10)
export const tenthsToKm = (tenths: number) => Math.round(tenths) / 10

export function sanitizeWorkout(dayType: DayType, v: Partial<WorkoutValues>): WorkoutValues {
  const n = (x: number | undefined) => (Number.isFinite(x) ? Math.max(0, Math.min(99_999, Math.round(x as number))) : 0)
  const out = emptyWorkout()
  if (dayType === 'STRENGTH') {
    out.pushups = n(v.pushups)
    out.pullups = n(v.pullups)
    out.squats = n(v.squats)
  } else {
    out.distanceTenths = Math.min(n(v.distanceTenths), 99_999)
    out.plankSeconds = n(v.plankSeconds)
  }
  return out
}

export interface WorkoutEvaluation {
  units: number
  required: number
  percent: number
  cleared: boolean
  /** ≥ 2× today's target (regardless of date). */
  doubled: boolean
  /** ≥ 2× AND farming is unlocked (May 1+). */
  farmEligible: boolean
}

export function evaluateWorkout(iso: ISODate, v: WorkoutValues, reservedUnits = 0): WorkoutEvaluation {
  const info = getDayInfo(iso)
  const units = workoutUnits(info.dayType, v)
  const required = info.requiredUnits
  const doubled = units - reservedUnits >= required * 2
  return {
    units,
    required,
    percent: required > 0 ? Math.floor((units * 100) / required) : 0,
    cleared: units >= required,
    doubled,
    farmEligible: doubled && info.unlocksActive,
  }
}

/** Reps/tenths/seconds needed if a single exercise covers `multiplier`× the day. */
export function singleExerciseTarget(iso: ISODate, key: ExerciseKey, multiplier = 1): number {
  return ceilDiv(requiredUnitsFor(iso) * multiplier, exerciseDef(key).unitValue)
}

// ---------------------------------------------------------------------------
// Auto-balancer (multi-checkbox splitter)
// ---------------------------------------------------------------------------

/**
 * Split `total` units across `defs` proportionally to `weights` using integer
 * math. Coarsest exercises are allocated first (floored), and the finest
 * exercise absorbs the remainder rounded UP — so the result always meets the
 * target with the smallest possible overshoot (< one rep of the finest).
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

function zeroUnchecked(dayType: DayType, values: WorkoutValues, checked: readonly ExerciseKey[]): WorkoutValues {
  const next = { ...emptyWorkout() }
  for (const def of exercisesFor(dayType)) next[def.key] = checked.includes(def.key) ? values[def.key] : 0
  return next
}

const defsFor = (dayType: DayType, keys: readonly ExerciseKey[]) =>
  exercisesFor(dayType).filter((d) => keys.includes(d.key))

/** Fresh equal split of `requiredUnits` across the checked exercises. */
export function autoFill(dayType: DayType, checked: readonly ExerciseKey[], requiredUnits: number): WorkoutValues {
  const defs = defsFor(dayType, checked)
  if (defs.length === 0) return emptyWorkout()
  return applyAllocation(emptyWorkout(), allocate(defs, defs.map(() => 1), requiredUnits))
}

/**
 * The user set `changedKey` to `newValue`: keep it, then recompute the other
 * checked exercises (by their current ratio) so the total lands on target.
 */
export function rebalance(
  dayType: DayType,
  values: WorkoutValues,
  checked: readonly ExerciseKey[],
  changedKey: ExerciseKey,
  newValue: number,
  requiredUnits: number,
): WorkoutValues {
  const next = zeroUnchecked(dayType, { ...values, [changedKey]: Math.max(0, Math.round(newValue)) }, checked)
  const others = defsFor(dayType, checked).filter((d) => d.key !== changedKey)
  if (others.length === 0) return next
  const fixedUnits = next[changedKey] * exerciseDef(changedKey).unitValue
  const weights = others.map((d) => values[d.key] * d.unitValue)
  return applyAllocation(next, allocate(others, weights, requiredUnits - fixedUnits))
}

/** A box was unchecked: zero it and hand its share to the remaining boxes. */
export function redistribute(
  dayType: DayType,
  values: WorkoutValues,
  checked: readonly ExerciseKey[],
  requiredUnits: number,
): WorkoutValues {
  const next = zeroUnchecked(dayType, values, checked)
  const defs = defsFor(dayType, checked)
  if (defs.length === 0) return next
  return applyAllocation(next, allocate(defs, defs.map((d) => next[d.key] * d.unitValue), requiredUnits))
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatPlank(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`
}

export const formatKm = (tenths: number) => `${(Math.max(0, tenths) / 10).toFixed(1)} km`

/** Strength units → points string ("15", "15.5"). */
export function formatPoints(units: number): string {
  const v = units / 10
  return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

/** Units → human amount in the day's main currency. */
export function formatUnits(dayType: DayType, units: number): string {
  return dayType === 'STRENGTH' ? `${formatPoints(units)} pts` : formatKm(units / 6)
}

export function formatExerciseValue(key: ExerciseKey, value: number): string {
  if (key === 'distanceTenths') return (value / 10).toFixed(1)
  if (key === 'plankSeconds') return formatPlank(value)
  return String(value)
}

/** Parse what a user typed into a stepper input back into integer value units. */
export function parseExerciseInput(key: ExerciseKey, raw: string): number | null {
  const text = raw.trim()
  if (text === '') return 0
  if (key === 'plankSeconds') {
    const mmss = /^(\d{1,3}):([0-5]?\d)$/.exec(text)
    if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2])
    const n = Number(text)
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
  }
  const n = Number(text.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return null
  return key === 'distanceTenths' ? kmToTenths(n) : Math.round(n)
}

export function summarizeWorkout(dayType: DayType, v: WorkoutValues): string {
  const parts: string[] = []
  if (dayType === 'STRENGTH') {
    for (const d of STRENGTH_EXERCISES) {
      const n = v[d.key]
      if (n > 0) parts.push(`${n} ${n === 1 ? d.singular : d.plural}`)
    }
  } else {
    if (v.distanceTenths > 0) parts.push(formatKm(v.distanceTenths))
    if (v.plankSeconds > 0) parts.push(`${formatPlank(v.plankSeconds)} plank`)
  }
  return parts.join(' + ')
}

export function missionHeadline(info: DayInfo): string {
  return info.dayType === 'STRENGTH'
    ? `${info.base} PUSH-UPS!`
    : `${(info.cardioTargetTenths / 10).toFixed(1)} KM!`
}

/** "15 push-ups = 3 pull-ups = 38 squats" style equivalents for a day. */
export function missionEquivalents(info: DayInfo, multiplier = 1): string[] {
  if (info.dayType === 'STRENGTH') {
    return STRENGTH_EXERCISES.map((d) => `${singleExerciseTarget(info.date, d.key, multiplier)} ${d.label.toLowerCase()}`)
  }
  const tenths = info.cardioTargetTenths * multiplier
  return [`${formatKm(tenths)} run/walk`, `${formatPlank(tenths * 6)} plank`]
}

// ---------------------------------------------------------------------------
// Skip economy, rescues & accountability
// ---------------------------------------------------------------------------

export const totalSkips = (w: WalletState) => w.expiringLeft + w.banked

/** Expiring skips always burn first; banked covers the rest (mix on 2-skip days). */
export function planSkipSpend(cost: number, wallet: WalletState) {
  const fromExpiring = Math.min(cost, Math.max(0, wallet.expiringLeft))
  const fromBanked = cost - fromExpiring
  return { cost, fromExpiring, fromBanked, affordable: fromBanked <= wallet.banked }
}

export const canAffordSkip = (iso: ISODate, wallet: WalletState) => planSkipSpend(skipCostOf(iso), wallet).affordable

/** A friend may be saved when they can't afford today's skip (0 normal / <2 locked) and it's May 1+. */
export const rescueEligible = (iso: ISODate, wallet: WalletState) => unlocksActive(iso) && !canAffordSkip(iso, wallet)

/** Co-op saviors split the target's 1× load: [savior1, savior2]. */
export function coopShares(requiredUnits: number): [number, number] {
  const half = Math.floor(requiredUnits / 2)
  return [requiredUnits - half, half]
}

/** Units of a finished savior's log still free to carry someone (no double-dipping a farm). */
export function carryCapacity(args: {
  units: number
  requiredUnits: number
  farmAwarded: boolean
  carryUnits: number
  reservedUnits?: number
}): number {
  const own = args.requiredUnits * (args.farmAwarded ? 2 : 1)
  return args.units - own - args.carryUnits - (args.reservedUnits ?? 0)
}

/** Farming: ≥ 2× counted only on load NOT committed to rescues, once per day, May 1+. */
export function qualifiesForFarm(args: {
  date: ISODate
  units: number
  requiredUnits: number
  carryUnits: number
  reservedUnits: number
  alreadyFarmed: boolean
}): boolean {
  if (!unlocksActive(args.date) || args.alreadyFarmed) return false
  return args.units - args.carryUnits - args.reservedUnits >= args.requiredUnits * 2
}

export const isSettledStatus = (s: LogStatus | undefined | null) =>
  s === 'CLEARED' || s === 'FARMED_2X' || s === 'SKIPPED' || s === 'SAVED'
export const isWorkoutDone = (s: LogStatus | undefined | null) => s === 'CLEARED' || s === 'FARMED_2X'

/** A forgotten GC video can be explained until the end of the following day. */
export const videoReasonDeadline = (iso: ISODate) => addDays(iso, 1)

export function videoNeedsReason(args: {
  date: ISODate
  today: ISODate
  status: LogStatus | null | undefined
  videoPosted: boolean
  reason: string | null | undefined
}): boolean {
  return (
    args.today > args.date &&
    isSettledStatus(args.status) &&
    !args.videoPosted &&
    !(args.reason ?? '').trim()
  )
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

export function challengeDates(): ISODate[] {
  return Array.from({ length: dayOfYear(CHALLENGE_END) }, (_, i) => dateFromDayOfYear(i + 1))
}

export function yearTotals() {
  let pushups = 0
  let cardioTenths = 0
  let strengthDays = 0
  let cardioDays = 0
  for (const iso of challengeDates()) {
    if (dayTypeOf(iso) === 'STRENGTH') {
      strengthDays++
      pushups += strengthBase(iso)
    } else {
      cardioDays++
      cardioTenths += cardioTargetTenths(iso)
    }
  }
  return { strengthDays, cardioDays, pushups, cardioTenths }
}

export const PREVIEW_PRESETS: readonly { date: ISODate; label: string }[] = [
  { date: '2027-01-01', label: 'Jan 1 · Day 1' },
  { date: '2027-01-02', label: 'Jan 2 · 1.5 km' },
  { date: '2027-01-30', label: 'Jan 30 · Locked' },
  { date: '2027-05-01', label: 'May 1 · Unlocks' },
  { date: '2027-09-01', label: 'Sep 1 · +3 Gift' },
  { date: '2027-12-30', label: 'Dec 30 · 10 km' },
  { date: '2027-12-31', label: 'Dec 31 · 100' },
]
