/**
 * Harder Everyday — pure, deterministic 2027 rule engine + checkbox auto-balancer.
 *
 * Zero React / Supabase imports. Every date is an Asia/Manila (UTC+8, no DST) date
 * expressed as a 'YYYY-MM-DD' string, so browser timezones can never shift a day.
 * A challenge day opens at midnight and runs until 4:00 AM the next morning (isOpenDay). Targets
 * are computed from the date — the 365 days are never stored. All six exercises score on one integer scale:
 *
 *   units = pushups*180 + pullups*900 + squats*60 + distanceTenths*180 + plankSeconds*20 + jumps*9
 *   1 point = 180 units = 1 push-up = 3 squats = 0.1 km = 9 sec plank = 20 jumps; a pull-up is 5 points
 *   (a squat is exactly 1/3 pt, shown rounded as 0.33)
 *
 * Every day has one number: that many push-ups, or that many tenths of a km, so 10 push-ups = 1 km. Strength and
 * cardio can be mixed in one workout. Whether a day is shown as strength (points) or as cardio (km) is up to each
 * player: a plan for the year, and a switch on every day.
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
/** Resting on a Month-End Boss Day (the last day of each month) costs this many skips. Twin of he_skip_cost. */
export const BOSS_SKIP_COST = 3
/** Reserved skips for doing a friend's workout, on the day itself or the day after they missed it. More for a Boss Day of theirs. */
export const RESCUE_BONUS = 1
export const BOSS_RESCUE_BONUS = 2
/**
 * How often a month friends can do someone's day in each group, and how often someone can do a friend's in all: on the day itself or the day
 * after. Twin of he_max_rescues.
 */
export const MAX_RESCUES_PER_MONTH = 2
/** Full challenge days after a missed one to sort it out: once a month, or whenever a skip covers the day meanwhile. */
export const GRACE_DAYS = 3
/** Logging a day late takes a few words: a note of at least this many characters, or a comment that is on that day already. */
export const GRACE_NOTE_MIN = 3
export const explainsLate = (note: string, comment: string | null | undefined): boolean => [note, comment ?? ''].some((x) => x.trim().length >= GRACE_NOTE_MIN)
/** Reserved skips for a perfect month: every day of it worked out yourself (logged late is fine), no skips used. */
export const PERFECT_MONTH_BONUS = 1
// PICTURE/VIDEO OFF: the bonus for one every day of a month.
// /** Reserved skips for a group chat video of every day of a month, days with a skip included. */
// export const VIDEO_MONTH_BONUS = 1
/** One point: a push-up, or 0.1 km. In units of 1/180, a squat (60), a second of plank (20) and a jump (9) are whole numbers too. */
export const UNITS_PER_POINT = 180
/** Friends' loads are stored in thirds of a point (loadFor), as a squat is. */
const LOAD_PER_POINT = 3
/** Instant of Jan 1, 2027 00:00 in Manila (= Dec 31, 2026 16:00 UTC). */
export const LAUNCH_INSTANT_MS = Date.UTC(2027, 0, 1) - MANILA_OFFSET_MS
const DAY_MS = 86_400_000
/** Challenge days end at 4:00 AM the next morning, so a late-night workout still counts for the day before. The next day is open by then. */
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
/** What a day is shown as: push-ups and points, or km. Exercises of both kinds count either way. */
export type DayType = 'STRENGTH' | 'CARDIO_CORE'
/** What a player's days are until they switch one: push-ups every day, or strength and cardio every other day. */
export type DayPlan = 'STRENGTH' | 'ALTERNATE'
/** REGULAR = the day's own workout; SPECIAL_EVENT = Days 100/200/300 bonus workout. */
export type DayMode = 'REGULAR' | 'SPECIAL_EVENT'
export type LogStatus = 'PENDING' | 'CLEARED' | 'SPECIAL_CLEARED' | 'SKIPPED' | 'SAVED' | 'MISSED'
export type SkipBucket = 'EXPIRING' | 'BANKED'
/** GRACE and LAST_CHANCE: still in the game, but with a missed day to sort out before a cutoff. */
export type MemberStatus = 'ACTIVE' | 'GRACE' | 'LAST_CHANCE' | 'ELIMINATED'
/**
 * How a day got settled. 'auto_skip': it closed unfinished and a free skip covers it, which comes back if they log it late
 * (lateUntil). 'missed_skip': a missed day that a skip has paid for since. 'elsewhere': worked out in "Just me" while they were
 * in no group.
 */
export type ResolvedVia = 'normal' | 'skip' | 'auto_skip' | 'missed_skip' | 'pulled_scheduled_skip' | 'rescue' | 'grace_self' | 'elsewhere'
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
  /** Units (1/180 of a point) for ONE of `value`: a rep, 0.1 km, a second or a jump. */
  unitValue: number
  /** Stepper +/- increment (in value units). */
  step: number
  /** What it's worth on a day shown as strength (points) or as cardio (km). */
  rate: Record<DayType, string>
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
  /** Last day of every month: target = its day-of-year; resting costs BOSS_SKIP_COST skips. */
  isBoss: boolean
  /** Day-of-year of the month's last day (Jan = 31 … Dec = 365). */
  doyOfMonthEnd: number
  /** The day's number: push-ups, or tenths of a km (dayNumber). */
  target: number
  skipCost: 1 | typeof BOSS_SKIP_COST
  /** Only true while ENABLE_SEPT_GIFT is on. */
  isSeptGiftDay: boolean
  /** Days 100 / 200 / 300 — the only days that can earn +3 reserved skips. */
  isSpecialEvent: boolean
  /** Special Event push-up target (100 / 200 / 300), else 0. */
  specialPushups: number
}

/** What actually has to be done on a date in a given mode. */
export interface Mission {
  date: ISODate
  mode: DayMode
  /** What it is shown as. A REGULAR day weighs the same either way. */
  family: DayType
  /** 1× target: push-ups (STRENGTH) or tenths of a km (CARDIO_CORE). */
  target: number
  /** 1× requirement in units: target × UNITS_PER_POINT. */
  requiredUnits: number
  /** Reserved skips granted for clearing (Special Event: +3, otherwise 0). */
  clearBonus: number
  /**
   * The exercises that count: all six on a Regular day (mix & match), its own kind first, or push-ups alone for a
   * Special Event — it can't be split into anything else.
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

/** The date on a calendar in Manila at a given instant. It is also the newest day that is open (isOpenDay). */
export function manilaDate(nowMs: number = Date.now()): ISODate {
  return fromUtcMs(Math.floor((nowMs + MANILA_OFFSET_MS) / DAY_MS) * DAY_MS)
}

/**
 * The challenge day it is, the one that closes next: the Manila date 4 hours ago, so until 4:00 AM it is still the day
 * before, though the next one has opened by then (isOpenDay). Day 1 is it from launch on. Twin of he_effective_today.
 */
export function getEffectiveToday(nowMs: number = Date.now()): ISODate {
  const day = manilaDate(nowMs - ROLLOVER_MS)
  return nowMs >= LAUNCH_INSTANT_MS ? maxDate(day, CHALLENGE_START) : day
}

/**
 * The first day that counts for someone: the date in Manila when they joined, from 9:00 PM on the next one, or Day 1 if they
 * were there before it. The days before cost them nothing, also the one that is still open that night. Twin of he_first_day.
 */
export const firstDay = (joinedMs: number): ISODate => maxDate(manilaDate(joinedMs + EVENING_MS - ROLLOVER_MS), CHALLENGE_START)

/**
 * A day from before someone joined: they can still log a workout on it, however long ago it was. Nothing was due then, so leaving it costs nothing either.
 * Not for a day they were there for. It earns no skips, so it is always the Regular workout. Twin of he_can_catch_up.
 */
export const canCatchUp = (first: ISODate, iso: ISODate, today: ISODate): boolean => iso >= CHALLENGE_START && iso < minDate(first, today)

/**
 * In from the 1st of the month `iso` is in, or already before: only then does it bring its reserved skip, and can it be a
 * perfect one. Twin of he_full_month.
 */
export const isFullMonth = (first: ISODate, iso: ISODate): boolean => first <= `${yearMonthOf(iso)}-01`

/**
 * The expiring skips someone gets for the month `iso` is in: all of them, one less for each full week of it that was over
 * before their first day (so starting on the 8th costs one, on the 29th all four), and none for a month before that.
 * Twin of he_expiring_skips.
 */
export function expiringSkipsFor(first: ISODate, iso: ISODate): number {
  const month = yearMonthOf(iso)
  if (yearMonthOf(first) !== month) return yearMonthOf(first) < month ? EXPIRING_SKIPS_PER_MONTH : 0
  return Math.max(0, EXPIRING_SKIPS_PER_MONTH - Math.floor((parseISODate(first).day - 1) / 7))
}

/** The instant a challenge day closes: 4:00 AM in Manila the next morning. */
export const closesAt = (iso: ISODate): number => utcMs(iso) + DAY_MS + ROLLOVER_MS - MANILA_OFFSET_MS

export const msUntilRollover = (nowMs: number = Date.now()) => closesAt(getEffectiveToday(nowMs)) - nowMs

/**
 * Whether a day can be worked out now: from midnight on its date until 4:00 AM the next morning. So between midnight and
 * 4:00 AM two days are open. Twin of he_can_log_date.
 */
export const isOpenDay = (iso: ISODate, nowMs: number = Date.now()) => isInChallenge(iso) && iso >= getEffectiveToday(nowMs) && iso <= manilaDate(nowMs)

/** Between midnight and 4:00 AM: the next day is open while the one before it is still closing. */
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

/**
 * What a day is on someone's plan, before they switch it. ALTERNATE goes by the day of the year, odd = strength and
 * even = cardio, so skips never shift it. Twin of he_plan_type in supabase/schema.sql.
 */
export const planDayType = (plan: DayPlan | null | undefined, iso: ISODate): DayType =>
  plan === 'ALTERNATE' && dayOfYear(iso) % 2 === 0 ? 'CARDIO_CORE' : 'STRENGTH'

/** Month-End Boss Day: the last day of every month. */
export function isBossDay(iso: ISODate): boolean {
  const { year, monthIndex, day } = parseISODate(iso)
  return day === daysInMonth(year, monthIndex)
}

export function doyOfMonthEnd(iso: ISODate): number {
  const { year, monthIndex } = parseISODate(iso)
  return dayOfYear(toISODate(year, monthIndex, daysInMonth(year, monthIndex)))
}

/**
 * The day's number: that many push-ups, or that many tenths of a km. Twin of he_day_number.
 *  Normal days  — monthIndex*10 + dayOfMonth
 *  Boss Day     — the month's final day-of-year
 */
export function dayNumber(iso: ISODate): number {
  if (isBossDay(iso)) return doyOfMonthEnd(iso)
  const { monthIndex, day } = parseISODate(iso)
  return monthIndex * 10 + day
}

export const isSpecialEventDay = (iso: ISODate) => (SPECIAL_EVENT_DAYS as readonly number[]).includes(dayOfYear(iso))

/** A Boss Day costs BOSS_SKIP_COST; Days 100/200/300 (never month-end in 2027) and every other day cost 1. */
export const skipCostOf = (iso: ISODate): 1 | typeof BOSS_SKIP_COST => (isSpecialEventDay(iso) ? 1 : isBossDay(iso) ? BOSS_SKIP_COST : 1)
/** What doing a friend's workout of this day pays, in reserved skips: strictly this much. Twin of he_rescue_bonus. */
export const rescueBonusOf = (iso: ISODate): number => (isBossDay(iso) ? BOSS_RESCUE_BONUS : RESCUE_BONUS)
/** "+1 reserved skip", or "+2 reserved skips" for a Boss Day. */
export const rescueRewardText = (iso: ISODate): string => `+${rescueBonusOf(iso)} reserved skip${rescueBonusOf(iso) === 1 ? '' : 's'}`
export const isSeptGiftDay = (iso: ISODate) => ENABLE_SEPT_GIFT && iso === SEPT_GIFT_DATE

export function getDayInfo(iso: ISODate): DayInfo {
  const { year, monthIndex, day } = parseISODate(iso)
  const doy = dayOfYear(iso)
  const special = isSpecialEventDay(iso)
  return {
    date: iso,
    monthIndex,
    dayOfMonth: day,
    daysInMonth: daysInMonth(year, monthIndex),
    dayOfYear: doy,
    weekday: weekdayOf(iso),
    isBoss: isBossDay(iso),
    doyOfMonthEnd: doyOfMonthEnd(iso),
    target: dayNumber(iso),
    skipCost: skipCostOf(iso),
    isSeptGiftDay: isSeptGiftDay(iso),
    isSpecialEvent: special,
    specialPushups: special ? doy : 0,
  }
}

/**
 * The mission for a date, done as `type`. REGULAR is the day's number in push-ups or tenths of a km.
 * SPECIAL_EVENT (Days 100/200/300 only) is `dayOfYear` push-ups whatever the type is
 * — or, with SPECIAL_EVENT_ALLOW_CARDIO_ALT, `dayOfYear` tenths.
 */
export function missionFor(iso: ISODate, type: DayType, mode: DayMode = 'REGULAR'): Mission {
  const info = getDayInfo(iso)
  if (mode === 'SPECIAL_EVENT') {
    if (!info.isSpecialEvent) throw new Error('Special Event is only on Days 100, 200 and 300')
    const fam: DayType = SPECIAL_EVENT_ALLOW_CARDIO_ALT ? type : 'STRENGTH'
    return {
      date: iso,
      mode,
      family: fam,
      target: info.dayOfYear,
      requiredUnits: info.dayOfYear * UNITS_PER_POINT,
      clearBonus: SPECIAL_EVENT_BONUS,
      exercises: fam === 'STRENGTH' ? SPECIAL_EVENT_EXERCISES : CARDIO_EXERCISES,
    }
  }
  return {
    date: iso,
    mode: 'REGULAR',
    family: type,
    target: info.target,
    requiredUnits: info.target * UNITS_PER_POINT,
    clearBonus: 0,
    exercises: exercisesFor(type),
  }
}

// ---------------------------------------------------------------------------
// Exercises & scoring
// ---------------------------------------------------------------------------

export const STRENGTH_EXERCISES: readonly ExerciseDef[] = [
  { key: 'pushups', family: 'STRENGTH', label: 'Push-ups', unitValue: 180, step: 1, rate: { STRENGTH: '1 pt each', CARDIO_CORE: '1 = 0.1 km' }, singular: 'push-up', plural: 'push-ups' },
  { key: 'pullups', family: 'STRENGTH', label: 'Pull-ups', unitValue: 900, step: 1, rate: { STRENGTH: '5 pts each', CARDIO_CORE: '1 = 0.5 km' }, singular: 'pull-up', plural: 'pull-ups' },
  { key: 'squats', family: 'STRENGTH', label: 'Squats', unitValue: 60, step: 1, rate: { STRENGTH: '0.33 pt each · 3 = 1 pt', CARDIO_CORE: '3 = 0.1 km' }, singular: 'squat', plural: 'squats' },
]

export const CARDIO_EXERCISES: readonly ExerciseDef[] = [
  { key: 'distanceTenths', family: 'CARDIO_CORE', label: 'Run / Walk', unitHint: 'km', unitValue: 180, step: 1, rate: { STRENGTH: '0.1 km = 1 pt · walk or run', CARDIO_CORE: '0.1 km steps · walk or run' }, singular: 'km', plural: 'km' },
  { key: 'plankSeconds', family: 'CARDIO_CORE', label: 'Plank', unitHint: 'M:SS', unitValue: 20, step: 9, rate: { STRENGTH: '9 sec = 1 pt', CARDIO_CORE: '9 sec = 0.1 km' }, singular: 'plank', plural: 'plank' },
  { key: 'jumps', family: 'CARDIO_CORE', label: 'Skip Rope / Jumping Jacks', unitHint: 'jumps', unitValue: 9, step: 20, rate: { STRENGTH: '20 jumps = 1 pt', CARDIO_CORE: '20 jumps = 0.1 km' }, singular: 'jump', plural: 'jumps' },
]

export const ALL_EXERCISES: readonly ExerciseDef[] = [...STRENGTH_EXERCISES, ...CARDIO_EXERCISES]
const CARDIO_FIRST: readonly ExerciseDef[] = [...CARDIO_EXERCISES, ...STRENGTH_EXERCISES]
/** All six, those of the day's own kind first. */
export const exercisesFor = (type: DayType) => (type === 'STRENGTH' ? ALL_EXERCISES : CARDIO_FIRST)
/** A Special Event done as strength is the day number in push-ups — no splitting into anything else. */
export const SPECIAL_EVENT_EXERCISES: readonly ExerciseDef[] = STRENGTH_EXERCISES.filter((d) => d.key === 'pushups')
export const exerciseDef = (key: ExerciseKey) => ALL_EXERCISES.find((e) => e.key === key) as ExerciseDef

export const emptyWorkout = (): WorkoutValues => ({ pushups: 0, pullups: 0, squats: 0, distanceTenths: 0, plankSeconds: 0, jumps: 0 })

/** What a workout is worth, strength and cardio together. Twin of he_units. */
export const workoutUnits = (v: WorkoutValues, exercises: readonly ExerciseDef[] = ALL_EXERCISES) =>
  exercises.reduce((sum, d) => sum + v[d.key] * d.unitValue, 0)

/** Units toward a mission: only its own exercises count (a Special Event ignores all but push-ups). */
export const missionUnits = (mission: Mission, v: WorkoutValues) => workoutUnits(v, mission.exercises)

/** Matches SQL: round(distance_km * 10)::int (numeric(5,1) is already exact). */
export const kmToTenths = (km: number) => Math.round(km * 10)
export const tenthsToKm = (tenths: number) => Math.round(tenths) / 10

/** Which family a saved Special Event log is scored in (cardio only with the policy flag). */
export function specialFamilyOf(v: WorkoutValues): DayType {
  if (!SPECIAL_EVENT_ALLOW_CARDIO_ALT) return 'STRENGTH'
  return workoutUnits(v, STRENGTH_EXERCISES) === 0 && workoutUnits(v, CARDIO_EXERCISES) > 0 ? 'CARDIO_CORE' : 'STRENGTH'
}

/** Mission for a stored day (resolves the Special Event family from the values). */
export function missionForValues(iso: ISODate, type: DayType, mode: DayMode, v: WorkoutValues): Mission {
  return missionFor(iso, mode === 'SPECIAL_EVENT' ? specialFamilyOf(v) : type, mode)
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
// Auto-balancer (checkbox splitter). `defs` are the mission's exercises; values of any others are kept as they are.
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

function zeroUnchecked(defs: readonly ExerciseDef[], values: WorkoutValues, checked: readonly ExerciseKey[]): WorkoutValues {
  const next = { ...values }
  for (const def of defs) if (!checked.includes(def.key)) next[def.key] = 0
  return next
}

const only = (defs: readonly ExerciseDef[], keys: readonly ExerciseKey[]) => defs.filter((d) => keys.includes(d.key))

/** Fresh equal split of `totalUnits` across the checked exercises. */
export function autoFill(
  defs: readonly ExerciseDef[],
  checked: readonly ExerciseKey[],
  totalUnits: number,
  base: WorkoutValues = emptyWorkout(),
): WorkoutValues {
  const cleared = zeroUnchecked(defs, base, [])
  const picked = only(defs, checked)
  if (picked.length === 0) return cleared
  return applyAllocation(cleared, allocate(picked, picked.map(() => 1), totalUnits))
}

/**
 * The user set `changedKey` to `newValue`: keep it, then recompute the other
 * checked rows (by their current ratio) so the total lands on `totalUnits`.
 */
export function rebalance(
  defs: readonly ExerciseDef[],
  values: WorkoutValues,
  checked: readonly ExerciseKey[],
  changedKey: ExerciseKey,
  newValue: number,
  totalUnits: number,
): WorkoutValues {
  const next = zeroUnchecked(defs, { ...values, [changedKey]: Math.max(0, Math.round(newValue)) }, checked)
  const others = only(defs, checked).filter((d) => d.key !== changedKey)
  if (others.length === 0) return next
  const fixedUnits = next[changedKey] * exerciseDef(changedKey).unitValue
  const weights = others.map((d) => values[d.key] * d.unitValue)
  return applyAllocation(next, allocate(others, weights, totalUnits - fixedUnits))
}

/** A box was unchecked (or the target changed): zero unchecked rows and refill the checked ones. */
export function redistribute(
  defs: readonly ExerciseDef[],
  values: WorkoutValues,
  checked: readonly ExerciseKey[],
  totalUnits: number,
): WorkoutValues {
  const next = zeroUnchecked(defs, values, checked)
  const picked = only(defs, checked)
  if (picked.length === 0) return next
  return applyAllocation(next, allocate(picked, picked.map((d) => next[d.key] * d.unitValue), totalUnits))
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

/** `n / d` to 2 decimals, halves up like to_char in SQL: dividing first would leave some of them a hair short. */
const hundredths = (n: number, d: number) => (Math.round((n * 100) / d) / 100).toFixed(2)

/** Units → km ("1.0", or "0.25" when not a whole 0.1 km). */
export function formatKmUnits(units: number): string {
  const u = Math.max(0, units)
  const km = UNITS_PER_POINT * 10
  return u % UNITS_PER_POINT === 0 ? (u / km).toFixed(1) : hundredths(u, km)
}

/** Units → points string, rounded to 2 decimals: "15", "15.33", "0.67". */
export function formatPoints(units: number): string {
  const u = Math.max(0, units)
  return u % UNITS_PER_POINT === 0 ? String(u / UNITS_PER_POINT) : hundredths(u, UNITS_PER_POINT)
}

/** Units → human amount, the way the day is shown: "15.33 pts" or "1.5 km". */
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

/** "12 push-ups", "1.0 km", "0:45 plank", "100 jumps" */
function amountOf({ key, singular, plural }: ExerciseDef, n: number): string {
  if (key === 'distanceTenths') return formatKm(n)
  if (key === 'plankSeconds') return `${formatPlank(n)} plank`
  return `${formatCount(n)} ${n === 1 ? singular : plural}`
}

/** "12 push-ups + 2 pull-ups + 1.0 km": all of it, the day's own kind first. */
export const summarizeWorkout = (type: DayType, v: WorkoutValues): string =>
  exercisesFor(type)
    .filter((d) => v[d.key] > 0)
    .map((d) => amountOf(d, v[d.key]))
    .join(' + ')

/** One exercise with nothing else around to say what the km are: "1.0 km run/walk". The rest reads as in a summary. */
export const exerciseText = (def: ExerciseDef, n: number): string => amountOf(def, n) + (def.key === 'distanceTenths' ? ' run/walk' : '')

/** "31 PUSH-UPS!" / "3.1 KM!" */
export function missionHeadline(mission: Mission, multiplier = 1): string {
  const t = mission.target * multiplier
  return mission.family === 'STRENGTH' ? `${formatCount(t)} PUSH-UP${t === 1 ? '' : 'S'}!` : `${(t / 10).toFixed(1)} KM!`
}

/** "31 push-ups", "3.1 km" — plain target text. */
export function targetText(family: DayType, target: number): string {
  return family === 'STRENGTH' ? `${formatCount(target)} push-up${target === 1 ? '' : 's'}` : formatKm(target)
}

/**
 * The mission with one exercise only: ["31 push-ups", "7 pull-ups", "93 squats", "3.1 km run/walk", "4:39 plank", "620 jumps"]
 * (a Special Event: ["100 push-ups"]).
 */
export const missionEquivalents = (mission: Mission, multiplier = 1): string[] =>
  mission.exercises.map((d) => exerciseText(d, singleExerciseTarget(mission, d.key, multiplier)))

/** What else counts for a Regular day, after its headline: "7 pull-ups · 93 squats · 3.1 km run/walk · …, or any mix". */
export const alternativesText = (mission: Mission): string => `${missionEquivalents(mission).slice(1).join(' · ')}, or any mix`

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

/**
 * What scheduled rest days hold of the skips in hand, soonest first, and the reserved ones that leaves free. They can also
 * count on reserved skips that later months will add, but only the ones in hand can pay for anything now.
 */
function setAside(scheduled: readonly ScheduledSkip[], reserved: number) {
  let free = reserved
  const held = scheduled
    .filter((x) => x.affordable)
    .map((x) => {
      const fromBanked = Math.min(x.fromBanked, free)
      free -= fromBanked
      return { date: x.date, month: yearMonthOf(x.date), fromExpiring: x.fromExpiring, fromBanked }
    })
  return { held, free }
}

// ---------------------------------------------------------------------------
// Missed days: grace, last chance and the skips that can still pay for them
// ---------------------------------------------------------------------------

export const isOut = (s: MemberStatus | null | undefined) => s === 'ELIMINATED'
/** In the game, with a missed day to sort out. */
export const owesDays = (s: MemberStatus | null | undefined) => s === 'GRACE' || s === 'LAST_CHANCE'

/** A day that closed unfinished can still be logged late for 3 full days: until 4:00 AM on this one. Twin of he_late_until. */
export const lateUntil = (missed: ISODate): ISODate => addDays(missed, GRACE_DAYS + 1)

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

/** What can pay for one missed day before its cutoff. */
export interface MissedFunds {
  cost: number
  /** Free skips: the expiring ones of the missed day's own month, and reserved ones in hand. */
  expiring: number
  reserved: number
  /** What each scheduled rest day would add if it were cancelled, soonest first: nothing if it goes by another month's skips. */
  rests: { date: ISODate; expiring: number; reserved: number }[]
}

export function fundsForMissed(args: {
  missed: ISODate
  /** Reserved skips in hand today. */
  reserved: number
  /** Expiring skips left in the missed day's month. */
  expiringLeft: number
  /** All rest days scheduled from today on (forecastSkips), soonest first. */
  scheduled: readonly ScheduledSkip[]
}): MissedFunds {
  const { held, free } = setAside(args.scheduled, args.reserved)
  const rests = args.scheduled.map(({ date }) => {
    const h = held.find((x) => x.date === date)
    return { date, expiring: h && h.month === yearMonthOf(args.missed) ? h.fromExpiring : 0, reserved: h?.fromBanked ?? 0 }
  })
  return { cost: skipCostOf(args.missed), expiring: rests.reduce((n, x) => n - x.expiring, args.expiringLeft), reserved: free, rests }
}

/** The skips that pay for it once the rest days in `cancelled` are off, or how many are still missing. Twin of pay_missed_day. */
export function payForMissed(funds: MissedFunds, cancelled: readonly ISODate[]) {
  const off = funds.rests.filter((x) => cancelled.includes(x.date))
  const banked = off.reduce((n, x) => n + x.reserved, funds.reserved)
  const plan = planSkipSpend(funds.cost, { expiringLeft: off.reduce((n, x) => n + x.expiring, funds.expiring), banked })
  return { ...plan, short: plan.affordable ? 0 : plan.fromBanked - banked }
}

/**
 * What it takes to undo a finished workout: nothing while its day isn't over, or if it is from before their first one, and else the skips
 * a rest day would take. Nothing either if friends had saved it in every group (`saved`): then it goes back to that. The reserved skips it
 * earned (`earned`) go as well, so those have to be there still. Twin of undo_workout.
 */
export function undoCost(args: { date: ISODate; today: ISODate; firstDay: ISODate; funds: MissedFunds; reserved: number; earned: number; saved?: boolean }) {
  const { date, today, earned } = args
  const over = date < today && date >= args.firstDay && !args.saved
  const pay = payForMissed(over ? args.funds : { ...args.funds, cost: 0 }, [])
  const spare = over ? args.funds.reserved - pay.fromBanked : args.reserved
  return {
    /** Skips it takes, and of which kind. */
    cost: pay.cost,
    expiring: pay.fromExpiring,
    reserved: pay.fromBanked,
    /** How many of those they don't have: it can't be undone then. */
    short: pay.short,
    takenBack: earned,
    /** The skips it earned are spent already: it can't be undone then either. */
    spent: pay.short === 0 && spare < earned,
    /** It can be logged late again, which brings those skips back. */
    late: pay.cost > 0 && today < lateUntil(date),
  }
}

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
 * then free reserved ones; after that, scheduled rest days give theirs up: same-month expiring before reserved, the soonest
 * day first. A rest on `at` itself, which has just begun, only goes when no later one is left, and the one on the day that is
 * closing right then after that: it makes that day a missed one too, which still beats being out.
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
  const { held, free } = setAside(args.scheduled, args.reserved)
  const pools: { bucket: SkipBucket; month: string | null; source: ISODate | null; left: number; free: boolean }[] = []
  for (const month of new Set(args.owed.map(yearMonthOf))) {
    const taken = held.reduce((n, h) => n + (h.month === month ? h.fromExpiring : 0), 0)
    pools.push({ bucket: 'EXPIRING', month, source: null, left: args.expiringLeft(month) - taken, free: true })
  }
  pools.push({ bucket: 'BANKED', month: null, source: null, left: free, free: true })
  const closing = addDays(at, -1)
  for (const h of held) {
    if (h.date < closing) continue // a rest day that is over by then
    pools.push({ bucket: 'EXPIRING', month: h.month, source: h.date, left: h.fromExpiring, free: false })
    pools.push({ bucket: 'BANKED', month: null, source: h.date, left: h.fromBanked, free: false })
  }
  const lastResort = (source: ISODate | null) => (source === closing ? 2 : source === at ? 1 : 0)
  const rank = (p: (typeof pools)[number]) =>
    [p.free ? 0 : 1, p.free ? 0 : lastResort(p.source), p.bucket === 'EXPIRING' ? 0 : 1, p.source ?? ''].join('|')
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

/**
 * The cutoff for missed days, for everyone of someone's groups at once. A skip pays for a day in all of them. When there aren't enough, they are
 * out of a group: the one that takes the most skips goes first (then the newest one), so that what they have keeps them in as many as it can.
 * `groups`: the days each still waits for, the oldest group first. `plan`: planOwed for some of those days. Twin of he_end_grace in supabase/schema.sql.
 */
export function settleCutoff(
  groups: readonly { id: string; owed: readonly ISODate[] }[],
  plan: (owed: readonly ISODate[]) => OwedCredit[] | null,
): { out: string[]; credits: OwedCredit[] } {
  let left = groups.filter((g) => g.owed.length > 0)
  const out: string[] = []
  const costOf = (g: (typeof left)[number]) => g.owed.reduce((n, d) => n + skipCostOf(d), 0)
  for (;;) {
    const credits = plan([...new Set(left.flatMap((g) => g.owed))].sort())
    if (credits || left.length === 0) return { out, credits: credits ?? [] }
    const worst = left.reduce((a, b) => (costOf(b) >= costOf(a) ? b : a))
    left = left.filter((g) => g !== worst)
    out.push(worst.id)
  }
}

/** "Barkada", "Barkada and Gym Bros", "Barkada, Gym Bros and Family". Twin of he_group_names. */
export const nameList = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join())

/** "Apr 11", "Apr 11 and Apr 12", "Apr 11, Apr 12 and 3 more". Twin of he_day_list. */
export function dayList(dates: readonly ISODate[]): string {
  const days = dates.map(formatShortDate)
  return days.length > 3 ? `${days.slice(0, 2).join(', ')} and ${days.length - 2} more` : nameList(days)
}

/** The rest days a plan calls off, soonest first. */
export const pulledDays = (credits: readonly OwedCredit[]): ISODate[] =>
  [...new Set(credits.map((c) => c.source).filter((d) => d !== null))].sort()

// The load of a friend's day (shares, rescue_carry_units) is stored in thirds of a point. It can be carried with any
// exercises, whatever either of them does that day.

/** What a friend's REGULAR day weighs, as it is stored. Twin of he_day_load. */
export const loadFor = (iso: ISODate) => dayNumber(iso) * LOAD_PER_POINT

/** A stored load in the units workouts score in. Twin of he_load_units. */
export const loadUnits = (load: number) => (load * UNITS_PER_POINT) / LOAD_PER_POINT

/** "31 pts" / "3.1 km": a load in words, the way the helper's day is shown. */
export const formatLoad = (type: DayType, load: number) => formatUnits(type, loadUnits(load))

/** Units of a savior's REGULAR workout still free to carry someone: beyond their own 1× and other loads. */
export function carryCapacity(mission: Mission, units: number, otherLoads: number): number {
  return units - finishNeed(mission, otherLoads)
}

/** Units needed to finish a workout: the 1× mission plus the loads carried on top. */
export function finishNeed(mission: Mission, load: number): number {
  return mission.requiredUnits + loadUnits(load)
}

export const isWorkoutDone = (s: LogStatus | undefined | null) =>
  s === 'CLEARED' || s === 'SPECIAL_CLEARED'
/** Worked out on the day itself. */
export const isDoneOnTime = (l: { status: LogStatus; resolved_via: ResolvedVia | null } | undefined) =>
  isWorkoutDone(l?.status) && (l?.resolved_via ?? 'normal') === 'normal'
/** Worked out by themselves, on the day or logged late: what a perfect month is made of. */
export const isOwnWorkout = (l: { status: LogStatus; resolved_via: ResolvedVia | null } | undefined) =>
  isDoneOnTime(l) || (l?.status === 'CLEARED' && l.resolved_via === 'grace_self')
/** A perfect month: all of its days are their own workouts. A rest, a skip, a day a friend saved or one before they joined breaks it. */
export const isPerfectMonth = (iso: ISODate, own: (date: ISODate) => boolean) => monthDates(iso).every(own)
export const isSettledStatus = (s: LogStatus | undefined | null) =>
  isWorkoutDone(s) || s === 'SKIPPED' || s === 'SAVED'

// PICTURE/VIDEO OFF
// /** A settled day with its group chat video, whatever the day was: a workout, a skip or a friend's help. A video month is made of these. */
// export const hasVideo = (l: { status: LogStatus; resolved_via: ResolvedVia | null; video_posted: boolean } | undefined) =>
//   !!l?.video_posted && isSettledStatus(l.status) && l.resolved_via !== 'elsewhere'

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
// Who won
// ---------------------------------------------------------------------------

/** What someone's year came to. */
export interface YearResult {
  points: number
  /** How many of their days were worked out, rested, done by a friend, or missed. */
  workouts: number
  rests: number
  saved: number
  missed: number
}

/**
 * The points of a day someone worked out, on time or logged late: its number, and for a Special Event the day of the year. What they did on top of
 * it adds nothing, and rests, missed days and days a friend did are worth nothing. So whoever rested least has the most.
 */
export const pointsFor = (iso: ISODate, mode: DayMode): number => missionFor(iso, 'STRENGTH', mode).target

/** Someone's year, from all their days. Twin of challenge_results. */
export function resultsOf(days: readonly { log_date: ISODate; mode: DayMode; status: LogStatus }[]): YearResult {
  const count = (fits: (s: LogStatus) => boolean) => days.filter((d) => fits(d.status)).length
  return {
    points: days.reduce((n, d) => n + (isWorkoutDone(d.status) ? pointsFor(d.log_date, d.mode) : 0), 0),
    workouts: count(isWorkoutDone),
    rests: count((s) => s === 'SKIPPED'),
    saved: count((s) => s === 'SAVED'),
    missed: count((s) => s === 'MISSED'),
  }
}

/** Places by points, best first. The same points share a place, and the next one is skipped: 1, 1, 3. */
export function ranked<T extends { points: number }>(rows: readonly T[]): (T & { place: number })[] {
  const sorted = [...rows].sort((a, b) => b.points - a.points)
  return sorted.map((x) => ({ ...x, place: sorted.findIndex((y) => y.points === x.points) + 1 }))
}

/** The winners are known from Jan 1, 2028 on, and final once Dec 31 can't be logged late any more: 4:00 AM on this day. */
export const RESULTS_FINAL = lateUntil(CHALLENGE_END)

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

/** Year totals of a plan at 1×: every day as planned, and the same with all 3 Special Events done as push-ups. */
export function yearTotals(plan: DayPlan): { regular: PathTotals; withSpecials: PathTotals } {
  const regular: PathTotals = { pushups: 0, strengthDays: 0, cardioTenths: 0, cardioDays: 0 }
  const withSpecials: PathTotals = { ...regular }
  for (const iso of challengeDates()) {
    const info = getDayInfo(iso)
    for (const path of [regular, withSpecials]) {
      const special = path === withSpecials && info.isSpecialEvent
      if (special) {
        path.strengthDays++
        path.pushups += info.specialPushups
      } else if (planDayType(plan, iso) === 'STRENGTH') {
        path.strengthDays++
        path.pushups += info.target
      } else {
        path.cardioDays++
        path.cardioTenths += info.target
      }
    }
  }
  return { regular, withSpecials }
}

/** Key test dates for the Preview Date switcher. Hints are computed, so they never drift from the rules. */
export const PREVIEW_PRESETS: readonly { date: ISODate; tag: string }[] = [
  { date: '2027-01-01', tag: 'Day 1' },
  { date: '2027-01-02', tag: 'Day 2' },
  { date: '2027-01-31', tag: 'Jan Boss 🔒' },
  { date: '2027-02-01', tag: 'New month 🏅' },
  { date: '2027-04-10', tag: 'Day 100 ⭐' },
  { date: '2027-07-19', tag: 'Day 200 ⭐' },
  { date: '2027-10-27', tag: 'Day 300 ⭐' },
  { date: '2027-12-31', tag: 'Final Boss 🔒' },
]

/** "31 push-ups" / "0.2 km" / "4.0 km or 100 push-ups" for a preview chip. */
export function previewHint(iso: ISODate, type: DayType): string {
  const info = getDayInfo(iso)
  const base = targetText(type, info.target)
  return info.isSpecialEvent ? `${base} or ${targetText('STRENGTH', info.specialPushups)}` : base
}
