import * as E from './harderEveryday.ts'
import type { Account, DailyLog, Group, GroupMember, GroupPlayer, MonthlyWallet, PlayerResult, Profile, RescueRequest, Snapshot, World } from './types.ts'

/** Days by person and date. Every change comes as a new list, so a list only has to be sorted out once. */
const logIndexes = new WeakMap<Snapshot['logs'], Map<string, DailyLog>>()

export function findLogIn({ logs }: Snapshot, userId: string, date: E.ISODate): DailyLog | undefined {
  let index = logIndexes.get(logs)
  if (!index) {
    index = new Map(logs.map((l) => [`${l.user_id}|${l.log_date}`, l]))
    logIndexes.set(logs, index)
  }
  return index.get(`${userId}|${date}`)
}

/** Anyone I share a group with, also when they aren't in the one on screen. For me: my game in all my groups together (Snapshot.scope). */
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
  counts_from: E.firstDay(Date.parse(joinedAt)),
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

/** For one of my groups: a friend from there may have saved the day, or I may be out of it. */
export function myDay(s: Snapshot, date: E.ISODate, groupId = s.groupId): MyDay {
  if (E.isOut(playerIn(s, groupId, s.meId)?.status)) return 'OUT'
  const log = logIn(s, groupId, s.meId, date)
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

/** The rows of a world by group and person. Every change comes as a new world, so they only have to be sorted out once. */
interface Index {
  players: Map<string, GroupPlayer>
  logs: Map<string, Map<E.ISODate, DailyLog>>
  /** What was made of them, by the group on screen. */
  views: Map<string, Snapshot>
}
const indexes = new WeakMap<World, Index>()
const keyOf = (groupId: string, userId: string) => `${groupId}|${userId}`

function indexOf(w: World): Index {
  const known = indexes.get(w)
  if (known) return known
  const index: Index = { players: new Map(w.players.map((p) => [keyOf(p.group_id, p.user_id), p])), logs: new Map(), views: new Map() }
  for (const l of w.logs) {
    const key = keyOf(l.group_id, l.user_id)
    const days = index.logs.get(key)
    if (days) days.set(l.log_date, l)
    else index.logs.set(key, new Map([[l.log_date, l]]))
  }
  indexes.set(w, index)
  return index
}

/** Someone, and a day of theirs, as one of their groups has them. */
const playerIn = (s: Snapshot, groupId: string, userId: string) => indexOf(s.world).players.get(keyOf(groupId, userId))
export const logIn = (s: Snapshot, groupId: string, userId: string, date: E.ISODate) => indexOf(s.world).logs.get(keyOf(groupId, userId))?.get(date)

/** Someone in a few groups at once: in as long as one of them has them in, with days to sort out if one of them still waits for those. */
function mergePlayers(rows: readonly GroupPlayer[]): GroupPlayer | undefined {
  const here = rows.filter((p) => !E.isOut(p.status))
  if (here.length === 0) return [...rows].sort((a, b) => (b.eliminated_at ?? '').localeCompare(a.eliminated_at ?? ''))[0]
  const shown = here.find((p) => E.owesDays(p.status)) ?? here[0]
  return { ...shown, counts_from: here.map((p) => p.counts_from).reduce(E.minDate) }
}

/** Their days in those groups. What they did themselves is the same in all; a day friends saved in some only is as the others have it, so still to do. */
function mergeLogs(rows: readonly { from: E.ISODate; days: ReadonlyMap<E.ISODate, DailyLog> }[]): DailyLog[] {
  if (rows.length === 1) return [...rows[0].days.values()]
  const best = new Map<E.ISODate, { log: DailyLog; rank: number }>()
  for (const { from, days } of rows) {
    for (const [date, log] of days) {
      const rank = log.status === 'SAVED' ? 1 : from <= date ? 0 : 2
      if (rank < (best.get(date)?.rank ?? 3)) best.set(date, { log, rank })
    }
  }
  return [...best.values()].map((x) => x.log)
}

/** Everyone I know, each by the groups in `scope`. `groupId`: the one on screen, or null for all of them at once. */
function viewOf(w: World, groupId: string | null, scope: ReadonlyMap<string, readonly string[]>): Snapshot {
  const index = indexOf(w)
  const known = index.views.get(groupId ?? '')
  if (known) return known
  const rowIn = (g: string, id: string): GroupPlayer | undefined => {
    const member = w.groupMembers.find((m) => m.group_id === g && m.user_id === id)
    return member && (index.players.get(keyOf(g, id)) ?? newPlayer(g, id, member.joined_at))
  }
  /** The group whose copy of their skips is shown. */
  const home = new Map<string, string>()
  const logs: DailyLog[] = []
  const meFirst = (a: Account, b: Account) =>
    Number(b.id === w.meId) - Number(a.id === w.meId) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
  const withAccount = (player: GroupPlayer, account: Account): Profile => ({
    ...player,
    ...account,
    videos: w.videos.find((v) => v.user_id === account.id && v.group_id === home.get(account.id)) ?? { verified: 0, streak: 0 },
  })
  const mates = [...w.accounts].sort(meFirst).flatMap((account) => {
    const rows = (scope.get(account.id) ?? []).flatMap((g) => rowIn(g, account.id) ?? [])
    const player = mergePlayers(rows)
    if (!player) return []
    const here = rows.filter((p) => !E.isOut(p.status))
    const shown = here.length > 0 ? here : [player]
    home.set(account.id, shown[0].group_id)
    for (const l of mergeLogs(shown.map((p) => ({ from: p.counts_from ?? '', days: index.logs.get(keyOf(p.group_id, account.id)) ?? new Map() })))) logs.push(l)
    return [withAccount(player, account)]
  })
  // In the group on screen I am what I am in that group.
  const profiles = mates.flatMap((p) => {
    if (!groupId || (p.id === w.meId && scope.get(p.id)!.length === 1)) return [p]
    const row = scope.get(p.id)!.includes(groupId) ? rowIn(groupId, p.id) : undefined
    return row ? [p.id === w.meId ? withAccount(row, w.accounts.find((a) => a.id === p.id)!) : p] : []
  })
  const atHome = <T extends { group_id: string; user_id: string }>(rows: readonly T[]) => rows.filter((x) => home.get(x.user_id) === x.group_id)
  const view: Snapshot = {
    meId: w.meId,
    groupId: groupId ?? scope.get(w.meId)?.[0] ?? '',
    profiles,
    mates,
    scope,
    world: w,
    wallets: atHome(w.wallets),
    logs,
    rescues: groupId && groupId === personalSpace(w)?.id ? [] : w.rescues,
    transactions: atHome(w.transactions),
    months: w.months,
  }
  index.views.set(groupId ?? '', view)
  return view
}

const sharedGroups = (w: World, userId: string) => groupsWith(w, userId).map((g) => g.id)

/** What the screen shows: the people of one of my groups (or only me, in "Just me"), and the game of everyone I know. */
export function scopeToGroup(w: World, groupId: string): Snapshot {
  if (groupId === personalSpace(w)?.id) return viewOf(w, groupId, new Map([[w.meId, [groupId]]]))
  const scopeOf = (id: string) => {
    const shared = sharedGroups(w, id)
    return id !== w.meId && shared.includes(groupId) ? [groupId] : shared
  }
  return viewOf(w, groupId, new Map(w.accounts.map((a) => [a.id, scopeOf(a.id)])))
}

/** The same for all my groups at once, everyone in them counted once: what the bell and the emails go by. */
export function scopeToMates(w: World): Snapshot | null {
  if (myGroups(w).length > 0) return viewOf(w, null, new Map(w.accounts.map((a) => [a.id, sharedGroups(w, a.id)])))
  const solo = personalSpace(w)
  return solo ? scopeToGroup(w, solo.id) : null
}

// What each group has for itself: who is in, and in which of them friends saved a day. Everything else is the same in all.

/** The groups I share with someone, for me all of mine, whichever is on screen. */
const sharedWith = (s: Snapshot, userId: string): readonly string[] => (userId === s.meId ? (s.scope.get(userId) ?? []) : sharedGroups(s.world, userId))

/** Those of the groups they are shown by that they are still in. Twin of he_playing. */
export const playingIn = (s: Snapshot, userId: string, groups: readonly string[] = s.scope.get(userId) ?? []) =>
  groups.filter((g) => !E.isOut(playerIn(s, g, userId)?.status))

/** The groups of mine that I am out of. */
export const outOf = (s: Snapshot): Group[] => groupsWith(s.world, s.meId).filter((g) => E.isOut(playerIn(s, g.id, s.meId)?.status))

/** Still in, or out, in one group. */
export const isOutIn = (s: Snapshot, groupId: string, userId: string) => E.isOut(playerIn(s, groupId, userId)?.status)

const saveIn = (s: Snapshot, groupId: string, userId: string, date: E.ISODate) =>
  s.rescues.find((r) => r.target_user_id === userId && r.request_date === date && r.status === 'COMPLETED' && r.group_ids.includes(groupId))

/** Whether a friend saved that day of theirs in this group. Twin of he_saved_in. */
const savedIn = (s: Snapshot, groupId: string, userId: string, date: E.ISODate) =>
  logIn(s, groupId, userId, date)?.status === 'SAVED' || !!saveIn(s, groupId, userId, date)

/** Whether this group still counts on a workout or a skip for that day. Twin of he_needs. */
const needsIn = (s: Snapshot, groupId: string, userId: string, date: E.ISODate) =>
  !savedIn(s, groupId, userId, date) && (playerIn(s, groupId, userId)?.counts_from ?? date) <= date

/** The missed days someone still has to sort out in one group, oldest first. Twin of he_owed. */
function owedIn(s: Snapshot, groupId: string, userId: string): E.ISODate[] {
  if (!E.owesDays(playerIn(s, groupId, userId)?.status)) return []
  const days = [...(indexOf(s.world).logs.get(keyOf(groupId, userId))?.values() ?? [])]
  return days
    .filter((l) => l.status === 'MISSED' && needsIn(s, groupId, userId, l.log_date))
    .map((l) => l.log_date)
    .sort()
}

/** Someone else than in `except` helps them that day, in this group. */
const helpedIn = (s: Snapshot, groupId: string, userId: string, date: E.ISODate, except?: string) =>
  s.rescues.find((r) => r.target_user_id === userId && r.request_date === date && r.status === 'OPEN' && r.savior_1_id && r.id !== except && r.group_ids.includes(groupId))

/** Where a helper's work would count: the groups the two are both still in. Without a helper: wherever this person is. */
const bothIn = (s: Snapshot, userId: string, helperId: string | null) => {
  const theirs = playingIn(s, userId, sharedWith(s, userId))
  return helperId ? theirs.filter((g) => membersOf(s.world, g).some((m) => m.user_id === helperId) && !isOutIn(s, g, helperId)) : theirs
}

/** `late`: a day that was missed already. */
const waitsIn = (s: Snapshot, groupId: string, userId: string, date: E.ISODate, late: boolean) =>
  late ? owedIn(s, groupId, userId).includes(date) : needsIn(s, groupId, userId, date)

/**
 * The groups where a friend's help for that day would count: the day still waits for it there, nobody else is on it, and the month has a save left.
 * Without a helper: where anyone could help. Twin of he_help_groups.
 */
export const helpGroups = (s: Snapshot, userId: string, helperId: string | null, date: E.ISODate, late: boolean, except?: string): string[] =>
  bothIn(s, userId, helperId).filter(
    (g) => waitsIn(s, g, userId, date, late) && !helpedIn(s, g, userId, date, except) && savesIn(s, userId, date, g, except).received < E.MAX_RESCUES_PER_MONTH,
  )

/** Somebody else is still in this group of mine. */
const hasOthers = (s: Snapshot, groupId: string) => membersOf(s.world, groupId).some((m) => m.user_id !== s.meId && !isOutIn(s, groupId, m.user_id))

/** My groups where I can ask for help with that day: nobody does it there yet, and there is somebody to ask. */
export const askableIn = (s: Snapshot, date: E.ISODate, late: boolean): string[] => helpGroups(s, s.meId, null, date, late).filter((g) => hasOthers(s, g))

/** The groups that still wait for that day of someone's and where no friend has agreed to do it. */
export const uncoveredIn = (s: Snapshot, userId: string, date: E.ISODate): string[] =>
  playingIn(s, userId).filter((g) => needsIn(s, g, userId, date) && !helpedIn(s, g, userId, date)?.accepted_at)

/** How a day that someone didn't work out on stands in one of their groups. */
export interface GroupDay {
  group: Group
  /** HELPER: a friend does it. OFFER: one wants to. ASKED: they asked, and nobody does it yet. */
  state: 'OUT' | 'SAVED' | 'HELPER' | 'OFFER' | 'ASKED' | 'OPEN'
  /** The friend who saved it, or helps. */
  by: string | null
}

/** One row for each of their groups that counts that day, in the order I joined them. */
export function groupDays(s: Snapshot, userId: string, date: E.ISODate): GroupDay[] {
  return groupsWith(s.world, userId).flatMap((group): GroupDay[] => {
    const p = playerIn(s, group.id, userId)
    if (E.isOut(p?.status) && (p?.eliminated_date ?? '') <= date) return [{ group, state: 'OUT', by: null }]
    if (savedIn(s, group.id, userId, date)) return [{ group, state: 'SAVED', by: saveIn(s, group.id, userId, date)?.savior_1_id ?? null }]
    if (!needsIn(s, group.id, userId, date)) return []
    const help = helpedIn(s, group.id, userId, date)
    if (help) return [{ group, state: help.accepted_at ? 'HELPER' : 'OFFER', by: help.savior_1_id }]
    const log = logIn(s, group.id, userId, date)
    const asked = log?.status === 'MISSED' ? log.save_asked_at : s.rescues.some((r) => r.target_user_id === userId && r.request_date === date && r.status === 'OPEN' && r.group_ids.includes(group.id))
    return [{ group, state: asked ? 'ASKED' : 'OPEN', by: null }]
  })
}

/** That day came out differently in the groups they were still in: saved in one and not in another, or by someone else. */
export function isSplitDay(s: Snapshot, userId: string, date: E.ISODate): boolean {
  const [first, ...rest] = groupDays(s, userId, date).filter((x) => x.state !== 'OUT')
  return rest.some((x) => x.state !== first.state || x.by !== first.by)
}

/** What a group of mine needs to know about today, at a glance: RESCUE for a missed day there that isn't sorted out. */
export const groupState = (s: Snapshot, groupId: string, today: E.ISODate): MyDay | 'RESCUE' => {
  const day = myDay(s, today, groupId)
  return day !== 'OUT' && owedIn(s, groupId, s.meId).length > 0 ? 'RESCUE' : day
}

/** "Barkada and Gym Bros". */
export const groupNames = (s: Snapshot, ids: readonly string[]) => E.nameList(groupsWith(s.world, s.meId).filter((g) => ids.includes(g.id)).map((g) => g.name))

/** " in Barkada", for the end of a sentence. Nothing while I have one group: then it can't be another. */
export const inGroups = (s: Snapshot, ids: readonly string[]) => (groupsWith(s.world, s.meId).length > 1 && ids.length > 0 ? ` in ${groupNames(s, ids)}` : '')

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

/** In the game, missed days to sort out or not. For me: in one of my groups at least. */
export const stillIn = (s: Snapshot, userId: string) => s.mates.some((p) => p.id === userId && !E.isOut(p.status))

/** The missed days someone still has to sort out, in any of the groups they are shown by, oldest first. */
export const owedDays = (s: Snapshot, userId: string): E.ISODate[] => [...new Set(playingIn(s, userId).flatMap((g) => owedIn(s, g, userId)))].sort()

/** Where one of those days still waits to be sorted out. */
export const owedWhere = (s: Snapshot, userId: string, date: E.ISODate): string[] => playingIn(s, userId).filter((g) => owedIn(s, g, userId).includes(date))

/**
 * What happens to the days someone owes if nothing changes before their cutoff: the skips that would pay for them, and the groups they would be out of
 * (E.settleCutoff).
 */
export function cutoffPlan(s: Snapshot, p: Profile, today: E.ISODate): { out: string[]; credits: E.OwedCredit[] } {
  const at = p.grace_deadline_date
  if (!at) return { out: [], credits: [] }
  const wallets = s.wallets.filter((w) => w.user_id === p.id)
  // The next month can begin before the cutoff: its reserved skip will be there by then.
  const ym = E.yearMonthOf(at)
  const toCome = E.isInChallenge(at) && ym > E.yearMonthOf(today) && !wallets.some((w) => w.year_month === ym) ? E.BANKED_SKIPS_PER_MONTH : 0
  const created = (id: string) => s.world.groups.find((g) => g.id === id)?.created_at ?? ''
  const groups = playingIn(s, p.id, sharedWith(s, p.id)).sort((a, b) => created(a).localeCompare(created(b)) || a.localeCompare(b))
  return E.settleCutoff(
    groups.map((id) => ({ id, owed: owedIn(s, id, p.id) })),
    (owed) =>
      E.planOwed({
        owed,
        at,
        reserved: E.bankedOn(at, p.banked_skips, wallets) + toCome + helpToCome(s, p.id, today),
        expiringLeft: (month) => wallets.find((w) => w.year_month === month)?.expiring_skips_left ?? 0,
        scheduled: heldSkips(plannedRests(s.logs, p.id), wallets, p.banked_skips, today, today),
      }),
  )
}

/** The reserved skips they get when today closes, for a friend's workout they did and nobody has marked yet. */
const helpToCome = (s: Snapshot, userId: string, today: E.ISODate): number =>
  myOpenClaims(s, userId, today)
    .filter((r) => helpWillCount(s, r))
    .reduce((n, r) => n + E.rescueBonusOf(r.request_date), 0)

/**
 * How today ends for someone if nothing changes before 4:00 AM, in the groups they are shown by. OUT: out of all of those, with nothing to pay for the days
 * they still owe. MISSED: missed wherever no friend saves it.
 */
export type Ending = 'DONE' | 'REST' | 'SKIP' | 'MISSED' | 'OUT'

/** By the rules that close the day (he_settle_player). */
export function endingOf(s: Snapshot, who: Profile, today: E.ISODate): Ending {
  const p = personIn(s, who.id) ?? who
  const tomorrow = E.addDays(today, 1)
  const log = findLogIn(s, p.id, today)
  const { out, credits } = p.grace_deadline_date === tomorrow ? cutoffPlan(s, p, today) : { out: [], credits: [] }
  const groups = playingIn(s, p.id)
  const left = groups.filter((g) => !out.includes(g))
  if (groups.length > 0 && left.length === 0) return 'OUT'
  if (log?.status === 'MISSED') return 'MISSED'
  if (E.isSettledStatus(log?.status)) return 'DONE'
  // Saved by friends in every group they stay in.
  if (left.length > 0 && left.every((g) => savedIn(s, g, p.id, today))) return 'DONE'

  // The skips as they are by then: the days they owe are paid for, and a month that begins has brought its own.
  const paid = (c: E.OwedCredit, ym: string) => c.bucket === 'EXPIRING' && E.yearMonthOf(c.missed) === ym
  const wallets: MonthOfSkips[] = s.wallets
    .filter((w) => w.user_id === p.id)
    .map((w) => ({ ...w, expiring_skips_left: w.expiring_skips_left - credits.filter((c) => paid(c, w.year_month)).length }))
  let banked = p.banked_skips + helpToCome(s, p.id, today) - credits.filter((c) => c.bucket === 'BANKED').length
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
 * How often friends do someone's day in the month of `date`, in one group, and how often they do a friend's, in all their groups together. Help that both have
 * agreed on counts from then on. Twin of he_times_saved and he_times_given.
 */
export function savesIn(s: Snapshot, userId: string, date: E.ISODate, groupId = s.groupId, except?: string): { received: number; given: number } {
  const ym = E.yearMonthOf(date)
  const isTheirs = (w: MonthlyWallet) => w.user_id === userId && w.year_month === ym
  const planned = s.rescues.filter((r) => r.status === 'OPEN' && r.accepted_at && r.savior_1_id && E.yearMonthOf(r.request_date) === ym && r.id !== except)
  return {
    received:
      (s.world.wallets.find((w) => isTheirs(w) && w.group_id === groupId)?.rescues_received ?? 0) +
      planned.filter((r) => r.target_user_id === userId && r.group_ids.includes(groupId)).length,
    given: (s.wallets.find(isTheirs)?.rescues_given ?? 0) + planned.filter((r) => r.savior_1_id === userId).length,
  }
}

const monthOf = (date: E.ISODate) => E.MONTH_NAMES[E.parseISODate(date).monthIndex]
const timesAMonth = `${E.MAX_RESCUES_PER_MONTH} times a month`

/** The groups where that day of someone's still waits, but friends have saved them as often as the month allows. */
export const usedUpIn = (s: Snapshot, userId: string, date: E.ISODate, late: boolean, except?: string): string[] =>
  bothIn(s, userId, userId === s.meId ? null : s.meId).filter(
    (g) => waitsIn(s, g, userId, date, late) && savesIn(s, userId, date, g, except).received >= E.MAX_RESCUES_PER_MONTH,
  )

/** Why no friend can do a day of this person any more (for a friend: why I can't), or null. Twin of he_require_help. */
export function whyNoMoreSaves(s: Snapshot, userId: string, date: E.ISODate, late: boolean, except?: string): string | null {
  const full = usedUpIn(s, userId, date, late, except)
  if (full.length === 0 || helpGroups(s, userId, userId === s.meId ? null : s.meId, date, late, except).length > 0) return null
  return `${userId === s.meId ? 'Friends can only save you' : `${nameOf(s, userId)} can only be saved`} ${timesAMonth}, and ${monthOf(date)} is used up${inGroups(s, full)}.`
}

/** Why I can't do a friend's day any more in the month of `date`, or null. */
export const whyNoMoreHelping = (s: Snapshot, date: E.ISODate): string | null =>
  savesIn(s, s.meId, date).given < E.MAX_RESCUES_PER_MONTH ? null : `You can only save a friend ${timesAMonth}, and ${monthOf(date)} is used up.`

/** Whether friends can still save this missed day of someone's (for a friend: whether I can): only on the day after it, and not more often than the month allows. */
export const canBeSaved = (s: Snapshot, userId: string, missed: E.ISODate, today: E.ISODate) =>
  missed === E.addDays(today, -1) && (userId === s.meId ? askableIn(s, missed, true) : helpGroups(s, userId, s.meId, missed, true)).length > 0

/** The missed day of a friend that can be saved today: yesterday's. */
export function savableDay(s: Snapshot, p: Profile, today: E.ISODate): E.ISODate | null {
  const day = E.addDays(today, -1)
  return p.id !== s.meId && owedDays(s, p.id).includes(day) ? day : null
}

/** Why I can't save this friend's missed day right now, or null when I can: rescue_missed_day's checks, said before I try. */
export function whyNotSave(s: Snapshot, p: Profile, day: E.ISODate, today: E.ISODate): string | null {
  if (bothIn(s, p.id, s.meId).length === 0) return "You're out of this group, so your help wouldn't count here."
  const noMore = whyNoMoreSaves(s, p.id, day, true) ?? whyNoMoreHelping(s, day)
  if (noMore) return noMore
  if (helpGroups(s, p.id, s.meId, day, true).length === 0) return `${p.display_name} doesn't need saving for that day any more.`
  if (E.isInChallenge(today) && !E.isWorkoutDone(findLogIn(s, s.meId, today)?.status)) return 'Finish your own workout of today first.'
  return null
}

/** What undoing a finished workout of mine takes (E.undoCost), and why it can't be done, if so: undo_workout's checks, said before I try. */
export function undoPlan(s: Snapshot, date: E.ISODate, today: E.ISODate): ReturnType<typeof E.undoCost> & { why: string | null; saved: boolean } {
  const me = personIn(s, s.meId)!
  const log = findLogIn(s, s.meId, date)
  const perfect = E.yearMonthOf(date) < E.yearMonthOf(today) && perfectMonth(s, s.meId, date, today) === 'EARNED'
  const groups = playingIn(s, s.meId)
  /** Friends had saved it in every group: it goes back to that. */
  const saved = groups.some((g) => savedIn(s, g, s.meId, date)) && !groups.some((g) => needsIn(s, g, s.meId, date))
  const plan = E.undoCost({
    date,
    today,
    firstDay: firstDayOf(me),
    saved,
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
  return { ...plan, why, saved }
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

/**
 * The live (OPEN or COMPLETED) help for someone's day, in the groups they are shown by. I can have a helper in each of mine: what waits for an answer comes
 * first, then the group on screen.
 */
export function rescuesFor(s: Snapshot, userId: string, date: E.ISODate): RescueRequest[] {
  const groups = s.scope.get(userId) ?? []
  const rank = (r: RescueRequest) => Number(r.status !== 'OPEN') * 8 + Number(!isWaiting(r)) * 4 + Number(!r.group_ids.includes(s.groupId)) * 2 + Number(!r.savior_1_id)
  return s.rescues
    .filter((r) => r.target_user_id === userId && r.request_date === date && r.status !== 'CANCELLED' && r.group_ids.some((g) => groups.includes(g)))
    .sort((a, b) => rank(a) - rank(b))
}

/** The first of them. */
export const rescueForTarget = (s: Snapshot, userId: string, date: E.ISODate): RescueRequest | undefined => rescuesFor(s, userId, date)[0]

/** Help that has to do with the group on screen: it counts for a friend there, or I am part of it. With `userId`: theirs, whoever it is with. */
function concerns(s: Snapshot, r: RescueRequest, userId?: string) {
  const here = (id: string) => r.group_ids.some((g) => s.scope.get(id)?.includes(g))
  if (userId) return r.savior_1_id === userId || (r.target_user_id === userId && here(userId))
  return isInvolved(r, s.meId) || (here(r.target_user_id) && s.profiles.some((p) => p.id === r.target_user_id))
}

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
  const gettingHelp = s.rescues.some((r) => r.target_user_id === userId && r.request_date === date && r.status === 'OPEN' && r.accepted_at)
  return gettingHelp ? 'GETTING_HELP' : null
}

/** Whether the helper of a request could do it as things stand. */
export const isHelperFree = (s: Snapshot, r: RescueRequest) => !!r.savior_1_id && stillIn(s, r.savior_1_id) && !busyOn(s, r.savior_1_id, r.request_date)

/** Offers someone said no to and can still accept: the day isn't over or done, it would still count somewhere, and the helper is still free. */
export function declinedOffers(s: Snapshot, userId: string, today: E.ISODate): RescueRequest[] {
  if (!stillIn(s, userId)) return []
  return s.rescues.filter(
    (r) =>
      r.declined_at &&
      r.target_user_id === userId &&
      r.request_date >= today &&
      !E.isSettledStatus(findLogIn(s, userId, r.request_date)?.status) &&
      isHelperFree(s, r) &&
      helpGroups(s, userId, r.savior_1_id, r.request_date, false).length > 0,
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
  if (!friend || !r.accepted_at || r.savior_1_id || whyNotHelp(s, friend, r.request_date, today)) return false
  return helpGroups(s, friend.id, s.meId, r.request_date, false).some((g) => r.group_ids.includes(g))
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

/** A friend agreed to do that day, or was asked to, in every group that still waits for it. */
function isHelpSet(s: Snapshot, userId: string, date: E.ISODate): boolean {
  const agreed = rescuesFor(s, userId, date).filter((r) => r.status === 'OPEN' && r.accepted_at)
  return agreed.length > 0 && playingIn(s, userId).every((g) => !needsIn(s, g, userId, date) || agreed.some((r) => r.group_ids.includes(g)))
}

/** BEFORE: a day from before they joined. */
export type Badge = 'CLEARED' | 'SPECIAL' | 'RESTING' | 'SAVED' | 'SOS' | 'HELP' | 'NOT_YET' | 'MISSED' | 'ELIMINATED' | 'READY' | 'BEFORE'

/** `p` as the group on screen has them (Snapshot.profiles), which for me can be another answer than all my groups together (personIn). */
export function badgeFor(s: Snapshot, p: Profile, date: E.ISODate, today: E.ISODate): Badge {
  if (p.status === 'ELIMINATED' && (!p.eliminated_date || p.eliminated_date <= date)) return 'ELIMINATED'
  const log = p === personIn(s, p.id) ? findLogIn(s, p.id, date) : logIn(s, s.groupId, p.id, date)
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
  const agreed = isHelpSet(s, p.id, date)
  if (!E.isInChallenge(date) || date > today) return agreed ? 'HELP' : 'READY'
  if (isBeforeStart(p, date)) return 'BEFORE'
  // SOS: no skip would cover the day. The ones set aside for later rest days don't.
  if (date === today && ['MISSED', 'OUT'].includes(endingOf(s, p, today))) return 'SOS'
  return agreed ? 'HELP' : 'NOT_YET'
}

/** Help a Friend: anyone else whose day isn't done yet, skips left or not, as long as nobody else is helping them in the groups they are shown by, and I am in there too. */
export function canHelp(s: Snapshot, p: Profile, date: E.ISODate, today: E.ISODate): boolean {
  if (p.id === s.meId || !['SOS', 'HELP', 'NOT_YET', 'READY'].includes(badgeFor(s, p, date, today))) return false
  if (helpingOn(s, s.meId, date).some((r) => r.target_user_id === p.id)) return true
  const shown = s.scope.get(p.id) ?? []
  return bothIn(s, p.id, s.meId).some((g) => shown.includes(g) && needsIn(s, g, p.id, date) && !helpedIn(s, g, p.id, date))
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
  const mine = helpingOn(s, s.meId, date).find((r) => r.target_user_id === p.id)
  if (canHelp(s, p, date, today)) return mine?.accepted_at ? null : (whyNoMoreSaves(s, p.id, date, false, mine?.id) ?? whyNoMoreHelping(s, date))
  const status = findLogIn(s, p.id, date)?.status
  if (E.isWorkoutDone(status)) return notThen(`${p.display_name} already did this workout.`)
  if (status === 'SKIPPED') return notThen(`${p.display_name} is resting that day.`)
  if (status === 'SAVED') return notThen(`${p.display_name} already got help for that day.`)
  if (p.status === 'ELIMINATED') return `${p.display_name} is out of ${groupNames(s, s.scope.get(p.id) ?? [])}.`
  if (bothIn(s, p.id, s.meId).length === 0) return "You're out of this group, so your help wouldn't count here."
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
