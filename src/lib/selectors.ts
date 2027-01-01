import * as E from './harderEveryday.ts'
import type { Account, DailyLog, Group, GroupMember, GroupPlayer, MonthlyWallet, PlayerResult, Profile, RescueRequest, Snapshot, World } from './types.ts'

/** A game's days by person and date. Every change comes as a new list, so a list only has to be sorted out once. */
const logIndexes = new WeakMap<Snapshot['logs'], Map<string, DailyLog>>()

export function findLogIn({ logs }: Snapshot, userId: string, date: E.ISODate): DailyLog | undefined {
  let index = logIndexes.get(logs)
  if (!index) {
    index = new Map(logs.map((l) => [`${l.user_id}|${l.log_date}`, l]))
    logIndexes.set(logs, index)
  }
  return index.get(`${userId}|${date}`)
}

/** Anyone I share a group with, also when they aren't in the one on screen. */
export const personIn = (s: Snapshot, userId: string | null | undefined): Profile | undefined => s.mates.find((p) => p.id === userId)

/** What someone's day is: strength or cardio. Their own pick, or what their plan says. */
export const dayTypeIn = (s: Snapshot, userId: string, date: E.ISODate): E.DayType =>
  findLogIn(s, userId, date)?.day_type ?? E.planDayType(personIn(s, userId)?.day_plan, date)

/** The mission of someone's day: the Regular one, or the Special Event if that's what they are on. */
export function missionIn(s: Snapshot, userId: string, date: E.ISODate): E.Mission {
  const log = findLogIn(s, userId, date)
  return log ? missionOfLog(log) : E.missionFor(date, dayTypeIn(s, userId, date))
}

/** A day nobody has touched yet, as the database would create it. */
export function newLog(groupId: string, userId: string, date: E.ISODate, type: E.DayType): DailyLog {
  const { target } = E.missionFor(date, type)
  return {
    group_id: groupId,
    user_id: userId,
    log_date: date,
    day_type: type,
    mode: 'REGULAR',
    target_pushups: type === 'STRENGTH' ? target : 0,
    target_tenths: type === 'CARDIO_CORE' ? target : 0,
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
    comment: null,
    resolved_via: null,
    grace_note: null,
    save_asked_at: null,
    pulled_for: null,
    expiring_skips_used: 0,
    banked_skips_used: 0,
    rescue_carry_units: 0,
    finished_at: null,
    updated_at: new Date().toISOString(),
  }
}

/** Someone who has just joined their first group, as the database would create them: every day before their first one is closed. */
export const newPlayer = (groupId: string, userId: string, joinedAt: string): GroupPlayer => ({
  group_id: groupId,
  user_id: userId,
  status: 'ACTIVE',
  grace_start_date: null,
  grace_deadline_date: null,
  grace_month: null,
  eliminated_date: null,
  eliminated_at: null,
  eliminated_reason: null,
  revived_count: 0,
  last_revived_at: null,
  banked_skips: 0,
  settled_through: E.addDays(E.firstDay(Date.parse(joinedAt)), -1),
  joined_at: joinedAt,
})

/** The first day that counts for someone: the date they joined their first group, or Day 1. */
export const firstDayOf = (p: Pick<GroupPlayer, 'joined_at'>): E.ISODate => E.firstDay(Date.parse(p.joined_at))

/** A day from before they joined: nothing was due then, so nothing is missing. */
export const isBeforeStart = (p: Pick<GroupPlayer, 'joined_at'>, date: E.ISODate) => date < firstDayOf(p)

/** The groups that show the same game as this one: all of mine, or "Just me" by itself. */
export const sameGameAs = (w: World, groupId: string): string[] => {
  const mine = myGroups(w).map((g) => g.id)
  return mine.includes(groupId) ? mine : [groupId]
}

/** My log as one of my groups, or "Just me", has it. */
export const myLogIn = (w: World, groupId: string, date: E.ISODate) =>
  w.logs.find((l) => l.user_id === w.meId && l.group_id === groupId && l.log_date === date)

type WorkoutColumns = 'pushups' | 'pullups' | 'squats' | 'distance_km' | 'plank_seconds' | 'jumps'

/** What I can change about a day of mine before the server has it: a scheduled skip, strength / cardio, or its workout. */
export type DayPatch =
  | Pick<DailyLog, 'skip_planned'>
  | Pick<DailyLog, 'day_type' | 'mode'>
  | (Pick<DailyLog, 'mode' | WorkoutColumns> & Partial<Pick<DailyLog, 'day_type'>>)

/** A workout as a day stores it. The Special Event leaves the day's own kind as it is. */
export const workoutPatch = (m: E.Mission, v: E.WorkoutValues): DayPatch => ({
  ...(m.mode === 'REGULAR' && { day_type: m.family }),
  mode: m.mode,
  pushups: v.pushups,
  pullups: v.pullups,
  squats: v.squats,
  distance_km: E.tenthsToKm(v.distanceTenths),
  plank_seconds: v.plankSeconds,
  jumps: v.jumps,
})

/** My just-tapped changes on top of what is loaded, so the screen doesn't wait for the server. They show in all my groups, like the real thing. */
export function withDayEdits(w: World, edits: readonly { groupId: string; date: E.ISODate; patch: DayPatch }[]): World {
  if (edits.length === 0) return w
  const plan = w.accounts.find((a) => a.id === w.meId)?.day_plan
  const logs = [...w.logs]
  for (const { groupId, date, patch } of edits) {
    for (const g of sameGameAs(w, groupId)) {
      const i = logs.findIndex((l) => l.user_id === w.meId && l.group_id === g && l.log_date === date)
      if (i < 0) logs.push({ ...newLog(g, w.meId, date, E.planDayType(plan, date)), ...patch })
      else if (logs[i].status === 'PENDING') logs[i] = { ...logs[i], ...patch }
    }
  }
  return { ...w, logs }
}

/** Where I stand on a day: what the group menu goes by. */
// PICTURE/VIDEO OFF: also 'VIDEO', for a settled day without its picture/video.
export type MyDay = 'OUT' | 'TODO' | 'SKIP_PLANNED' | 'DONE' | 'MISSED'

export function myDay(s: Snapshot, date: E.ISODate): MyDay {
  if (!stillIn(s, s.meId)) return 'OUT'
  const log = findLogIn(s, s.meId, date)
  if (log?.status === 'MISSED') return 'MISSED'
  // PICTURE/VIDEO OFF: if (E.isSettledStatus(log?.status)) return log?.video_posted ? 'DONE' : 'VIDEO'
  if (E.isSettledStatus(log?.status)) return 'DONE'
  return log?.skip_planned ? 'SKIP_PLANNED' : 'TODO'
}

export const isInvolved = (r: RescueRequest, userId: string) =>
  r.target_user_id === userId || r.savior_1_id === userId

export const membersOf = (w: { groupMembers: GroupMember[] }, groupId: string) => w.groupMembers.filter((m) => m.group_id === groupId)

export const isOwner = (w: { groupMembers: GroupMember[] }, groupId: string, userId: string) =>
  membersOf(w, groupId).some((m) => m.user_id === userId && m.role === 'owner')

/** My friend groups, in the order I joined them ("Just me" isn't one). */
export function myGroups(w: World): Group[] {
  const joined = new Map(w.groupMembers.filter((m) => m.user_id === w.meId).map((m) => [m.group_id, m.joined_at]))
  return w.groups.filter((g) => !g.personal_of).sort((a, b) => (joined.get(a.id) ?? '').localeCompare(joined.get(b.id) ?? ''))
}

/** My private "Just me" space, played while I'm in no friend group. */
export const personalSpace = (w: World) => w.groups.find((g) => g.personal_of === w.meId)

/** The groups of mine that someone is in as well (for me: all of them), in the order I joined them. */
export const groupsWith = (w: World, userId: string): Group[] => myGroups(w).filter((g) => membersOf(w, g.id).some((m) => m.user_id === userId))

type Games = Omit<Snapshot, 'groupId' | 'profiles'>
const games = new WeakMap<World, Games>()

/** The game of everyone I share a group with, me included, once each. It is the same in every group, so one that they are in with me will do. */
function gamesOf(w: World): Games {
  const known = games.get(w)
  if (known) return known
  const where = new Map(w.accounts.map((a) => [a.id, groupsWith(w, a.id)[0]?.id]))
  const here = <T extends { group_id: string; user_id: string }>(rows: readonly T[]) => rows.filter((x) => where.get(x.user_id) === x.group_id)
  const made: Games = {
    meId: w.meId,
    mates: peopleOf(w, here(w.players), here(w.videos), where),
    wallets: here(w.wallets),
    logs: here(w.logs),
    rescues: w.rescues,
    transactions: here(w.transactions),
    months: w.months,
  }
  games.set(w, made)
  return made
}

function peopleOf(w: World, players: GroupPlayer[], videos: World['videos'], where: ReadonlyMap<string, string | undefined>): Profile[] {
  const meFirst = (a: Account, b: Account) =>
    Number(b.id === w.meId) - Number(a.id === w.meId) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
  return [...w.accounts].sort(meFirst).flatMap((account) => {
    const groupId = where.get(account.id)
    const member = w.groupMembers.find((m) => m.group_id === groupId && m.user_id === account.id)
    if (!groupId || !member) return []
    const player = players.find((p) => p.user_id === account.id) ?? newPlayer(groupId, account.id, member.joined_at)
    return [{ ...player, ...account, videos: videos.find((v) => v.user_id === account.id) ?? { verified: 0, streak: 0 } }]
  })
}

/** What the screen shows: the people of one of my groups (or only me, in "Just me"), and everyone's game. */
export function scopeToGroup(w: World, groupId: string): Snapshot {
  if (groupId !== personalSpace(w)?.id) {
    const all = gamesOf(w)
    const members = new Set(membersOf(w, groupId).map((m) => m.user_id))
    return { ...all, groupId, profiles: all.mates.filter((p) => members.has(p.id)) }
  }
  const here = <T extends { group_id: string; user_id: string }>(rows: readonly T[]) => rows.filter((x) => x.group_id === groupId && x.user_id === w.meId)
  const mates = peopleOf(w, here(w.players), here(w.videos), new Map([[w.meId, groupId]]))
  return {
    meId: w.meId,
    groupId,
    profiles: mates,
    mates,
    wallets: here(w.wallets),
    logs: here(w.logs),
    rescues: [],
    transactions: here(w.transactions),
    months: w.months,
  }
}

/** The same for all my groups at once, everyone in them counted once: what the bell and the emails go by. */
export function scopeToMates(w: World): Snapshot | null {
  const [first] = myGroups(w)
  if (first) return { ...gamesOf(w), groupId: first.id, profiles: gamesOf(w).mates }
  const solo = personalSpace(w)
  return solo ? scopeToGroup(w, solo.id) : null
}

/** The list of winners of the group on screen once the year is over: whoever is still in, by points, and whoever is out. */
export function winnersOf(s: Snapshot, results: readonly PlayerResult[]): { winners: (Profile & PlayerResult & { place: number })[]; out: (Profile & PlayerResult)[] } {
  const rows = s.profiles.map((p) => ({ ...p, ...(results.find((r) => r.group_id === s.groupId && r.user_id === p.id) ?? { ...E.resultsOf([]), group_id: s.groupId, user_id: p.id }) }))
  return { winners: E.ranked(rows.filter((x) => !E.isOut(x.status))), out: rows.filter((x) => E.isOut(x.status)).sort((a, b) => b.points - a.points) }
}

export function valuesOfLog(log: DailyLog | undefined): E.WorkoutValues {
  if (!log) return E.emptyWorkout()
  return {
    pushups: log.pushups,
    pullups: log.pullups,
    squats: log.squats,
    distanceTenths: E.kmToTenths(Number(log.distance_km)),
    plankSeconds: log.plank_seconds,
    jumps: log.jumps ?? 0,
  }
}

/** The mission a stored log is scored against (Regular, or the Special Event on Days 100/200/300). */
export function missionOfLog(log: DailyLog): E.Mission {
  return E.missionForValues(log.log_date, log.day_type, log.mode ?? 'REGULAR', valuesOfLog(log))
}

/** "12 push-ups + 1.0 km" for a log. */
export function summaryOfLog(log: DailyLog | undefined): string {
  if (!log) return ''
  return E.summarizeWorkout(missionOfLog(log).family, valuesOfLog(log))
}

export function unitsOfLog(log: DailyLog): number {
  return E.missionUnits(missionOfLog(log), valuesOfLog(log))
}

/** The whole workout is saved, with the load carried for friends. Twin of he_load_done. */
export const hasFullLoad = (log: DailyLog | undefined) =>
  !!log && unitsOfLog(log) >= E.finishNeed(missionOfLog(log), log.rescue_carry_units)

/** Worked out on the day itself. Only FINISHED makes it so: what is ticked and saved before that is a plan. Twin of he_worked_out. */
export const workedOut = (log: DailyLog | undefined) => E.isDoneOnTime(log)

/** A day that closed unfinished and that a free skip covers for now: logging it late brings the skip back. Twin of he_open_late. */
export const isOpenLate = (log: DailyLog | undefined, today: E.ISODate): boolean =>
  !!log && log.status === 'SKIPPED' && log.resolved_via === 'auto_skip' && today < E.lateUntil(log.log_date)

/** The skips of a month, as far as they matter for what is free. */
type MonthOfSkips = Pick<MonthlyWallet, 'year_month' | 'expiring_skips_left' | 'banked_granted'>

/**
 * What rest days scheduled from `from` on have set aside, soonest first. Scheduling takes nothing out of a wallet: a rest
 * day is paid when it closes. `since` is the day they joined, or came back: a later month without a wallet is yet to
 * bring its skips. An earlier one they were away for has none, and neither has one that is over by `from`. Twin of he_held_skips.
 */
export function heldSkips(
  planned: readonly E.ISODate[],
  wallets: readonly MonthOfSkips[],
  banked: number,
  from: E.ISODate,
  since: E.ISODate,
): E.ScheduledSkip[] {
  const dates = planned.filter((d) => d >= from)
  if (dates.length === 0) return []
  const months = Array.from({ length: 12 }, (_, m) => {
    const ym = E.yearMonthOf(E.toISODate(E.CHALLENGE_YEAR, m, 1))
    const w = wallets.find((x) => x.year_month === ym)
    if (w) return { expiringLeft: w.expiring_skips_left, reservedToCome: w.banked_granted && ym > E.yearMonthOf(from) ? E.BANKED_SKIPS_PER_MONTH : 0 }
    return ym < E.yearMonthOf(E.maxDate(since, from))
      ? { expiringLeft: 0, reservedToCome: 0 }
      : { expiringLeft: E.EXPIRING_SKIPS_PER_MONTH, reservedToCome: E.BANKED_SKIPS_PER_MONTH }
  })
  return E.forecastSkips(dates, E.bankedOn(from, banked, wallets), months)
}

/** What can pay for `date` when it closes, without what later rest days have set aside. Twin of he_free_skips. */
export function freeAtClose(planned: readonly E.ISODate[], wallets: readonly MonthOfSkips[], banked: number, date: E.ISODate, since: E.ISODate): number {
  const next = E.addDays(date, 1)
  const held = heldSkips(planned, wallets, banked, next, since).filter((x) => x.affordable)
  const ym = E.yearMonthOf(date)
  const left = wallets.find((w) => w.year_month === ym)?.expiring_skips_left ?? 0
  const expiring = held.reduce((n, x) => n - (E.yearMonthOf(x.date) === ym ? x.fromExpiring : 0), left)
  const reserved = held.reduce((n, x) => n - x.fromBanked, E.bankedOn(next, banked, wallets))
  return expiring + Math.min(E.bankedOn(date, banked, wallets), Math.max(0, reserved))
}

/** The skips someone can use on `date`. */
export function walletOf(s: Snapshot, userId: string, date: E.ISODate): E.WalletState & { hasWallet: boolean } {
  const wallets = s.wallets.filter((x) => x.user_id === userId)
  const w = wallets.find((x) => x.year_month === E.yearMonthOf(date))
  const p = personIn(s, userId)
  return { expiringLeft: w?.expiring_skips_left ?? 0, banked: E.bankedOn(date, p?.banked_skips ?? 0, wallets), hasWallet: !!w }
}

/**
 * Expiring skips left in the month of `date`. A month whose wallet isn't created yet shows its full 4;
 * a past month without one (joined later), or any without one once eliminated, shows 0.
 */
export function monthSkipsLeft(s: Snapshot, userId: string, date: E.ISODate, today: E.ISODate): number {
  const ym = E.yearMonthOf(date)
  const w = s.wallets.find((x) => x.user_id === userId && x.year_month === ym)
  if (w) return w.expiring_skips_left
  const out = personIn(s, userId)?.status === 'ELIMINATED'
  return out || ym < E.yearMonthOf(today) ? 0 : E.EXPIRING_SKIPS_PER_MONTH
}

/** Non-expiring skips. Before launch nobody has a January wallet yet: count the one Day 1 starts with. */
export function reservedSkips(s: Snapshot, userId: string, today: E.ISODate): number {
  const { banked, hasWallet } = walletOf(s, userId, E.clampToChallenge(today))
  return today < E.CHALLENGE_START && !hasWallet ? banked + E.BANKED_SKIPS_PER_MONTH : banked
}

/**
 * Rest days this person has scheduled from today on, and the skips each will use. `withDate` adds a
 * day that isn't scheduled yet, to show what it would use.
 */
export function scheduledSkips(s: Snapshot, userId: string, today: E.ISODate, withDate?: E.ISODate): E.ScheduledSkip[] {
  const person = personIn(s, userId)
  if (!person || E.isOut(person.status)) return []
  const dates = new Set(plannedRests(s.logs, userId))
  if (withDate) dates.add(withDate)
  const wallets = s.wallets.filter((w) => w.user_id === userId)
  return heldSkips([...dates], wallets, person.banked_skips, E.maxDate(today, E.CHALLENGE_START), today)
}

/** Rest days someone has scheduled that aren't settled yet. */
export const plannedRests = (logs: readonly DailyLog[], userId: string): E.ISODate[] =>
  logs.filter((l) => l.user_id === userId && l.skip_planned && l.status === 'PENDING').map((l) => l.log_date)

/** The expiring skips a month came with for someone: fewer for the one they joined in. A month before that shows the usual 4, unused. */
export function monthAllowance(s: Snapshot, userId: string, date: E.ISODate): number {
  const person = personIn(s, userId)
  const first = person && firstDayOf(person)
  return !first || E.yearMonthOf(date) < E.yearMonthOf(first) ? E.EXPIRING_SKIPS_PER_MONTH : E.expiringSkipsFor(first, date)
}

/** A month's expiring skips: still free, and set aside for scheduled rest days. */
export function monthSkips(s: Snapshot, userId: string, date: E.ISODate, today: E.ISODate) {
  const ym = E.yearMonthOf(date)
  const held = scheduledSkips(s, userId, today).reduce((n, x) => n + (x.affordable && E.yearMonthOf(x.date) === ym ? x.fromExpiring : 0), 0)
  return { free: monthSkipsLeft(s, userId, date, today) - held, held }
}

/** Reserved skips: owned, set aside for scheduled rest days, and still free. */
export function reservedBreakdown(s: Snapshot, userId: string, today: E.ISODate) {
  const owned = reservedSkips(s, userId, today)
  const held = scheduledSkips(s, userId, today).reduce((n, x) => n + (x.affordable ? x.fromBanked : 0), 0)
  // Later months can pay with reserved skips they have yet to add, so more can be set aside than owned.
  return { owned, held, free: Math.max(0, owned - held) }
}

/**
 * Whether a skip on `date` can't be scheduled: it costs more than the free expiring skips of its month
 * plus my free reserved ones, the same numbers the badges show. Reserved skips that later months will
 * add don't count until I have them.
 */
export function lacksSkipsFor(s: Snapshot, userId: string, today: E.ISODate, date: E.ISODate): boolean {
  return E.skipCostOf(date) > monthSkips(s, userId, date, today).free + reservedBreakdown(s, userId, today).free
}

/**
 * Where someone stands on a month's perfect-month bonus (+1 reserved for working out every day of it):
 * EARNED once the month is over, ON_TRACK while every day so far is worked out, else null — also for a
 * month that is ahead, not loaded, or has a rest day scheduled, and for the one they joined in. A day that
 * can still be logged late is not worked out until it is.
 */
export function perfectMonth(s: Snapshot, userId: string, date: E.ISODate, today: E.ISODate): 'EARNED' | 'ON_TRACK' | null {
  const ym = E.yearMonthOf(date)
  if (ym > E.yearMonthOf(today) || (s.months && !s.months.includes(ym))) return null
  const person = personIn(s, userId)
  if (person && !E.isFullMonth(firstDayOf(person), date)) return null
  const logs = new Map(s.logs.filter((l) => l.user_id === userId && E.yearMonthOf(l.log_date) === ym).map((l) => [l.log_date, l]))
  if (ym < E.yearMonthOf(today)) return E.isPerfectMonth(date, (d) => E.isOwnWorkout(logs.get(d))) ? 'EARNED' : null
  if (!stillIn(s, userId)) return null
  const onTrack = E.isPerfectMonth(date, (d) => {
    const log = logs.get(d)
    return E.isOwnWorkout(log) || (d >= today && (!log || (log.status === 'PENDING' && !log.skip_planned)))
  })
  return onTrack ? 'ON_TRACK' : null
}

// PICTURE/VIDEO OFF
// /**
//  * Where someone stands on a month's video bonus (+1 reserved for a group chat video of every day of it, skips included): how
//  * many days have theirs so far, out of how many. Null when the month can't earn it: it is ahead or not loaded, they joined
//  * during it, or a day of it was missed for good or done elsewhere. A late one still counts, so an open gap doesn't end it.
//  * ("Video" is short for picture or video, here and everywhere in the code.)
//  */
// export function videoMonth(s: Snapshot, userId: string, date: E.ISODate, today: E.ISODate): { sent: number; total: number } | null {
//   const ym = E.yearMonthOf(date)
//   if (ym > E.yearMonthOf(today) || (s.months && !s.months.includes(ym))) return null
//   const person = s.profiles.find((p) => p.id === userId)
//   if (person && !E.isFullMonth(firstDayOf(person), date)) return null
//   const owed = owedDays(s, userId)
//   const logs = new Map(s.logs.filter((l) => l.user_id === userId && E.yearMonthOf(l.log_date) === ym).map((l) => [l.log_date, l]))
//   const days = E.monthDates(date)
//   const lost = days.some((d) => {
//     const log = logs.get(d)
//     return log?.resolved_via === 'elsewhere' || (log?.status === 'MISSED' && !owed.includes(d))
//   })
//   const sent = days.filter((d) => E.hasVideo(logs.get(d))).length
//   if (lost || (sent < days.length && !stillIn(s, userId))) return null
//   return { sent, total: days.length }
// }

/** "1 expiring (Feb) + 2 reserved": what a scheduled rest day uses. */
export function skipSpendText(x: E.ScheduledSkip): string {
  const month = E.MONTH_SHORT[E.parseISODate(x.date).monthIndex]
  return [x.fromExpiring > 0 && `${x.fromExpiring} expiring (${month})`, x.fromBanked > 0 && `${x.fromBanked} reserved`].filter(Boolean).join(' + ')
}

/** "1 expiring skip", "1 expiring + 1 reserved skips": what a day used. */
export const skipsUsedText = (expiring: number, reserved: number): string =>
  `${[expiring > 0 && `${expiring} expiring`, reserved > 0 && `${reserved} reserved`].filter(Boolean).join(' + ')} skip${expiring + reserved === 1 ? '' : 's'}`

/** In the game, missed days to sort out or not. */
export const stillIn = (s: Snapshot, userId: string) => s.mates.some((p) => p.id === userId && !E.isOut(p.status))

/** The missed days someone still has to sort out, oldest first. */
export function owedDays(s: Snapshot, userId: string): E.ISODate[] {
  const start = personIn(s, userId)?.grace_start_date
  if (!start) return []
  const first = E.addDays(start, -1)
  return s.logs
    .filter((l) => l.user_id === userId && l.status === 'MISSED' && l.log_date >= first)
    .map((l) => l.log_date)
    .sort()
}

/**
 * What happens to the days someone owes if nothing changes before their cutoff: the skips that would pay for them, or null
 * when they would be out.
 */
export function cutoffPlan(s: Snapshot, p: Profile, today: E.ISODate): E.OwedCredit[] | null {
  const at = p.grace_deadline_date
  if (!at) return []
  const wallets = s.wallets.filter((w) => w.user_id === p.id)
  // The next month can begin before the cutoff: its reserved skip will be there by then.
  const ym = E.yearMonthOf(at)
  const toCome = E.isInChallenge(at) && ym > E.yearMonthOf(today) && !wallets.some((w) => w.year_month === ym) ? E.BANKED_SKIPS_PER_MONTH : 0
  return E.planOwed({
    owed: owedDays(s, p.id),
    at,
    reserved: E.bankedOn(at, p.banked_skips, wallets) + toCome,
    expiringLeft: (month) => wallets.find((w) => w.year_month === month)?.expiring_skips_left ?? 0,
    scheduled: heldSkips(plannedRests(s.logs, p.id), wallets, p.banked_skips, today, today),
  })
}

/** How today ends for someone if nothing changes before 4:00 AM. OUT: the cutoff of days they still owe, with nothing to pay for them. */
export type Ending = 'DONE' | 'REST' | 'SKIP' | 'MISSED' | 'OUT'

/** By the rules that close the day (he_settle_player). */
export function endingOf(s: Snapshot, p: Profile, today: E.ISODate): Ending {
  const tomorrow = E.addDays(today, 1)
  const log = findLogIn(s, p.id, today)
  const credits = p.grace_deadline_date === tomorrow ? cutoffPlan(s, p, today) : []
  if (!credits) return 'OUT'
  if (log?.status === 'MISSED') return 'MISSED'
  if (E.isSettledStatus(log?.status)) return 'DONE'

  // The skips as they are by then: the days they owe are paid for, and a month that begins has brought its own.
  const paid = (c: E.OwedCredit, ym: string) => c.bucket === 'EXPIRING' && E.yearMonthOf(c.missed) === ym
  const wallets: MonthOfSkips[] = s.wallets
    .filter((w) => w.user_id === p.id)
    .map((w) => ({ ...w, expiring_skips_left: w.expiring_skips_left - credits.filter((c) => paid(c, w.year_month)).length }))
  let banked = p.banked_skips - credits.filter((c) => c.bucket === 'BANKED').length
  for (const day of [today, tomorrow]) {
    const ym = E.yearMonthOf(day)
    if (!E.isInChallenge(day) || wallets.some((w) => w.year_month === ym)) continue
    wallets.push({ year_month: ym, expiring_skips_left: E.EXPIRING_SKIPS_PER_MONTH, banked_granted: true })
    banked += E.BANKED_SKIPS_PER_MONTH
  }
  const pulled = E.pulledDays(credits)
  const planned = plannedRests(s.logs, p.id).filter((d) => !pulled.includes(d))
  const expiringLeft = wallets.find((w) => w.year_month === E.yearMonthOf(today))?.expiring_skips_left ?? 0
  if (planned.includes(today) && E.canAffordSkip(today, { expiringLeft, banked: E.bankedOn(today, banked, wallets) })) return 'REST'
  return freeAtClose(planned, wallets, banked, today, today) >= E.skipCostOf(today) ? 'SKIP' : 'MISSED'
}

/** Days of someone's that closed unfinished and that a skip covers for now, oldest first. */
export const lateDays = (s: Snapshot, userId: string, today: E.ISODate): E.ISODate[] =>
  stillIn(s, userId)
    ? s.logs
        .filter((l) => l.user_id === userId && isOpenLate(l, today))
        .map((l) => l.log_date)
        .sort()
    : []

/** What can pay for a missed day of theirs right now: the free skips, and those their scheduled rest days have set aside. */
export const fundsFor = (s: Snapshot, userId: string, today: E.ISODate, missed: E.ISODate): E.MissedFunds =>
  E.fundsForMissed({
    missed,
    reserved: walletOf(s, userId, today).banked,
    expiringLeft: walletOf(s, userId, missed).expiringLeft,
    scheduled: scheduledSkips(s, userId, today),
  })

/** Whether the one grace period of the month `date` is in has been used. */
export const graceUsed = (s: Snapshot, userId: string, date: E.ISODate) =>
  !!s.wallets.find((w) => w.user_id === userId && w.year_month === E.yearMonthOf(date))?.grace_used

/**
 * How often friends do someone's day in the month of `date`, and how often they do a friend's, in all their groups together. Help that both have
 * agreed on counts from then on. Twin of he_saves.
 */
export function savesIn(s: Snapshot, userId: string, date: E.ISODate): { received: number; given: number } {
  const ym = E.yearMonthOf(date)
  const done = s.wallets.find((w) => w.user_id === userId && w.year_month === ym)
  const planned = s.rescues.filter((r) => r.status === 'OPEN' && r.accepted_at && r.savior_1_id && E.yearMonthOf(r.request_date) === ym)
  return {
    received: (done?.rescues_received ?? 0) + planned.filter((r) => r.target_user_id === userId).length,
    given: (done?.rescues_given ?? 0) + planned.filter((r) => r.savior_1_id === userId).length,
  }
}

const monthOf = (date: E.ISODate) => E.MONTH_NAMES[E.parseISODate(date).monthIndex]
const timesAMonth = `${E.MAX_RESCUES_PER_MONTH} times a month`

/** Why a friend of theirs can't do a day of this person any more, or null. `who`: "You", or their name. Twin of he_require_saves. */
export const whyNoMoreSaves = (s: Snapshot, userId: string, date: E.ISODate): string | null =>
  savesIn(s, userId, date).received < E.MAX_RESCUES_PER_MONTH
    ? null
    : `${userId === s.meId ? 'Friends can only save you' : `${nameOf(s, userId)} can only be saved`} ${timesAMonth}, and ${monthOf(date)} is used up.`

/** Why I can't do a friend's day any more in the month of `date`, or null. */
export const whyNoMoreHelping = (s: Snapshot, date: E.ISODate): string | null =>
  savesIn(s, s.meId, date).given < E.MAX_RESCUES_PER_MONTH ? null : `You can only save a friend ${timesAMonth}, and ${monthOf(date)} is used up.`

/** Whether friends can still save this missed day of someone's: only on the day after it, and not more often than the month allows. */
export const canBeSaved = (s: Snapshot, userId: string, missed: E.ISODate, today: E.ISODate) =>
  missed === E.addDays(today, -1) && !whyNoMoreSaves(s, userId, missed)

/** The missed day of a friend that can be saved today: yesterday's. */
export function savableDay(s: Snapshot, p: Profile, today: E.ISODate): E.ISODate | null {
  const day = E.addDays(today, -1)
  return p.id !== s.meId && owedDays(s, p.id).includes(day) ? day : null
}

/** Why I can't save this friend's missed day right now, or null when I can: rescue_missed_day's checks, said before I try. */
export function whyNotSave(s: Snapshot, p: Profile, day: E.ISODate, today: E.ISODate): string | null {
  const noMore = whyNoMoreSaves(s, p.id, day)
  if (noMore) return noMore
  if (!stillIn(s, s.meId)) return "You're out of the game."
  const mine = whyNoMoreHelping(s, day)
  if (mine) return mine
  if (E.isInChallenge(today) && !E.isWorkoutDone(findLogIn(s, s.meId, today)?.status)) return 'Finish your own workout of today first.'
  return null
}

/** What undoing a finished workout of mine takes (E.undoCost), and why it can't be done, if so: undo_workout's checks, said before I try. */
export function undoPlan(s: Snapshot, date: E.ISODate, today: E.ISODate): ReturnType<typeof E.undoCost> & { why: string | null } {
  const me = personIn(s, s.meId)!
  const log = findLogIn(s, s.meId, date)
  const perfect = E.yearMonthOf(date) < E.yearMonthOf(today) && perfectMonth(s, s.meId, date, today) === 'EARNED'
  const plan = E.undoCost({
    date,
    today,
    firstDay: firstDayOf(me),
    funds: fundsFor(s, s.meId, today, date),
    reserved: me.banked_skips,
    earned: (log?.status === 'SPECIAL_CLEARED' ? E.SPECIAL_EVENT_BONUS : 0) + (perfect ? E.PERFECT_MONTH_BONUS : 0),
  })
  const onTop = (log?.rescue_carry_units ?? 0) > 0 || s.rescues.some((r) => r.late && r.status === 'COMPLETED' && r.savior_1_id === s.meId && r.request_date === E.addDays(date, -1))
  const skips = (n: number) => `${n} skip${n === 1 ? '' : 's'}`
  const why = onTop
    ? "You did a friend's workout on top of this one, so it can't be undone."
    : plan.cost > 0 && E.isOut(me.status)
      ? "You're out of the game, so there are no skips to undo it with."
      : plan.short > 0
        ? `Undoing it takes ${skips(plan.cost)}, and you're ${plan.short} short.`
        : plan.spent
          ? "You have used the reserved skips it earned you, so it can't be undone."
          : null
  return { ...plan, why }
}

// PICTURE/VIDEO OFF
// /**
//  * My settled days that have no group chat video yet, oldest first. Workouts from a time I was away from the group don't need
//  * one here, and a day a skip covers for now is asked about first (lateDays).
//  */
// export const daysWithoutVideo = (s: Snapshot, today: E.ISODate): E.ISODate[] =>
//   s.logs
//     .filter((l) => l.user_id === s.meId && l.log_date < today && lacksVideo(l) && !isOpenLate(l, today))
//     .map((l) => l.log_date)
//     .sort()
//
// export const lacksVideo = (l: DailyLog) => E.isSettledStatus(l.status) && !l.video_posted && l.resolved_via !== 'elsewhere'

/** The live (OPEN or COMPLETED) rescue for a target on a date. */
export function rescueForTarget(s: Snapshot, userId: string, date: E.ISODate): RescueRequest | undefined {
  return s.rescues.find((r) => r.target_user_id === userId && r.request_date === date && r.status !== 'CANCELLED')
}

/** Help that has to do with the group on screen: a friend in it gets it, or I am part of it. With `userId`: theirs, whoever it is with. */
const concerns = (s: Snapshot, r: RescueRequest, userId?: string) =>
  userId ? isInvolved(r, userId) : isInvolved(r, s.meId) || s.profiles.some((p) => p.id === r.target_user_id)

export function rescuesOn(s: Snapshot, date: E.ISODate, userId?: string): RescueRequest[] {
  return s.rescues.filter((r) => r.request_date === date && r.status !== 'CANCELLED' && concerns(s, r, userId))
}

/** The load someone does for it. */
export const shareOf = (r: RescueRequest, userId: string) => (r.savior_1_id === userId ? r.savior_1_share_units : 0)

/** Offered, and the friend hasn't said yes or no yet. */
export const isWaiting = (r: RescueRequest) => r.status === 'OPEN' && !r.accepted_at

/** What keeps someone from helping a friend that day: they do their own workout then too, the Regular one. Twin of he_why_not_free. */
function busyOn(s: Snapshot, userId: string, date: E.ISODate): 'NO_WORKOUT' | 'RESTING' | 'SPECIAL' | 'GETTING_HELP' | null {
  const log = findLogIn(s, userId, date)
  if (log?.status === 'SKIPPED' || log?.status === 'SAVED' || log?.status === 'MISSED') return 'NO_WORKOUT'
  if (log?.status === 'PENDING' && log.skip_planned) return 'RESTING'
  if (log?.mode === 'SPECIAL_EVENT') return 'SPECIAL'
  const help = rescueForTarget(s, userId, date)
  return help?.status === 'OPEN' && help.accepted_at ? 'GETTING_HELP' : null
}

/** Whether the helper of a request could do it as things stand. */
export const isHelperFree = (s: Snapshot, r: RescueRequest) => !!r.savior_1_id && stillIn(s, r.savior_1_id) && !busyOn(s, r.savior_1_id, r.request_date)

/** Offers someone said no to and can still accept: the day isn't over or done, no other help is lined up for it, and the helper is still free. */
export function declinedOffers(s: Snapshot, userId: string, today: E.ISODate): RescueRequest[] {
  if (!stillIn(s, userId)) return []
  return s.rescues.filter(
    (r) =>
      r.declined_at &&
      r.target_user_id === userId &&
      r.request_date >= today &&
      !E.isSettledStatus(findLogIn(s, userId, r.request_date)?.status) &&
      !rescueForTarget(s, userId, r.request_date) &&
      isHelperFree(s, r),
  )
}

/** OPEN help the user gives that day, offers included: no rest day and no Special Event for them then. */
export function helpingOn(s: Snapshot, userId: string, date: E.ISODate): RescueRequest[] {
  return s.rescues.filter((r) => r.request_date === date && r.status === 'OPEN' && r.savior_1_id === userId)
}

/** The part of it that was accepted: load still to carry. */
export const myOpenClaims = (s: Snapshot, userId: string, date: E.ISODate) => helpingOn(s, userId, date).filter((r) => r.accepted_at)

/** A friend who said yes to help, or asked for it, still needs a helper that day, and I could be the one. */
function needsMe(s: Snapshot, r: RescueRequest, today: E.ISODate): boolean {
  const friend = personIn(s, r.target_user_id)
  return stillIn(s, s.meId) && !!friend && !!r.accepted_at && !r.savior_1_id && !whyNotHelp(s, friend, r.request_date, today)
}

/** A friend asked for help on a day still to come, and I could be the one. (Their yes to an offer comes later than the offer.) */
export const asksForHelp = (s: Snapshot, r: RescueRequest, today: E.ISODate) =>
  r.status === 'OPEN' &&
  r.request_date >= today &&
  !!r.accepted_at &&
  Date.parse(r.accepted_at) === Date.parse(r.created_at) &&
  !isInvolved(r, s.meId) &&
  needsMe(s, r, today)

/**
 * Help still to come on any day but this one, soonest first; with `userId`, only where they are helped or
 * helping, and for me also where a friend still needs a helper: whoever steps out finds the way back there.
 */
export function upcomingHelp(s: Snapshot, today: E.ISODate, except: E.ISODate, userId?: string): RescueRequest[] {
  return s.rescues
    .filter((r) => r.status === 'OPEN' && r.request_date >= today && r.request_date !== except)
    .filter((r) => concerns(s, r, userId) || (userId === s.meId && needsMe(s, r, today)))
    .sort((a, b) => a.request_date.localeCompare(b.request_date))
}

/**
 * Whether help that was agreed on counts once the day closes, as things stand: the helper's workout holds this load on top of their own 1×, and of
 * what they promised others before. Twin of he_has_carried.
 */
export function helpWillCount(s: Snapshot, r: RescueRequest): boolean {
  const id = r.savior_1_id
  const log = id ? findLogIn(s, id, r.request_date) : undefined
  if (!id || log?.status !== 'CLEARED' || log.mode !== 'REGULAR') return false
  const first = myOpenClaims(s, id, r.request_date).filter((q) => q.id !== r.id && (q.accepted_at ?? '') < (r.accepted_at ?? ''))
  return unitsOfLog(log) >= E.finishNeed(missionOfLog(log), [r, ...first].reduce((n, q) => n + shareOf(q, id), log.rescue_carry_units))
}

/** Load promised to friends that day and still to be done. */
export function reservedLoadOf(s: Snapshot, userId: string, date: E.ISODate): number {
  return myOpenClaims(s, userId, date).reduce((sum, r) => sum + shareOf(r, userId), 0)
}

/** BEFORE: a day from before they joined. */
export type Badge = 'CLEARED' | 'SPECIAL' | 'RESTING' | 'SAVED' | 'SOS' | 'HELP' | 'NOT_YET' | 'MISSED' | 'ELIMINATED' | 'READY' | 'BEFORE'

export function badgeFor(s: Snapshot, p: Profile, date: E.ISODate, today: E.ISODate): Badge {
  if (p.status === 'ELIMINATED' && (!p.eliminated_date || p.eliminated_date <= date)) return 'ELIMINATED'
  const log = findLogIn(s, p.id, date)
  switch (log?.status) {
    case 'CLEARED':
      return 'CLEARED'
    case 'SPECIAL_CLEARED':
      return 'SPECIAL'
    case 'SKIPPED':
      return 'RESTING'
    case 'SAVED':
      return 'SAVED'
    case 'MISSED':
      return 'MISSED'
  }
  const help = rescueForTarget(s, p.id, date)
  const agreed = help?.status === 'OPEN' && help.accepted_at
  if (!E.isInChallenge(date) || date > today) return agreed ? 'HELP' : 'READY'
  if (isBeforeStart(p, date)) return 'BEFORE'
  // SOS: no skip would cover the day. The ones set aside for later rest days don't.
  if (date === today && ['MISSED', 'OUT'].includes(endingOf(s, p, today))) return 'SOS'
  return agreed ? 'HELP' : 'NOT_YET'
}

/** Help a Friend: anyone else whose day isn't done yet, skips left or not, as long as nobody else is helping them. */
export function canHelp(s: Snapshot, p: Profile, date: E.ISODate, today: E.ISODate): boolean {
  if (p.id === s.meId || !['SOS', 'HELP', 'NOT_YET', 'READY'].includes(badgeFor(s, p, date, today))) return false
  const r = rescueForTarget(s, p.id, date)
  return !r?.savior_1_id || r.savior_1_id === s.meId
}

/** Why I can't help this friend that day, or null when I can: offer_help's checks, said before I try. */
export function whyNotHelp(s: Snapshot, p: Profile, date: E.ISODate, today: E.ISODate): string | null {
  const notThen = (why: string) => `${why} Pick another day above.`
  switch (busyOn(s, s.meId, date)) {
    case 'NO_WORKOUT':
      return notThen('You have to do your own workout that day to help a friend.')
    case 'RESTING':
      return 'You have a rest day then. Cancel it first, or pick another day above.'
    case 'SPECIAL':
      return "You're on the Special Event that day, and helping needs the Regular workout. Switch back to it, or pick another day above."
    case 'GETTING_HELP':
      return notThen("You're getting help that day yourself.")
  }
  if (helpingOn(s, p.id, date).length > 0) return notThen(`${p.display_name} is helping a friend that day.`)
  // Help that is agreed on already is in the count.
  const mine = rescueForTarget(s, p.id, date)
  const noMore = mine?.accepted_at && mine.savior_1_id === s.meId ? null : (whyNoMoreSaves(s, p.id, date) ?? whyNoMoreHelping(s, date))
  if (canHelp(s, p, date, today)) return noMore
  const status = findLogIn(s, p.id, date)?.status
  if (E.isWorkoutDone(status)) return notThen(`${p.display_name} already did this workout.`)
  if (status === 'SKIPPED') return notThen(`${p.display_name} is resting that day.`)
  if (status === 'SAVED') return notThen(`${p.display_name} already got help for that day.`)
  if (p.status === 'ELIMINATED') return `${p.display_name} is out of the game.`
  if (isBeforeStart(p, date)) return notThen(`${p.display_name} just joined and starts on ${E.formatShortDate(firstDayOf(p))}.`)
  return notThen(`Someone else is already helping ${p.display_name} that day.`)
}

export const isDoneBadge = (b: Badge) => b === 'CLEARED' || b === 'SPECIAL' || b === 'RESTING' || b === 'SAVED'

/** How many of the group are done that day, with me or without. Whoever joined later isn't counted. */
export function doneCount(s: Snapshot, date: E.ISODate, today: E.ISODate, withMe: boolean) {
  const badges = s.profiles
    .filter((p) => (withMe || p.id !== s.meId) && (!E.isOut(p.status) || (p.eliminated_date ?? '9999') > date))
    .map((p) => badgeFor(s, p, date, today))
    .filter((b) => b !== 'BEFORE')
  return { done: badges.filter(isDoneBadge).length, total: badges.length }
}

/** Friends first in a stable order, me excluded. */
export const friendsOf = (s: Snapshot) => s.profiles.filter((p) => p.id !== s.meId)

export const nameOf = (s: Snapshot, id: string | null | undefined, meLabel = 'You') => {
  if (!id) return '—'
  if (id === s.meId) return meLabel
  return personIn(s, id)?.display_name ?? 'A friend'
}
