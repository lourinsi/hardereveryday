/**
 * Self-test for the 2027 rule engine. Pure (no React / DOM / Supabase), so it
 * runs both in Node (`npm run test:rules`) and in the browser console during
 * `npm run dev`. Every anchor below comes straight from the rules spec.
 */
import * as E from './harderEveryday.ts'

interface Anchor {
  date: E.ISODate
  doy: number
  /** What the day is on the every-other-day plan. Any day can be done as the other one. */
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
  { date: '2027-01-02', doy: 2, type: 'CARDIO_CORE', tenths: 2, plank: '0:18', jumps: 40 },
  { date: '2027-01-03', doy: 3, type: 'STRENGTH', pushups: 3 },
  { date: '2027-01-04', doy: 4, type: 'CARDIO_CORE', tenths: 4, plank: '0:36', jumps: 80 },
  { date: '2027-01-28', doy: 28, type: 'CARDIO_CORE', tenths: 28 },
  { date: '2027-01-29', doy: 29, type: 'STRENGTH', pushups: 29 },
  { date: '2027-01-30', doy: 30, type: 'CARDIO_CORE', tenths: 30, plank: '4:30', jumps: 600 },
  { date: '2027-01-31', doy: 31, type: 'STRENGTH', boss: true, pushups: 31 },
  { date: '2027-02-01', doy: 32, type: 'CARDIO_CORE', tenths: 11, plank: '1:39', jumps: 220 },
  { date: '2027-02-02', doy: 33, type: 'STRENGTH', pushups: 12 },
  { date: '2027-02-27', doy: 58, type: 'CARDIO_CORE', tenths: 37 },
  { date: '2027-02-28', doy: 59, type: 'STRENGTH', boss: true, pushups: 59 },
  { date: '2027-03-30', doy: 89, type: 'STRENGTH', pushups: 50 },
  { date: '2027-03-31', doy: 90, type: 'CARDIO_CORE', boss: true, tenths: 90, plank: '13:30', jumps: 1800 },
  { date: '2027-04-29', doy: 119, type: 'STRENGTH', pushups: 59 },
  { date: '2027-04-30', doy: 120, type: 'CARDIO_CORE', boss: true, tenths: 120 },
  { date: '2027-05-01', doy: 121, type: 'STRENGTH', pushups: 41 },
  { date: '2027-12-28', doy: 362, type: 'CARDIO_CORE', tenths: 138 },
  { date: '2027-12-29', doy: 363, type: 'STRENGTH', pushups: 139 },
  { date: '2027-12-30', doy: 364, type: 'CARDIO_CORE', tenths: 140, plank: '21:00', jumps: 2800 },
  { date: '2027-12-31', doy: 365, type: 'STRENGTH', boss: true, pushups: 365, pullups: 73, squats: 1095 },
]

const SPECIALS = [
  { date: '2027-04-10', doy: 100, weekday: 6, regular: 40, pushups: 100 },
  { date: '2027-07-19', doy: 200, weekday: 1, regular: 79, pushups: 200 },
  { date: '2027-10-27', doy: 300, weekday: 3, regular: 117, pushups: 300 },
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
    const m = E.missionFor(a.date, a.type)
    const tag = `${a.date} (D${a.doy})`
    eq(`${tag} day-of-year`, info.dayOfYear, a.doy)
    eq(`${tag} every other day`, E.planDayType('ALTERNATE', a.date), a.type)
    eq(`${tag} number`, info.target, a.pushups ?? a.tenths)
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

  // --- Plans, and one number for both ways to do a day ------------------------
  eq('by default Jan 1, 2, 3 = 1, 2, 3 push-ups',
    ['2027-01-01', '2027-01-02', '2027-01-03'].map((d) => E.missionHeadline(E.missionFor(d, E.planDayType('STRENGTH', d)))).join(' '),
    '1 PUSH-UP! 2 PUSH-UPS! 3 PUSH-UPS!')
  eq('every other day: strength, cardio, strength',
    ['2027-01-01', '2027-01-02', '2027-01-03'].map((d) => E.missionHeadline(E.missionFor(d, E.planDayType('ALTERNATE', d)))).join(' '),
    '1 PUSH-UP! 0.2 KM! 3 PUSH-UPS!')
  for (const iso of E.challengeDates()) {
    const strength = E.missionFor(iso, 'STRENGTH')
    const cardio = E.missionFor(iso, 'CARDIO_CORE')
    eq(`${iso} is strength by default`, E.planDayType('STRENGTH', iso), 'STRENGTH')
    eq(`${iso} is strength without a plan`, E.planDayType(undefined, iso), 'STRENGTH')
    eq(`${iso} parity`, E.planDayType('ALTERNATE', iso), E.dayOfYear(iso) % 2 === 1 ? 'STRENGTH' : 'CARDIO_CORE')
    // 10 push-ups = 1 km: n push-ups or n tenths of a km.
    eq(`${iso} is the same number both ways`, E.singleExerciseTarget(strength, 'pushups'), E.singleExerciseTarget(cardio, 'distanceTenths'))
    eq(`${iso} weighs the same both ways`, strength.requiredUnits, cardio.requiredUnits)
    eq(`${iso} load is one day`, E.loadUnits(E.loadFor(iso)), strength.requiredUnits)
    // Strength and cardio in one workout: half the push-ups, and the rest as a run.
    const half = Math.floor(strength.target / 2)
    for (const m of [strength, cardio]) {
      ok(`${iso} ${m.family}: a mix clears`, E.evaluateWorkout(m, w({ pushups: half, distanceTenths: m.target - half })).cleared)
      ok(`${iso} ${m.family}: a mix 0.1 km short doesn't`, !E.evaluateWorkout(m, w({ pushups: half, distanceTenths: m.target - half - 1 })).cleared)
    }
  }

  eq('one Boss Day a month', E.challengeDates().filter(E.isBossDay).map((d) => d.slice(5)).join(' '), '01-31 02-28 03-31 04-30 05-31 06-30 07-31 08-31 09-30 10-31 11-30 12-31')

  // --- Special Event days ---------------------------------------------------
  eq('exactly 3 Special Event days', E.challengeDates().filter(E.isSpecialEventDay).length, 3)
  for (const s of SPECIALS) {
    const info = E.getDayInfo(s.date)
    const regular = E.missionFor(s.date, 'CARDIO_CORE')
    const special = E.missionFor(s.date, 'CARDIO_CORE', 'SPECIAL_EVENT')
    const tag = `${s.date} (Day ${s.doy})`
    eq(`${tag} day-of-year`, info.dayOfYear, s.doy)
    eq(`${tag} weekday`, info.weekday, s.weekday)
    eq(`${tag} is cardio every other day`, E.planDayType('ALTERNATE', s.date), 'CARDIO_CORE')
    eq(`${tag} not a boss day`, info.isBoss, false)
    eq(`${tag} skip cost`, info.skipCost, 1)
    eq(`${tag} regular tenths`, regular.target, s.regular)
    eq(`${tag} regular push-ups`, E.missionFor(s.date, 'STRENGTH').target, s.regular)
    eq(`${tag} regular bonus`, regular.clearBonus, 0)
    eq(`${tag} special family`, special.family, 'STRENGTH')
    eq(`${tag} special push-ups`, special.target, s.pushups)
    eq(`${tag} special bonus`, special.clearBonus, 3)
    // The Special Event can't be split: push-ups only. The Regular workout still mixes freely.
    eq(`${tag} special is push-ups only`, special.exercises.map((d) => d.key).join(), 'pushups')
    eq(`${tag} special equivalents`, E.missionEquivalents(special).join(' / '), `${s.pushups} push-ups`)
    ok(`${tag} ${s.pushups} push-ups clear the special`, E.evaluateWorkout(special, w({ pushups: s.pushups })).cleared)
    ok(`${tag} pull-ups don't count`, !E.evaluateWorkout(special, w({ pullups: s.pushups })).cleared)
    ok(`${tag} squats don't top up`, !E.evaluateWorkout(special, w({ pushups: s.pushups - 1, squats: 99 })).cleared)
    ok(`${tag} neither does a run`, !E.evaluateWorkout(special, w({ pushups: s.pushups - 1, distanceTenths: 99 })).cleared)
    eq(`${tag} sanitize drops the split`, JSON.stringify(E.sanitizeWorkout(special, w({ pushups: 60, pullups: 10, squats: 5, jumps: 20 }))), JSON.stringify(w({ pushups: 60 })))
    eq(`${tag} regular still mixes all six`, regular.exercises.length, 6)
    ok(`${tag} regular cardio split clears`, E.evaluateWorkout(regular, E.autoFill(regular.exercises, ['distanceTenths', 'plankSeconds', 'jumps'], regular.requiredUnits)).cleared)
  }
  let threw = false
  try {
    E.missionFor('2027-04-11', 'STRENGTH', 'SPECIAL_EVENT')
  } catch {
    threw = true
  }
  ok('Special Event is refused outside Days 100/200/300', threw)

  // --- Year totals ------------------------------------------------------------
  const daily = E.yearTotals('STRENGTH')
  eq('push-ups every day', daily.regular.pushups, 27_246)
  eq('push-ups every day: strength days', daily.regular.strengthDays, 365)
  eq('push-ups every day: no cardio', daily.regular.cardioDays + daily.regular.cardioTenths, 0)
  eq('push-ups every day, all specials', daily.withSpecials.pushups, 27_610)
  const { regular, withSpecials } = E.yearTotals('ALTERNATE')
  eq('regular push-ups', regular.pushups, 13_725)
  eq('regular strength days', regular.strengthDays, 183)
  eq('regular cardio km (tenths)', regular.cardioTenths, 13_521)
  eq('regular cardio days', regular.cardioDays, 182)
  eq('all-specials push-ups', withSpecials.pushups, 14_325)
  eq('all-specials strength days', withSpecials.strengthDays, 186)
  eq('all-specials cardio km (tenths)', withSpecials.cardioTenths, 13_285)
  eq('all-specials cardio days', withSpecials.cardioDays, 179)

  // --- Integer scoring --------------------------------------------------------
  eq('one of each exercise', E.workoutUnits(w({ pullups: 1, pushups: 1, squats: 1, distanceTenths: 1, plankSeconds: 1, jumps: 1 })), 900 + 180 + 60 + 180 + 20 + 9)
  eq('1 pull-up = 5 push-ups = 15 squats',
    [E.workoutUnits(w({ pullups: 1 })), E.workoutUnits(w({ pushups: 5 })), E.workoutUnits(w({ squats: 15 }))].join(),
    '900,900,900')
  eq('10 push-ups = 1 km', E.workoutUnits(w({ pushups: 10 })), E.workoutUnits(w({ distanceTenths: 10 })))
  eq('points display rounds to 2 decimals', [60, 120, 180, 2760, 2820, 0].map(E.formatPoints).join(), '0.33,0.67,1,15.33,15.67,0')
  eq('units text', [E.formatUnits('STRENGTH', 240), E.formatUnits('CARDIO_CORE', 1800), E.formatUnits('CARDIO_CORE', 450)].join(), '1.33 pts,1.0 km,0.25 km')
  eq('1 push-up = 3 squats = 0.1 km = 9 s plank = 20 jumps',
    [w({ pushups: 1 }), w({ squats: 3 }), w({ distanceTenths: 1 }), w({ plankSeconds: 9 }), w({ jumps: 20 })].map((v) => E.workoutUnits(v)).join(),
    '180,180,180,180,180')
  const d1 = E.missionFor('2027-01-01', 'STRENGTH')
  ok('D1: 1 push-up clears', E.evaluateWorkout(d1, w({ pushups: 1 })).cleared)
  ok('D1: 2 squats do not clear', !E.evaluateWorkout(d1, w({ squats: 2 })).cleared)
  ok('D1: 3 squats clear', E.evaluateWorkout(d1, w({ squats: 3 })).cleared)
  eq('D1 equivalents', E.missionEquivalents(d1).join(), '1 push-up,1 pull-up,3 squats,0.1 km run/walk,0:09 plank,20 jumps')
  eq('D31 squats = 3 × push-ups', E.singleExerciseTarget(E.missionFor('2027-01-31', 'STRENGTH'), 'squats'), 93)
  const d2 = E.missionFor('2027-01-02', 'CARDIO_CORE')
  ok('D2: 18 s plank clears', E.evaluateWorkout(d2, w({ plankSeconds: 18 })).cleared)
  ok('D2: 17 s plank does not clear', !E.evaluateWorkout(d2, w({ plankSeconds: 17 })).cleared)
  ok('D2: 40 jumps clear', E.evaluateWorkout(d2, w({ jumps: 40 })).cleared)
  ok('D2: 39 jumps do not clear', !E.evaluateWorkout(d2, w({ jumps: 39 })).cleared)
  ok('D2 as cardio: 2 push-ups clear', E.evaluateWorkout(d2, w({ pushups: 2 })).cleared)
  ok('D2 as cardio: 1 push-up + 0.1 km clear', E.evaluateWorkout(d2, w({ pushups: 1, distanceTenths: 1 })).cleared)
  ok('D2 as cardio: 1 push-up + 19 jumps do not', !E.evaluateWorkout(d2, w({ pushups: 1, jumps: 19 })).cleared)
  const d10 = E.missionFor('2027-01-10', 'STRENGTH')
  const split = E.autoFill(d10.exercises, ['pushups', 'distanceTenths'], d10.requiredUnits)
  eq('D10 split over push-ups and a run', E.summarizeWorkout('STRENGTH', split), '5 push-ups + 0.5 km')
  eq('the same on a day shown as cardio', E.summarizeWorkout('CARDIO_CORE', split), '0.5 km + 5 push-ups')
  eq('8 of them push-ups: the run makes up the rest', E.summarizeWorkout('STRENGTH', E.rebalance(d10.exercises, split, ['pushups', 'distanceTenths'], 'pushups', 8, d10.requiredUnits)), '8 push-ups + 0.2 km')
  eq('without the run it is all push-ups', E.summarizeWorkout('STRENGTH', E.redistribute(d10.exercises, split, ['pushups'], d10.requiredUnits)), '10 push-ups')
  eq('D31 alternatives', E.alternativesText(E.missionFor('2027-01-31', 'STRENGTH')), '7 pull-ups · 93 squats · 3.1 km run/walk · 4:39 plank · 620 jumps, or any mix')
  eq('D30 alternatives as cardio', E.alternativesText(E.missionFor('2027-01-30', 'CARDIO_CORE')), '4:30 plank · 600 jumps · 30 push-ups · 6 pull-ups · 90 squats, or any mix')
  const may1 = E.missionFor('2027-05-01', 'STRENGTH')
  ok('May 1: 41 push-ups clear', E.evaluateWorkout(may1, w({ pushups: 41 })).cleared)
  // No 2× farming: finishing always needs exactly 1× (plus any friend you carry), and only
  // Special Events (+3) and rescues (+1, a Boss Day +2) earn skips.
  eq('finishing needs exactly 1×', E.finishNeed(may1, 0), may1.requiredUnits)
  eq('a carried friend adds their load', E.finishNeed(may1, E.loadFor('2027-05-01')), may1.requiredUnits * 2)
  // A load weighs the same on a run: 41 push-ups of a friend are 4.1 km for whoever does cardio that day.
  const may1Run = E.missionFor('2027-05-01', 'CARDIO_CORE')
  eq('a push-up day carried on a run', E.finishNeed(may1Run, E.loadFor('2027-05-01')), E.workoutUnits(w({ distanceTenths: 82 })))
  eq('or half on a run, half as push-ups', E.finishNeed(may1Run, E.loadFor('2027-05-01')), E.workoutUnits(w({ distanceTenths: 41, pushups: 41 })))
  eq('a load in words', [E.formatLoad('STRENGTH', E.loadFor('2027-05-01')), E.formatLoad('CARDIO_CORE', E.loadFor('2027-05-01'))].join(), '41 pts,4.1 km')
  eq('room for a friend: none after 1×', E.carryCapacity(may1Run, may1Run.requiredUnits, 0), 0)
  eq('room for a friend: 1× more', E.carryCapacity(may1Run, may1Run.requiredUnits * 2, 0), E.loadUnits(E.loadFor('2027-05-01')))
  eq('room for a friend: used by another one', E.carryCapacity(may1Run, may1Run.requiredUnits * 2, E.loadFor('2027-05-01')), 0)
  const clearBonuses = E.challengeDates().flatMap((d) => [E.missionFor(d, 'STRENGTH'), E.missionFor(d, 'CARDIO_CORE')]).filter((m) => m.clearBonus !== 0)
  eq('no Regular day pays a clear bonus', clearBonuses.length, 0)
  eq('km rounding matches SQL round(km*10)', E.kmToTenths(3.1), 31)

  // --- Skip economy ------------------------------------------------------------
  eq('Boss Days cost 3 skips', E.BOSS_SKIP_COST, 3)
  eq('every Boss Day costs 3', E.challengeDates().filter((d) => E.isBossDay(d) && E.skipCostOf(d) !== 3).length, 0)
  eq('every other day costs 1', E.challengeDates().filter((d) => !E.isBossDay(d) && E.skipCostOf(d) !== 1).length, 0)
  const pays2 = E.challengeDates().filter((d) => E.rescueBonusOf(d) === 2)
  eq('doing a friend\'s Boss Day pays 2', pays2.length, 12)
  ok('and only a Boss Day does', pays2.every(E.isBossDay))
  eq('every other day pays 1', E.challengeDates().filter((d) => E.rescueBonusOf(d) === 1).length, 353)
  eq('the reward in words', ['2027-01-30', '2027-01-31'].map(E.rescueRewardText).join(' · '), '+1 reserved skip · +2 reserved skips')
  ok('a note is enough to log a day late', E.explainsLate('did it', null))
  ok('and so is a comment on that day', E.explainsLate('', 'phone was dead'))
  ok('nothing at all is not', !E.explainsLate('', null) && !E.explainsLate('  ', '') && !E.explainsLate('ok', ' x '))
  const spend = E.planSkipSpend(E.BOSS_SKIP_COST, { expiringLeft: 1, banked: 3 })
  eq('boss skip burns expiring first', `${spend.fromExpiring}+${spend.fromBanked}`, '1+2')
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
  eq('a scheduled Boss Day mixes both', forecast(['2027-01-31'], 2, 1), '1+2')
  eq('an unaffordable scheduled day spends nothing', forecast(['2027-01-29', '2027-01-30', '2027-01-31'], 0, 3), '1+0 1+0 short 2')
  eq('reserved skips still to come pay for later months', forecast(['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05'], 0), '1+0 1+0 1+0 1+0 0+1')
  ok('boss day with 2 skips total is not affordable', !E.canAffordSkip('2027-01-31', { expiringLeft: 1, banked: 1 }))
  ok('the day before costs 1', E.canAffordSkip('2027-01-30', { expiringLeft: 1, banked: 0 }))
  ok('boss day with 1 expiring + 2 reserved is affordable', E.canAffordSkip('2027-01-31', { expiringLeft: 1, banked: 2 }))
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
    E.isOwnWorkout(d === '2027-04-20' ? odd : { status: d === '2027-04-10' ? 'SPECIAL_CLEARED' : 'CLEARED', resolved_via: d < '2027-04-05' ? null : 'normal' })
  ok('a month of workouts is perfect', E.isPerfectMonth('2027-04-30', month({ status: 'CLEARED', resolved_via: 'normal' })))
  for (const status of ['SKIPPED', 'SAVED', 'MISSED', 'PENDING', undefined] as const) {
    ok(`one ${status ?? 'missing'} day breaks a perfect month`, !E.isPerfectMonth('2027-04-30', month(status && { status, resolved_via: null })))
  }
  ok('a day logged late keeps a month perfect', E.isPerfectMonth('2027-04-30', month({ status: 'CLEARED', resolved_via: 'grace_self' })))
  ok('but it was not done on time', !E.isDoneOnTime({ status: 'CLEARED', resolved_via: 'grace_self' }))
  ok('a day a friend saved breaks a perfect month', !E.isPerfectMonth('2027-04-30', month({ status: 'SAVED', resolved_via: 'rescue' })))
  for (const resolved_via of ['missed_skip', 'elsewhere'] as const) {
    ok(`one day cleared by ${resolved_via} breaks a perfect month`, !E.isPerfectMonth('2027-04-30', month({ status: 'CLEARED', resolved_via })))
  }
  eq('February has 28 dates', E.monthDates('2027-02-10').length, 28)

  // PICTURE/VIDEO OFF
  // // --- A picture/video every day of a month (+1 reserved) ---------------------------
  // for (const [status, resolved_via] of [
  //   ['CLEARED', 'normal'], ['CLEARED', 'grace_self'], ['SPECIAL_CLEARED', 'normal'], ['SKIPPED', 'skip'], ['SKIPPED', 'auto_skip'], ['SKIPPED', 'missed_skip'], ['SAVED', 'rescue'], ['CLEARED', null],
  // ] as const) {
  //   ok(`a ${status} day (${resolved_via}) counts with its picture/video`, E.hasVideo({ status, resolved_via, video_posted: true }))
  //   ok(`a ${status} day (${resolved_via}) doesn't without`, !E.hasVideo({ status, resolved_via, video_posted: false }))
  // }
  // for (const [status, resolved_via] of [['PENDING', null], ['MISSED', null], ['CLEARED', 'elsewhere']] as const) {
  //   ok(`a ${status} day (${resolved_via}) never counts`, !E.hasVideo({ status, resolved_via, video_posted: true }))
  // }
  // ok('nor does a day with nothing on it', !E.hasVideo(undefined))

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
  for (const [date, time, first] of [
    ['2026-12-01', '12:00:00', '2027-01-01'],
    ['2026-12-31', '23:59:59', '2027-01-01'],
    ['2027-01-01', '00:00:00', '2027-01-01'],
    ['2027-03-10', '04:00:00', '2027-03-10'],
    ['2027-03-10', '20:59:59', '2027-03-10'],
    ['2027-03-10', '21:00:00', '2027-03-11'], // too late in the evening to start
    ['2027-03-10', '23:59:59', '2027-03-11'],
    ['2027-01-01', '21:00:00', '2027-01-02'],
    ['2027-03-31', '21:00:00', '2027-04-01'],
    ['2027-03-11', '00:00:00', '2027-03-11'], // Mar 10 is still open, but it isn't theirs
    ['2027-03-11', '03:59:59', '2027-03-11'],
  ] as const) {
    eq(`whoever joins on ${date} ${time} starts`, E.firstDay(at(date, time)), first)
  }
  // --- Days from before they joined can be logged at any time, and no others --------
  for (const [first, iso, today, can] of [
    ['2027-03-10', '2027-01-01', '2027-03-10', true],
    ['2027-03-10', '2027-03-09', '2027-03-10', true],
    ['2027-03-10', '2027-02-28', '2027-11-30', true], // months later too
    ['2027-03-10', '2027-03-10', '2027-03-12', false], // their first day: late logging has its own rules
    ['2027-03-10', '2027-03-11', '2027-03-12', false],
    ['2027-03-11', '2027-03-10', '2027-03-10', false], // joined at 9 PM: still open, so a normal day to log
    ['2027-03-11', '2027-03-10', '2027-03-11', true],
    ['2027-03-10', '2026-12-31', '2027-03-10', false],
    ['2027-01-01', '2027-01-01', '2027-01-05', false],
  ] as const) {
    eq(`in from ${first}: ${iso} can be caught up on, on ${today}`, E.canCatchUp(first, iso, today), can)
  }
  for (const [first, iso, full] of [
    ['2027-01-01', '2027-01-31', true],
    ['2027-03-01', '2027-03-20', true],
    ['2027-03-02', '2027-03-20', false],
    ['2027-03-31', '2027-03-31', false],
    ['2027-03-31', '2027-04-01', true],
  ] as const) {
    eq(`in from ${first}: a full month on ${iso}`, E.isFullMonth(first, iso), full)
  }
  // --- A day is open from midnight until 4:00 AM the next morning --------------------
  for (const [date, time, iso, open] of [
    ['2026-12-31', '23:59:59', '2027-01-01', false],
    ['2027-01-01', '00:00:00', '2027-01-01', true],
    ['2027-04-11', '23:59:59', '2027-04-12', false],
    ['2027-04-12', '00:00:00', '2027-04-12', true],
    ['2027-04-12', '00:00:00', '2027-04-11', true],
    ['2027-04-12', '03:59:59', '2027-04-11', true],
    ['2027-04-12', '04:00:00', '2027-04-11', false],
    ['2027-04-12', '04:00:00', '2027-04-12', true],
    ['2028-01-01', '02:00:00', '2027-12-31', true],
    ['2028-01-01', '02:00:00', '2028-01-01', false],
  ] as const) {
    eq(`${iso} is open on ${date} ${time}`, E.isOpenDay(iso, at(date, time)), open)
  }
  // --- A late joiner's expiring skips ------------------------------------------------
  for (const [first, iso, skips] of [
    ['2027-01-01', '2027-01-15', 4],
    ['2027-03-07', '2027-03-07', 4],
    ['2027-03-08', '2027-03-08', 3],
    ['2027-03-14', '2027-03-31', 3],
    ['2027-03-15', '2027-03-15', 2],
    ['2027-03-22', '2027-03-22', 1],
    ['2027-03-28', '2027-03-28', 1],
    ['2027-03-29', '2027-03-29', 0],
    ['2027-03-29', '2027-04-01', 4],
    ['2027-04-01', '2027-03-31', 0], // joined on the evening of Mar 31
  ] as const) {
    eq(`in from ${first}: expiring skips for ${iso}`, E.expiringSkipsFor(first, iso), skips)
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
  eq('from one 4:00 AM to the next is 24 hours', E.formatClock(E.msUntilRollover(at('2027-01-02', '04:00:00'))), '24:00:00')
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
  eq('a Boss Day takes 1 expiring + 2 reserved', pay(['2027-04-30'], '2027-05-04', 1, 2), '04-30:E 04-30:B 04-30:B')
  eq('a partial skip is combined with a pulled one', pay(['2027-04-30'], '2027-05-04', 0, 3, ['2027-05-20']), '04-30:B 04-30:B 04-30:B<05-20')
  eq('a pulled Boss Day pays twice', pay(['2027-04-11', '2027-04-12'], '2027-04-15', 3, 0, ['2027-04-30']), '04-11:E<04-30 04-12:E<04-30')
  eq('enough for one of two: none is touched', pay(['2027-04-11', '2027-04-12'], '2027-04-15', 1, 0, ['2027-04-20']), 'out')
  eq('a rest day on the cutoff day goes after later ones', pay(['2027-04-11'], '2027-04-15', 2, 0, ['2027-04-15', '2027-04-20']), '04-11:E<04-20')
  eq('but it goes', pay(['2027-04-11'], '2027-04-15', 1, 0, ['2027-04-15']), '04-11:E<04-15')
  eq('one on the day that is closing goes last of all', pay(['2027-04-11'], '2027-04-15', 2, 0, ['2027-04-14', '2027-04-15']), '04-11:E<04-15')
  eq('but it goes too', pay(['2027-04-11'], '2027-04-15', 1, 0, ['2027-04-14']), '04-11:E<04-14')
  eq('one that is over by then can not', pay(['2027-04-11'], '2027-04-15', 1, 0, ['2027-04-13']), 'out')
  eq('skips a later month will add can not pay now', pay(['2027-04-11'], '2027-04-15', 0, 0, ['2027-05-20']), 'out')

  eq('a day a skip covers can be logged late for 3 full days', E.lateUntil('2027-01-05'), '2027-01-09')
  eq('exactly as long as grace', E.challengeDates().filter((d) => E.lateUntil(d) !== E.missedWindow(d, false).deadline).length, 0)

  /** Paying for a missed day by hand, with some rest days cancelled. April has `left` expiring skips, the other months none. */
  const byHand = (missed: E.ISODate, left: number, reserved: number, rests: E.ISODate[] = [], cancelled: E.ISODate[] = []) => {
    const months = Array.from({ length: 12 }, (_, m) => ({ expiringLeft: m === 3 ? left : 0, reservedToCome: m > 3 ? 1 : 0 }))
    const scheduled = E.forecastSkips(rests, reserved, months)
    const plan = E.payForMissed(E.fundsForMissed({ missed, reserved, expiringLeft: missed.startsWith('2027-04') ? left : 0, scheduled }), cancelled)
    return plan.affordable ? `${plan.fromExpiring}+${plan.fromBanked}` : `short ${plan.short}`
  }
  eq('by hand: expiring before reserved', byHand('2027-04-11', 1, 1), '1+0')
  eq('by hand: no skips at all', byHand('2027-04-11', 0, 0), 'short 1')
  eq('by hand: what a rest day has set aside is not free', byHand('2027-04-11', 1, 0, ['2027-04-20']), 'short 1')
  eq('by hand: until that rest day is cancelled', byHand('2027-04-11', 1, 0, ['2027-04-20'], ['2027-04-20']), '1+0')
  eq('by hand: free ones go first, so nothing has to be cancelled', byHand('2027-04-11', 1, 1, ['2027-04-20']), '0+1')
  eq("by hand: April's expiring skips never pay for March", byHand('2027-03-29', 1, 0, ['2027-04-20'], ['2027-04-20']), 'short 1')
  eq('by hand: a Boss Day needs both kinds here', byHand('2027-04-30', 1, 2, ['2027-05-20']), 'short 1')
  eq('by hand: and gets them', byHand('2027-04-30', 1, 2, ['2027-05-20'], ['2027-05-20']), '1+2')
  eq('by hand: a rest day that waits for next month has nothing to give yet', byHand('2027-04-11', 0, 0, ['2027-05-20'], ['2027-05-20']), 'short 1')

  // --- Verified videos ------------------------------------------------------------
  const videos = (days: string, today: E.ISODate) => {
    const v = E.videoStats([...days].map((c, i) => ({ date: E.addDays('2027-04-01', i), posted: c === '1' })), today)
    return `${v.verified}/${v.streak}`
  }
  eq('every video sent', videos('111', '2027-04-04'), '3/3')
  eq('a day without one starts over', videos('11011', '2027-04-06'), '4/2')
  eq('the last closed day without one: 0', videos('110', '2027-04-04'), '2/0')
  eq('today can still get its video', videos('110', '2027-04-03'), '2/2')

  // --- Undo: nothing while the day is open, the skips of a rest day after it -------
  const undo = (date: E.ISODate, today: E.ISODate, { left = 4, reserved = 1, earned = 0, firstDay = E.CHALLENGE_START, saved = false } = {}) => {
    const funds = E.fundsForMissed({ missed: date, reserved, expiringLeft: left, scheduled: [] })
    const x = E.undoCost({ date, today, firstDay, funds, reserved, earned, saved })
    return `${x.cost}: ${x.expiring}+${x.reserved}${x.short ? `, ${x.short} short` : ''}${x.takenBack ? `, -${x.takenBack}` : ''}${x.spent ? ', spent' : ''}${x.late ? ', late' : ''}`
  }
  eq('undo on the day itself', undo('2027-01-01', '2027-01-01'), '0: 0+0')
  eq('undo on the day, without any skips', undo('2027-01-01', '2027-01-01', { left: 0, reserved: 0 }), '0: 0+0')
  eq('undo Jan 1 on Jan 2: a skip, and it can be logged again', undo('2027-01-01', '2027-01-02'), '1: 1+0, late')
  eq('undo Jan 1 on Jan 4, the last day for that', undo('2027-01-01', '2027-01-04'), '1: 1+0, late')
  eq('undo Jan 1 on Jan 5: a skip for good', undo('2027-01-01', '2027-01-05'), '1: 1+0')
  eq('undo with only a reserved skip', undo('2027-01-01', '2027-01-05', { left: 0 }), '1: 0+1')
  eq('undo without a skip', undo('2027-01-01', '2027-01-05', { left: 0, reserved: 0 }), '1: 0+1, 1 short')
  eq('undo a Boss Day', undo('2027-01-31', '2027-02-10', { left: 2, reserved: 3 }), '3: 2+1')
  eq('undo a Boss Day, one short', undo('2027-01-31', '2027-02-10', { left: 1, reserved: 1 }), '3: 1+2, 1 short')
  eq('undo from before they joined', undo('2027-03-01', '2027-03-10', { firstDay: '2027-03-05' }), '0: 0+0')
  eq('undo a Special Event on the day', undo('2027-04-10', '2027-04-10', { reserved: 3, earned: 3 }), '0: 0+0, -3')
  eq('undo a Special Event, its skips spent', undo('2027-04-10', '2027-04-10', { reserved: 2, earned: 3 }), '0: 0+0, -3, spent')
  eq('undo it later: a skip, and the 3 go back', undo('2027-04-10', '2027-04-20', { reserved: 3, earned: 3 }), '1: 1+0, -3')
  eq('undo it later, when the skip has to come from the 3', undo('2027-04-10', '2027-04-20', { left: 0, reserved: 3, earned: 3 }), '1: 0+1, -3, spent')

  eq('undo a day friends had saved everywhere: it goes back to that', undo('2027-01-01', '2027-01-05', { left: 0, reserved: 0, saved: true }), '0: 0+0')

  // --- Out per group: skips keep someone in as many groups as they can ----------------
  const cutoff = (skips: number, ...groups: [string, ...E.ISODate[]][]) => {
    const plan = (owed: readonly E.ISODate[]) =>
      E.planOwed({ owed, at: '2027-02-12', reserved: skips, expiringLeft: () => 0, scheduled: [] })
    const { out, credits } = E.settleCutoff(groups.map(([id, ...owed]) => ({ id, owed })), plan)
    return `out of ${out.join('') || '-'}, ${credits.length} used`
  }
  eq('cutoff: a skip pays for the day in both groups', cutoff(1, ['A', '2027-02-08'], ['B', '2027-02-08']), 'out of -, 1 used')
  eq('cutoff: saved in A, so only out of B', cutoff(0, ['A'], ['B', '2027-02-08']), 'out of B, 0 used')
  eq('cutoff: saved in neither, without skips', cutoff(0, ['A', '2027-02-08'], ['B', '2027-02-08']), 'out of BA, 0 used')
  eq('cutoff: saved in both', cutoff(0, ['A'], ['B']), 'out of -, 0 used')
  eq('cutoff: the group that takes the most skips goes first', cutoff(1, ['A', '2027-02-08', '2027-02-09'], ['B', '2027-02-08']), 'out of A, 1 used')
  eq('cutoff: different days in each, one skip', cutoff(1, ['A', '2027-02-08'], ['B', '2027-02-09']), 'out of B, 1 used')
  eq('cutoff: different days in each, two skips', cutoff(2, ['A', '2027-02-08'], ['B', '2027-02-09']), 'out of -, 2 used')

  // --- The winners ------------------------------------------------------------------
  const year = (status: (d: E.ISODate) => E.LogStatus, mode: (d: E.ISODate) => E.DayMode = () => 'REGULAR') =>
    E.resultsOf(E.challengeDates().map((d) => ({ log_date: d, mode: mode(d), status: status(d) })))
  const all = year(() => 'CLEARED')
  eq('a year of workouts', [all.points, all.workouts, all.rests].join(), [E.yearTotals('STRENGTH').regular.pushups, 365, 0].join())
  eq('with all 3 Special Events', year((d) => (E.isSpecialEventDay(d) ? 'SPECIAL_CLEARED' : 'CLEARED'), (d) => (E.isSpecialEventDay(d) ? 'SPECIAL_EVENT' : 'REGULAR')).points, E.yearTotals('STRENGTH').withSpecials.pushups)
  const rested = year((d) => (d === '2027-01-05' ? 'SKIPPED' : d === '2027-01-06' ? 'SAVED' : d === '2027-01-07' ? 'MISSED' : 'CLEARED'))
  eq('rests, saved and missed days give nothing', `${all.points - rested.points}: ${rested.workouts}+${rested.rests}+${rested.saved}+${rested.missed}`, '18: 362+1+1+1')
  eq('a day still open gives nothing', E.resultsOf([{ log_date: '2027-12-31', mode: 'REGULAR', status: 'PENDING' }]).points, 0)
  eq('places, ties included', E.ranked([5, 9, 9, 1].map((points) => ({ points }))).map((x) => `${x.place}:${x.points}`).join(), '1:9,1:9,3:5,4:1')
  eq('the results are final on', E.RESULTS_FINAL, '2028-01-04')

  // --- Auto-balancer: every day × every checkbox combo × 1× / 2× (a Solo rescue load) ---
  for (const iso of E.challengeDates()) {
    const missions = [E.missionFor(iso, 'STRENGTH'), E.missionFor(iso, 'CARDIO_CORE')]
    if (E.isSpecialEventDay(iso)) missions.push(E.missionFor(iso, 'STRENGTH', 'SPECIAL_EVENT'))
    for (const m of missions) {
      const mode = `${m.mode} ${m.family}`
      const defs = m.exercises
      for (const combo of subsets(defs)) {
        const keys = combo.map((d) => d.key)
        const finest = Math.min(...combo.map((d) => d.unitValue))
        for (const mult of [1, 2]) {
          const total = m.requiredUnits * mult
          const v = E.autoFill(defs, keys, total)
          const units = E.missionUnits(m, v)
          checks++
          if (units < total || units - total >= finest) {
            failures.push(`autoFill ${iso} ${mode} [${keys}] ×${mult}: ${units} for ${total}`)
          }
          // Nudge the first checked row up one step: others rebalance, never short.
          const first = combo[0]
          const r = E.rebalance(defs, v, keys, first.key, v[first.key] + first.step, total)
          checks++
          if (E.missionUnits(m, r) < total) failures.push(`rebalance ${iso} ${mode} [${keys}] ×${mult} fell short`)
          // Uncheck the last row: the rest absorb it.
          if (keys.length > 1) {
            const rest = keys.slice(0, -1)
            const d = E.redistribute(defs, { ...v, [keys[keys.length - 1]]: 0 }, rest, total)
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
  eq('Dec 31 headline', E.missionHeadline(E.missionFor('2027-12-31', 'CARDIO_CORE')), '36.5 KM!')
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
