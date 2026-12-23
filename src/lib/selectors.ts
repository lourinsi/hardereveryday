import * as E from './harderEveryday'
import type { DailyLog, Profile, RescueRequest, Snapshot } from './types'

export function findLogIn(s: Snapshot, userId: string, date: E.ISODate): DailyLog | undefined {
  return s.logs.find((l) => l.user_id === userId && l.log_date === date)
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
  return E.missionForValues(log.log_date, log.mode ?? 'REGULAR', valuesOfLog(log))
}

/** "12 push-ups + 2 pull-ups" for a log, in the family it is scored in. */
export function summaryOfLog(log: DailyLog | undefined): string {
  if (!log) return ''
  return E.summarizeWorkout(missionOfLog(log).family, valuesOfLog(log))
}

export function unitsOfLog(log: DailyLog): number {
  return E.workoutUnits(missionOfLog(log).family, valuesOfLog(log))
}

export function walletOf(s: Snapshot, userId: string, date: E.ISODate): E.WalletState & { hasWallet: boolean } {
  const w = s.wallets.find((x) => x.user_id === userId && x.year_month === E.yearMonthOf(date))
  const p = s.profiles.find((x) => x.id === userId)
  return { expiringLeft: w?.expiring_skips_left ?? 0, banked: p?.banked_skips ?? 0, hasWallet: !!w }
}

/** The live (OPEN or COMPLETED) rescue for a target on a date. */
export function rescueForTarget(s: Snapshot, userId: string, date: E.ISODate): RescueRequest | undefined {
  return s.rescues.find((r) => r.target_user_id === userId && r.request_date === date && r.status !== 'CANCELLED')
}

export function rescuesOn(s: Snapshot, date: E.ISODate): RescueRequest[] {
  return s.rescues.filter((r) => r.request_date === date && r.status !== 'CANCELLED')
}

export const shareOf = (r: RescueRequest, userId: string) =>
  (r.savior_1_id === userId ? r.savior_1_share_units : 0) + (r.savior_2_id === userId ? r.savior_2_share_units : 0)

/** OPEN rescues the user has claimed that day (load still to carry). */
export function myOpenClaims(s: Snapshot, userId: string, date: E.ISODate): RescueRequest[] {
  return s.rescues.filter(
    (r) => r.request_date === date && r.status === 'OPEN' && (r.savior_1_id === userId || r.savior_2_id === userId),
  )
}

export function reservedUnitsOf(s: Snapshot, userId: string, date: E.ISODate): number {
  return myOpenClaims(s, userId, date).reduce((sum, r) => sum + shareOf(r, userId), 0)
}

export type Badge = 'CLEARED' | 'SPECIAL' | 'RESTING' | 'SAVED' | 'SOS' | 'NOT_YET' | 'MISSED' | 'ELIMINATED' | 'READY'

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
  if (!E.isInChallenge(date) || date > today) return 'READY'
  const open = rescueForTarget(s, p.id, date)
  if (open?.status === 'OPEN') return 'SOS'
  if (date === today && !E.canAffordSkip(date, walletOf(s, p.id, date))) return 'SOS'
  return 'NOT_YET'
}

export const isDoneBadge = (b: Badge) => b === 'CLEARED' || b === 'SPECIAL' || b === 'RESTING' || b === 'SAVED'

export function doneCount(s: Snapshot, date: E.ISODate, today: E.ISODate) {
  const members = s.profiles.filter((p) => p.status === 'ACTIVE' || (p.eliminated_date ?? '9999') > date)
  return { done: members.filter((p) => isDoneBadge(badgeFor(s, p, date, today))).length, total: members.length }
}

/** Friends first in a stable order, me excluded. */
export const friendsOf = (s: Snapshot) => s.profiles.filter((p) => p.id !== s.meId)

export const nameOf = (s: Snapshot, id: string | null | undefined, meLabel = 'You') => {
  if (!id) return '—'
  if (id === s.meId) return meLabel
  return s.profiles.find((p) => p.id === id)?.display_name ?? 'Friend'
}
