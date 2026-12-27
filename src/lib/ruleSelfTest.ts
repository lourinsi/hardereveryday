/**
 * Self-test for the 2027 rule engine. Pure (no React / DOM / Supabase), so it
 * runs both in Node (`npm run test:rules`) and in the browser console during
 * `npm run dev`. Every anchor below comes straight from the rules spec.
 */
import * as E from './harderEveryday.ts'

interface Anchor {
  date: E.ISODate
  doy: number
  type: E.DayType
  boss?: boolean
  pushups?: number
  tenths?: number
  plank?: string
  jumps?: number
  pullups?: number
  squats?: number
}

const ANCHORS: Anchor[] = [
  { date: '2027-01-01', doy: 1, type: 'STRENGTH', pushups: 1 },
  { date: '2027-01-02', doy: 2, type: 'CARDIO_CORE', tenths: 1, plank: '0:09', jumps: 20 },
  { date: '2027-01-03', doy: 3, type: 'STRENGTH', pushups: 3 },
  { date: '2027-01-04', doy: 4, type: 'CARDIO_CORE', tenths: 3, plank: '0:27', jumps: 60 },
  { date: '2027-01-28', doy: 28, type: 'CARDIO_CORE', tenths: 27 },
  { date: '2027-01-29', doy: 29, type: 'STRENGTH', pushups: 29 },
  { date: '2027-01-30', doy: 30, type: 'CARDIO_CORE', boss: true, tenths: 31, plank: '4:39', jumps: 620 },
  { date: '2027-01-31', doy: 31, type: 'STRENGTH', boss: true, pushups: 31 },
  { date: '2027-02-01', doy: 32, type: 'CARDIO_CORE', tenths: 10, plank: '1:30', jumps: 200 },
  { date: '2027-02-02', doy: 33, type: 'STRENGTH', pushups: 12 },
  { date: '2027-02-27', doy: 58, type: 'CARDIO_CORE', boss: true, tenths: 59 },
  { date: '2027-02-28', doy: 59, type: 'STRENGTH', boss: true, pushups: 59 },
  { date: '2027-03-30', doy: 89, type: 'STRENGTH', boss: true, pushups: 90 },
  { date: '2027-03-31', doy: 90, type: 'CARDIO_CORE', boss: true, tenths: 90 },
  { date: '2027-05-01', doy: 121, type: 'STRENGTH', pushups: 41 },
  { date: '2027-12-28', doy: 362, type: 'CARDIO_CORE', tenths: 137 },
  { date: '2027-12-29', doy: 363, type: 'STRENGTH', pushups: 139 },
  { date: '2027-12-30', doy: 364, type: 'CARDIO_CORE', boss: true, tenths: 365, plank: '54:45', jumps: 7300 },
  { date: '2027-12-31', doy: 365, type: 'STRENGTH', boss: true, pushups: 365, pullups: 92, squats: 1095 },
]

const SPECIALS = [
  { date: '2027-04-10', doy: 100, weekday: 6, tenths: 39, pushups: 100 },
  { date: '2027-07-19', doy: 200, weekday: 1, tenths: 78, pushups: 200 },
  { date: '2027-10-27', doy: 300, weekday: 3, tenths: 116, pushups: 300 },
]

function subsets<T>(items: readonly T[]): T[][] {
  const out: T[][] = []
  for (let mask = 1; mask < 1 << items.length; mask++) out.push(items.filter((_, i) => mask & (1 << i)))
  return out
}

export function runRuleSelfTest(): { checks: number; failures: string[] } {
  const failures: string[] = []
  let checks = 0
  const eq = (label: string, actual: unknown, expected: unknown) => {
    checks++
    if (actual !== expected) failures.push(`${label}: expected ${String(expected)}, got ${String(actual)}`)
  }
  const ok = (label: string, cond: boolean) => {
    checks++
    if (!cond) failures.push(label)
  }
  const w = (v: Partial<E.WorkoutValues>): E.WorkoutValues => ({ ...E.emptyWorkout(), ...v })

  // --- Calendar basics ------------------------------------------------------
  eq('2027 has 365 days', E.challengeDates().length, 365)
  eq('Feb 2027 has 28 days', E.daysInMonth(2027, 1), 28)
  eq('Jan 1, 2027 is a Friday', E.weekdayOf('2027-01-01'), 5)
  eq('Dec 31 is day 365', E.dayOfYear('2027-12-31'), 365)

  // --- Spec anchors ---------------------------------------------------------
  for (const a of ANCHORS) {
    const info = E.getDayInfo(a.date)
    const m = E.missionFor(a.date)
    const tag = `${a.date} (D${a.doy})`
    eq(`${tag} day-of-year`, info.dayOfYear, a.doy)
    eq(`${tag} type`, info.dayType, a.type)
    eq(`${tag} boss`, info.isBoss, !!a.boss)
    eq(`${tag} skip cost`, info.skipCost, a.boss ? E.BOSS_SKIP_COST : 1)
    if (a.pushups !== undefined) {
      eq(`${tag} push-ups`, m.target, a.pushups)
      eq(`${tag} pure push-ups`, E.singleExerciseTarget(m, 'pushups'), a.pushups)
    }
    if (a.tenths !== undefined) {
      eq(`${tag} tenths`, m.target, a.tenths)
      eq(`${tag} pure km`, E.singleExerciseTarget(m, 'distanceTenths'), a.tenths)
    }
    if (a.plank) eq(`${tag} pure plank`, E.formatPlank(E.singleExerciseTarget(m, 'plankSeconds')), a.plank)
    if (a.jumps !== undefined) eq(`${tag} pure jumps`, E.singleExerciseTarget(m, 'jumps'), a.jumps)
    if (a.pullups !== undefined) eq(`${tag} pure pull-ups`, E.singleExerciseTarget(m, 'pullups'), a.pullups)
    if (a.squats !== undefined) eq(`${tag} pure squats`, E.singleExerciseTarget(m, 'squats'), a.squats)
  }

  // --- True DOY parity, every day --------------------------------------------
  for (const iso of E.challengeDates()) {
    const doy = E.dayOfYear(iso)
    if (E.dayTypeOf(iso) !== (doy % 2 === 1 ? 'STRENGTH' : 'CARDIO_CORE')) failures.push(`${iso} parity`)
    checks++
  }

  // --- Special Event days ---------------------------------------------------
  eq('exactly 3 Special Event days', E.challengeDates().filter(E.isSpecialEventDay).length, 3)
  for (const s of SPECIALS) {
    const info = E.getDayInfo(s.date)
    const regular = E.missionFor(s.date)
    const special = E.missionFor(s.date, 'SPECIAL_EVENT')
    const tag = `${s.date} (Day ${s.doy})`
    eq(`${tag} day-of-year`, info.dayOfYear, s.doy)
    eq(`${tag} weekday`, info.weekday, s.weekday)
    eq(`${tag} is cardio by parity`, info.dayType, 'CARDIO_CORE')
    eq(`${tag} not a boss day`, info.isBoss, false)
    eq(`${tag} skip cost`, info.skipCost, 1)
    eq(`${tag} regular tenths`, regular.target, s.tenths)
    eq(`${tag} regular bonus`, regular.clearBonus, 0)
    eq(`${tag} special family`, special.family, 'STRENGTH')
    eq(`${tag} special push-ups`, special.target, s.pushups)
    eq(`${tag} special bonus`, special.clearBonus, 3)
    // The Special Event can't be split: push-ups only. The Regular cardio still mixes freely.
    eq(`${tag} special is push-ups only`, special.exercises.map((d) => d.key).join(), 'pushups')
    eq(`${tag} special equivalents`, E.missionEquivalents(special).join(' / '), `${s.pushups} push-ups`)
    ok(`${tag} ${s.pushups} push-ups clear the special`, E.evaluateWorkout(special, w({ pushups: s.pushups })).cleared)
    ok(`${tag} pull-ups don't count`, !E.evaluateWorkout(special, w({ pullups: s.pushups })).cleared)
    ok(`${tag} squats don't top up`, !E.evaluateWorkout(special, w({ pushups: s.pushups - 1, squats: 99 })).cleared)
    eq(`${tag} sanitize drops the split`, JSON.stringify(E.sanitizeWorkout(special, w({ pushups: 60, pullups: 10, squats: 5 }))), JSON.stringify(w({ pushups: 60 })))
    eq(`${tag} regular cardio still mixes`, regular.exercises.length, 3)
    ok(`${tag} regular cardio split clears`, E.evaluateWorkout(regular, E.autoFill(regular.family, ['distanceTenths', 'plankSeconds', 'jumps'], regular.requiredUnits)).cleared)
  }
  let threw = false
  try {
    E.missionFor('2027-04-11', 'SPECIAL_EVENT')
  } catch {
    threw = true
  }
  ok('Special Event is refused outside Days 100/200/300', threw)

  // --- Year totals ------------------------------------------------------------
  const { regular, withSpecials } = E.yearTotals()
  eq('regular push-ups', regular.pushups, 14_337)
  eq('regular strength days', regular.strengthDays, 183)
  eq('regular cardio km (tenths)', regular.cardioTenths, 14_089)
  eq('regular cardio days', regular.cardioDays, 182)
  eq('all-specials push-ups', withSpecials.pushups, 14_937)
  eq('all-specials strength days', withSpecials.strengthDays, 186)
  eq('all-specials cardio km (tenths)', withSpecials.cardioTenths, 13_856)
  eq('all-specials cardio days', withSpecials.cardioDays, 179)

  // --- Integer scoring --------------------------------------------------------
  eq('strength formula (thirds of a point)', E.strengthUnits(w({ pullups: 1, pushups: 1, squats: 1 })), 16)
  eq('cardio formula', E.cardioPoints(w({ distanceTenths: 1, plankSeconds: 1, jumps: 1 })), 209)
  eq('1 pull-up = 4 push-ups = 12 squats',
    [E.strengthUnits(w({ pullups: 1 })), E.strengthUnits(w({ pushups: 4 })), E.strengthUnits(w({ squats: 12 }))].join(),
    '12,12,12')
  eq('3 squats = 1 push-up', E.strengthUnits(w({ squats: 3 })), E.strengthUnits(w({ pushups: 1 })))
  eq('points display rounds to 2 decimals', [1, 2, 3, 46, 47, 0].map(E.formatPoints).join(), '0.33,0.67,1,15.33,15.67,0')
  eq('strength units text', E.formatUnits('STRENGTH', 4), '1.33 pts')
  eq('0.1 km = 9 s plank = 20 jumps',
    [E.cardioPoints(w({ distanceTenths: 1 })), E.cardioPoints(w({ plankSeconds: 9 })), E.cardioPoints(w({ jumps: 20 }))].join(),
    '180,180,180')
  const d1 = E.missionFor('2027-01-01')
  ok('D1: 1 push-up clears', E.evaluateWorkout(d1, w({ pushups: 1 })).cleared)
  ok('D1: 2 squats do not clear', !E.evaluateWorkout(d1, w({ squats: 2 })).cleared)
  ok('D1: 3 squats clear', E.evaluateWorkout(d1, w({ squats: 3 })).cleared)
  eq('D1 equivalents', E.missionEquivalents(d1).join(), '1 push-up,1 pull-up,3 squats')
  eq('D31 squats = 3 × push-ups', E.singleExerciseTarget(E.missionFor('2027-01-31'), 'squats'), 93)
  const d2 = E.missionFor('2027-01-02')
  ok('D2: 9 s plank clears', E.evaluateWorkout(d2, w({ plankSeconds: 9 })).cleared)
  ok('D2: 8 s plank does not clear', !E.evaluateWorkout(d2, w({ plankSeconds: 8 })).cleared)
  ok('D2: 20 jumps clear', E.evaluateWorkout(d2, w({ jumps: 20 })).cleared)
  ok('D2: 19 jumps do not clear', !E.evaluateWorkout(d2, w({ jumps: 19 })).cleared)
  const may1 = E.missionFor('2027-05-01')
  ok('May 1: 41 push-ups clear', E.evaluateWorkout(may1, w({ pushups: 41 })).cleared)
  // No 2× farming: finishing always needs exactly 1× (plus any friend you carry), and only
  // Special Events (+3) and rescues (+1) earn skips.
  eq('finishing needs exactly 1×', E.finishNeed(may1, 0), may1.requiredUnits)
  eq('a carried friend adds their load', E.finishNeed(may1, 82), may1.requiredUnits + 82)
  eq('no Regular day pays a clear bonus', E.challengeDates().filter((d) => E.missionFor(d).clearBonus !== 0).length, 0)
  eq('km rounding matches SQL round(km*10)', E.kmToTenths(3.1), 31)

  // --- Skip economy ------------------------------------------------------------
  eq('Boss Days cost 2 skips', E.BOSS_SKIP_COST, 2)
  eq('every Boss Day costs 2', E.challengeDates().filter((d) => E.isBossDay(d) && E.skipCostOf(d) !== 2).length, 0)
  eq('every other day costs 1', E.challengeDates().filter((d) => !E.isBossDay(d) && E.skipCostOf(d) !== 1).length, 0)
  const spend = E.planSkipSpend(E.BOSS_SKIP_COST, { expiringLeft: 1, banked: 3 })
  eq('boss skip burns expiring first', `${spend.fromExpiring}+${spend.fromBanked}`, '1+1')
  const forecast = (dates: E.ISODate[], reserved: number, jan = 4) =>
    E.forecastSkips(
      dates,
      reserved,
      Array.from({ length: 12 }, (_, m) => ({ expiringLeft: m === 0 ? jan : 4, reservedToCome: m === 0 ? 0 : 1 })),
    )
      .map((x) => (x.affordable ? `${x.fromExpiring}+${x.fromBanked}` : `short ${x.short}`))
      .join(' ')
  eq('scheduled skips burn expiring, then reserved', forecast(['2027-01-05', '2027-01-04', '2027-01-06', '2027-01-07', '2027-01-08'], 1), '1+0 1+0 1+0 1+0 0+1')
  eq('scheduled skips use their own month', forecast(['2027-01-05', '2027-02-05'], 0, 1), '1+0 1+0')
  eq('a scheduled Boss Day mixes both', forecast(['2027-01-30'], 1, 1), '1+1')
  eq('an unaffordable scheduled day spends nothing', forecast(['2027-01-30', '2027-01-31'], 1, 2), '2+0 short 1')
  eq('reserved skips still to come pay for later months', forecast(['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05'], 0), '1+0 1+0 1+0 1+0 0+1')
  ok('boss day with 1 skip total is not affordable', !E.canAffordSkip('2027-01-30', { expiringLeft: 1, banked: 0 }))
  ok('boss day with 1 expiring + 1 reserved is affordable', E.canAffordSkip('2027-01-31', { expiringLeft: 1, banked: 1 }))
  ok('normal day with 1 skip is affordable', E.canAffordSkip('2027-01-29', { expiringLeft: 0, banked: 1 }))
  const handedOut = (...months: string[]) => months.map((m) => ({ year_month: `2027-${m}`, banked_granted: true }))
  const onDays = ['2027-01-31', '2027-02-01', '2027-02-28', '2027-03-01'].map((d) => E.bankedOn(d, 3, handedOut('01', '02', '03')))
  eq('a reserved skip counts from the 1st of its month', onDays.join(' '), '1 2 2 3')
  eq('a month not handed out yet takes nothing away', E.bankedOn('2027-01-31', 1, [...handedOut('01'), { year_month: '2027-02', banked_granted: false }]), 1)
  eq('earned reserved skips count at once', E.bankedOn('2027-01-10', 4, handedOut('01')), 4)
  eq('reserved skips never go below 0', E.bankedOn('2027-01-31', 1, handedOut('01', '02', '03')), 0)
  eq('no day of the year is free to rest at 0 skips', E.challengeDates().filter((d) => E.canAffordSkip(d, { expiringLeft: 0, banked: 0 })).length, 0)

  // --- Perfect month (+1 reserved) -------------------------------------------------
  const month = (odd?: { status: E.LogStatus; resolved_via: E.ResolvedVia | null }) => (d: E.ISODate) =>
    E.isDoneOnTime(d === '2027-04-20' ? odd : { status: d === '2027-04-10' ? 'SPECIAL_CLEARED' : 'CLEARED', resolved_via: d < '2027-04-05' ? null : 'normal' })
  ok('a month of workouts is perfect', E.isPerfectMonth('2027-04-30', month({ status: 'CLEARED', resolved_via: 'normal' })))
  for (const status of ['SKIPPED', 'SAVED', 'MISSED', 'PENDING', undefined] as const) {
    ok(`one ${status ?? 'missing'} day breaks a perfect month`, !E.isPerfectMonth('2027-04-30', month(status && { status, resolved_via: null })))
  }
  for (const resolved_via of ['grace_self', 'elsewhere'] as const) {
    ok(`one day cleared by ${resolved_via} breaks a perfect month`, !E.isPerfectMonth('2027-04-30', month({ status: 'CLEARED', resolved_via })))
  }
  eq('February has 28 dates', E.monthDates('2027-02-10').length, 28)

  // --- The 4:00 AM Asia/Manila clock ------------------------------------------------
  /** An instant by the clock on a wall in Manila. */
  const at = (date: E.ISODate, time: string) => Date.parse(`${date}T${time}+08:00`)
  for (const [date, time, day, late] of [
    ['2026-12-31', '23:59:59', '2026-12-31', false], // the launch is at midnight sharp, not at 4:00 AM
    ['2027-01-01', '00:00:00', '2027-01-01', false],
    ['2027-01-01', '03:59:59', '2027-01-01', false],
    ['2027-01-01', '04:00:00', '2027-01-01', false],
    ['2027-01-02', '00:00:00', '2027-01-01', true],
    ['2027-01-02', '03:59:59', '2027-01-01', true],
    ['2027-01-02', '04:00:00', '2027-01-02', false],
    ['2027-02-01', '03:59:59', '2027-01-31', true],
    ['2027-02-01', '04:00:00', '2027-02-01', false],
    ['2027-04-12', '02:00:00', '2027-04-11', true],
    ['2027-04-12', '04:05:00', '2027-04-12', false],
    ['2028-01-01', '02:00:00', '2027-12-31', true],
    ['2028-01-01', '04:00:00', '2028-01-01', false],
  ] as const) {
    eq(`${date} ${time} counts for`, E.getEffectiveToday(at(date, time)), day)
    eq(`${date} ${time} is in the late-night window`, E.isLateNight(at(date, time)), late)
  }
  eq('16:00Z Dec 31 is Jan 1 on a Manila calendar', E.manilaDate(Date.UTC(2026, 11, 31, 16, 0, 0)), '2027-01-01')
  eq('launch instant', E.msUntilLaunch(Date.UTC(2026, 11, 31, 16, 0, 0)), 0)
  eq('Day 1 closes Jan 2 at 4:00 AM', E.closesAt('2027-01-01'), at('2027-01-02', '04:00:00'))
  eq('Day 1 lasts 28 hours', E.formatClock(E.msUntilRollover(at('2027-01-01', '00:00:00'))), '28:00:00')
  for (const [date, time, evening] of [
    ['2027-01-01', '00:30:00', false], // Day 1 has only just begun
    ['2027-01-01', '21:00:00', true],
    ['2027-02-10', '04:00:00', false],
    ['2027-02-10', '20:59:59', false],
    ['2027-02-10', '21:00:00', true],
    ['2027-02-11', '03:59:59', true],
  ] as const) {
    eq(`${date} ${time} is in the evening`, E.isEvening(at(date, time)), evening)
  }
  eq('every other day lasts 24', E.formatClock(E.msUntilRollover(at('2027-01-02', '04:00:00'))), '24:00:00')
  eq('2 hours left at 2:00 AM', E.formatClock(E.msUntilRollover(at('2027-04-12', '02:00:00'))), '02:00:00')

  // --- Missed days --------------------------------------------------------------
  const window = (missed: E.ISODate, used: boolean) => Object.values(E.missedWindow(missed, used)).join(' ')
  eq('Apr 11 missed: 3 full grace days, then the cutoff', window('2027-04-11', false), 'GRACE 2027-04-12 2027-04-15')
  eq('Jan 31 missed: grace runs into February', window('2027-01-31', false), 'GRACE 2027-02-01 2027-02-04')
  eq('no grace left: one day for a friend to save it', window('2027-04-11', true), 'LAST_CHANCE 2027-04-12 2027-04-13')
  eq('grace days count 1, 2, 3', ['2027-04-12', '2027-04-13', '2027-04-14'].map((d) => E.graceDay(d, '2027-04-12')).join(), '1,2,3')
  eq('the cutoff in words', E.formatCutoff('2027-04-15'), 'Apr 15 · 4:00 AM')

  /** `left`: April's expiring skips; March and May have none. Rest days take what forecastSkips says. */
  const pay = (owed: E.ISODate[], atDay: E.ISODate, left: number, reserved: number, rests: E.ISODate[] = [], mar = 0) => {
    const expiringLeft = (ym: string) => (ym === '2027-04' ? left : ym === '2027-03' ? mar : 0)
    const months = Array.from({ length: 12 }, (_, m) => ({ expiringLeft: expiringLeft(`2027-${String(m + 1).padStart(2, '0')}`), reservedToCome: m > 3 ? 1 : 0 }))
    const plan = E.planOwed({ owed, at: atDay, reserved, expiringLeft, scheduled: E.forecastSkips(rests, reserved, months) })
    return plan ? plan.map((c) => `${c.missed.slice(5)}:${c.bucket[0]}${c.source ? '<' + c.source.slice(5) : ''}`).join(' ') : 'out'
  }
  eq('nothing at all: out', pay(['2027-04-11'], '2027-04-15', 0, 0), 'out')
  eq('free expiring before free reserved', pay(['2027-04-11'], '2027-04-15', 1, 1), '04-11:E')
  eq('the closest rest day gives its skip up', pay(['2027-04-11'], '2027-04-15', 2, 0, ['2027-04-25', '2027-04-20']), '04-11:E<04-20')
  eq('a free skip goes before a scheduled one', pay(['2027-04-11'], '2027-04-15', 1, 1, ['2027-04-20']), '04-11:B')
  eq('same-month expiring before reserved', pay(['2027-04-11'], '2027-04-15', 1, 1, ['2027-04-20', '2027-05-02']), '04-11:E<04-20')
  eq('April skips never pay for March', pay(['2027-03-29'], '2027-04-02', 4, 0, ['2027-04-20']), 'out')
  eq('reserved ones do', pay(['2027-03-29'], '2027-04-02', 1, 1, ['2027-04-20', '2027-04-25']), '03-29:B<04-25')
  eq('a Boss Day takes 1 expiring + 1 reserved', pay(['2027-04-29'], '2027-05-03', 1, 1), '04-29:E 04-29:B')
  eq('a partial skip is combined with a pulled one', pay(['2027-04-29'], '2027-05-03', 0, 2, ['2027-05-20']), '04-29:B 04-29:B<05-20')
  eq('a pulled Boss Day pays twice', pay(['2027-04-11', '2027-04-12'], '2027-04-15', 2, 0, ['2027-04-29']), '04-11:E<04-29 04-12:E<04-29')
  eq('enough for one of two: none is touched', pay(['2027-04-11', '2027-04-12'], '2027-04-15', 1, 0, ['2027-04-20']), 'out')
  eq('a rest day the day before the cutoff keeps its skip', pay(['2027-04-11'], '2027-04-15', 1, 0, ['2027-04-14']), 'out')
  eq('one on the cutoff day goes last', pay(['2027-04-11'], '2027-04-15', 2, 0, ['2027-04-15', '2027-04-20']), '04-11:E<04-20')
  eq('but it goes', pay(['2027-04-11'], '2027-04-15', 1, 0, ['2027-04-15']), '04-11:E<04-15')
  eq('skips a later month will add can not pay now', pay(['2027-04-11'], '2027-04-15', 0, 0, ['2027-05-20']), 'out')

  // --- Verified videos ------------------------------------------------------------
  const videos = (days: string, today: E.ISODate) => {
    const v = E.videoStats([...days].map((c, i) => ({ date: E.addDays('2027-04-01', i), posted: c === '1' })), today)
    return `${v.verified}/${v.streak}`
  }
  eq('every video sent', videos('111', '2027-04-04'), '3/3')
  eq('a day without one starts over', videos('11011', '2027-04-06'), '4/2')
  eq('the last closed day without one: 0', videos('110', '2027-04-04'), '2/0')
  eq('today can still get its video', videos('110', '2027-04-03'), '2/2')

  // --- Auto-balancer: every day × every checkbox combo × 1× / 2× (a Solo rescue load) ---
  for (const iso of E.challengeDates()) {
    const modes: E.DayMode[] = E.isSpecialEventDay(iso) ? ['REGULAR', 'SPECIAL_EVENT'] : ['REGULAR']
    for (const mode of modes) {
      const m = E.missionFor(iso, mode)
      const defs = m.exercises
      for (const combo of subsets(defs)) {
        const keys = combo.map((d) => d.key)
        const finest = Math.min(...combo.map((d) => d.unitValue))
        for (const mult of [1, 2]) {
          const total = m.requiredUnits * mult
          const v = E.autoFill(m.family, keys, total)
          const units = E.missionUnits(m, v)
          checks++
          if (units < total || units - total >= finest) {
            failures.push(`autoFill ${iso} ${mode} [${keys}] ×${mult}: ${units} for ${total}`)
          }
          // Nudge the first checked row up one step: others rebalance, never short.
          const first = combo[0]
          const r = E.rebalance(m.family, v, keys, first.key, v[first.key] + first.step, total)
          checks++
          if (E.missionUnits(m, r) < total) failures.push(`rebalance ${iso} ${mode} [${keys}] ×${mult} fell short`)
          // Uncheck the last row: the rest absorb it.
          if (keys.length > 1) {
            const rest = keys.slice(0, -1)
            const d = E.redistribute(m.family, { ...v, [keys[keys.length - 1]]: 0 }, rest, total)
            checks++
            if (E.missionUnits(m, d) < total || d[keys[keys.length - 1]] !== 0) {
              failures.push(`redistribute ${iso} ${mode} [${keys}] ×${mult}`)
            }
          }
        }
      }
    }
  }

  // --- Formatting -----------------------------------------------------------------
  eq('plank 54:45', E.formatPlank(3285), '54:45')
  eq('7,300 jumps', E.formatCount(7300), '7,300')
  eq('Dec 30 headline', E.missionHeadline(E.missionFor('2027-12-30')), '36.5 KM!')
  eq('Jan 1 headline', E.missionHeadline(d1), '1 PUSH-UP!')
  eq('parse M:SS', E.parseExerciseInput('plankSeconds', '4:39'), 279)
  eq('parse km comma', E.parseExerciseInput('distanceTenths', '3,1'), 31)
  eq('parse jumps with separator', E.parseExerciseInput('jumps', '7,300'), 7300)

  return { checks, failures }
}

/** Dev helper: print the result to the browser console. */
export function logRuleSelfTest() {
  const { checks, failures } = runRuleSelfTest()
  if (failures.length === 0) console.info(`✅ Harder Everyday rule self-test: ${checks} checks passed`)
  else console.error(`❌ Harder Everyday rule self-test: ${failures.length}/${checks} failed`, failures)
}
