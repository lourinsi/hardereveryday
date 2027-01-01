import type { DemoDB } from './demoRules.ts'
import * as E from './harderEveryday.ts'
import { firstDayOf, myLogIn, personalSpace, scopeToGroup, summaryOfLog, valuesOfLog, walletOf } from './selectors.ts'
import {
  OfflineError,
  type Backend,
  type DailyLog,
  type GuestHistoryEntry,
  type World,
} from './types.ts'

export interface GuestWorkoutImport {
  date: E.ISODate
  type: E.DayType
  mode: E.DayMode
  values: E.WorkoutValues
  markFinished: boolean
  clearSkipFirst: boolean
  note: string | null
}

export interface GuestImportPreviewItem {
  key: string
  icon: string
  label: string
  detail: string
}

export interface GuestImportPlan {
  groupId: string
  isPersonal: boolean
  dayPlan: E.DayPlan | null
  pastLogs: GuestHistoryEntry[]
  dayTypes: { date: E.ISODate; type: E.DayType }[]
  plannedWorkouts: GuestWorkoutImport[]
  openWorkouts: GuestWorkoutImport[]
  openRest: E.ISODate | null
  plannedSkips: E.ISODate[]
  comments: { date: E.ISODate; text: string }[]
  preview: GuestImportPreviewItem[]
  transferableCount: number
  hasFinishedWorkout: boolean
  conflicts: number
  unimportablePastCount: number
  canClearGuestAfter: boolean
}

export interface GuestImportResult {
  saved: number
  skipped: number
  pastNeedsSchemaUpdate: boolean
}

const hasWorkout = (log: DailyLog | undefined) => !!log && E.workoutUnits(valuesOfLog(log)) > 0

/** True when a guest day contains real user activity rather than an automatic catch-up row. */
export function isMeaningfulGuestLog(log: DailyLog, guestPlan: E.DayPlan): boolean {
  if (hasWorkout(log)) return true
  if (log.status === 'CLEARED' || log.status === 'SPECIAL_CLEARED') return true
  if (log.status === 'SKIPPED' && log.resolved_via !== 'auto_skip') return true
  if (log.status === 'PENDING' && log.skip_planned) return true
  if (log.comment?.trim()) return true
  if (log.status === 'PENDING' && log.day_type !== E.planDayType(guestPlan, log.log_date)) return true
  return false
}

/** True when local guest storage has at least one meaningful log to offer saving. */
export function hasGuestProgress(db: DemoDB | null): boolean {
  if (!db || db.accounts.length === 0) return false
  const plan = db.accounts[0].day_plan
  return db.logs.some((l) => isMeaningfulGuestLog(l, plan))
}

/** Stable signature of the guest's meaningful progress, so dismissing remembers this exact snapshot. */
export function guestFingerprint(db: DemoDB): string {
  const plan = db.accounts[0]?.day_plan ?? 'STRENGTH'
  const rows = db.logs
    .filter((l) => isMeaningfulGuestLog(l, plan))
    .sort((a, b) => a.log_date.localeCompare(b.log_date))
    .map((l) => [
      l.log_date,
      l.day_type,
      l.mode,
      l.status,
      l.resolved_via,
      l.skip_planned ? 1 : 0,
      l.pushups,
      l.pullups,
      l.squats,
      l.distance_km,
      l.plank_seconds,
      l.jumps,
      l.comment?.trim() ?? '',
      l.grace_note?.trim() ?? '',
      l.note?.trim() ?? '',
    ])
  return JSON.stringify([plan, rows])
}

const isAccountLogTouched = (l: DailyLog) => l.status !== 'PENDING' || hasWorkout(l) || l.skip_planned || !!l.comment?.trim()

const formatDay = (iso: E.ISODate, today: E.ISODate) => (iso === today ? `Today (${E.formatShortDate(iso)})` : E.formatShortDate(iso))

/**
 * Work out what guest progress can be saved to `targetGroupId` without overwriting existing account days.
 * Past settled workouts only go into the solo "Just me" space and never into a friend group.
 */
export function planGuestImport(db: DemoDB, world: World, targetGroupId: string, nowMs: number = Date.now()): GuestImportPlan {
  const today = E.getEffectiveToday(nowMs)
  const personal = personalSpace(world)
  const isPersonal = personal?.id === targetGroupId
  const guestPlan = db.accounts[0]?.day_plan ?? 'STRENGTH'
  const account = world.accounts.find((a) => a.id === world.meId)
  const snapshot = scopeToGroup(world, targetGroupId)
  const meInTarget = snapshot.profiles.find((p) => p.id === world.meId)
  const targetOut = E.isOut(meInTarget?.status)
  const accountHasLogs = world.logs.some((l) => l.user_id === world.meId && isAccountLogTouched(l))

  // Real friend-group player rows (used to make sure past guest logs never overlap any friend group).
  const personalId = personal?.id
  const friendGroupPlayers = world.players.filter((p) => p.user_id === world.meId && p.group_id !== personalId)
  const overlapsFriendGroup = (date: E.ISODate) => friendGroupPlayers.some((p) => firstDayOf(p) <= date)

  const dayPlan: E.DayPlan | null = guestPlan === 'ALTERNATE' && account?.day_plan === 'STRENGTH' && !accountHasLogs ? 'ALTERNATE' : null
  const effectivePlan = dayPlan ?? account?.day_plan ?? 'STRENGTH'

  const pastLogs: GuestHistoryEntry[] = []
  const dayTypes: { date: E.ISODate; type: E.DayType }[] = []
  const plannedWorkouts: GuestWorkoutImport[] = []
  const openWorkouts: GuestWorkoutImport[] = []
  let openRest: E.ISODate | null = null
  const plannedSkips: E.ISODate[] = []
  const comments: { date: E.ISODate; text: string }[] = []
  const preview: GuestImportPreviewItem[] = []
  let conflicts = 0
  let unimportablePastCount = 0

  const logs = [...db.logs].filter((l) => isMeaningfulGuestLog(l, guestPlan)).sort((a, b) => a.log_date.localeCompare(b.log_date))

  for (const gLog of logs) {
    const date = gLog.log_date
    const aLog = myLogIn(world, targetGroupId, date)
    const aSettled = !!aLog && aLog.status !== 'PENDING'
    const aHasWorkout = hasWorkout(aLog)
    const gValues = valuesOfLog(gLog)
    const gHasWorkout = hasWorkout(gLog)
    const gComment = gLog.comment?.trim() ?? ''
    let addedForDay = false

    if (E.isOpenDay(date, nowMs)) {
      if (gLog.status === 'CLEARED' || gLog.status === 'SPECIAL_CLEARED') {
        if (!aSettled) {
          const mode: E.DayMode = gLog.mode === 'SPECIAL_EVENT' && !targetOut ? 'SPECIAL_EVENT' : 'REGULAR'
          const values = E.sanitizeWorkout(E.missionFor(date, gLog.day_type, mode), gValues)
          openWorkouts.push({
            date,
            type: gLog.day_type,
            mode,
            values,
            markFinished: true,
            clearSkipFirst: !!aLog?.skip_planned,
            note: gLog.note,
          })
          preview.push({
            key: `open:${date}`,
            icon: mode === 'SPECIAL_EVENT' ? '🌟' : '✅',
            label: formatDay(date, today),
            detail: summaryOfLog(gLog) || 'Finished workout',
          })
          addedForDay = true
        } else {
          conflicts++
        }
      } else if (gLog.status === 'SKIPPED' && gLog.resolved_via !== 'auto_skip' && date === today) {
        if (!aSettled && !targetOut && E.canAffordSkip(date, walletOf(snapshot, world.meId, date))) {
          openRest = date
          preview.push({ key: `rest:${date}`, icon: '😴', label: formatDay(date, today), detail: 'Rest day' })
          addedForDay = true
        } else if (aSettled) {
          conflicts++
        }
      } else if (gLog.status === 'PENDING') {
        if (gHasWorkout) {
          if (!aSettled && !aHasWorkout) {
            const mode: E.DayMode = gLog.mode === 'SPECIAL_EVENT' && !targetOut ? 'SPECIAL_EVENT' : 'REGULAR'
            const values = E.sanitizeWorkout(E.missionFor(date, gLog.day_type, mode), gValues)
            openWorkouts.push({
              date,
              type: gLog.day_type,
              mode,
              values,
              markFinished: false,
              clearSkipFirst: false,
              note: gLog.note,
            })
            preview.push({
              key: `draft:${date}`,
              icon: '📝',
              label: formatDay(date, today),
              detail: `${summaryOfLog(gLog)} (in progress)`,
            })
            addedForDay = true
          } else {
            conflicts++
          }
        } else if (gLog.skip_planned && !targetOut) {
          if (!aSettled && !aHasWorkout && !aLog?.skip_planned) {
            plannedSkips.push(date)
            preview.push({ key: `skip:${date}`, icon: '😴', label: formatDay(date, today), detail: 'Scheduled rest' })
            addedForDay = true
          }
        } else if (gLog.day_type !== E.planDayType(effectivePlan, date)) {
          const currentType = aLog?.day_type ?? E.planDayType(effectivePlan, date)
          if (!aSettled && !aHasWorkout && currentType !== gLog.day_type) {
            dayTypes.push({ date, type: gLog.day_type })
            preview.push({
              key: `type:${date}`,
              icon: gLog.day_type === 'CARDIO_CORE' ? '🏃' : '💪',
              label: formatDay(date, today),
              detail: gLog.day_type === 'CARDIO_CORE' ? 'Cardio day' : 'Strength day',
            })
            addedForDay = true
          }
        }
      }
    } else if (date > today) {
      if (gLog.status === 'PENDING') {
        if (gHasWorkout) {
          if (!aSettled && !aHasWorkout) {
            const mode: E.DayMode = gLog.mode === 'SPECIAL_EVENT' && !targetOut ? 'SPECIAL_EVENT' : 'REGULAR'
            const values = E.sanitizeWorkout(E.missionFor(date, gLog.day_type, mode), gValues)
            plannedWorkouts.push({
              date,
              type: gLog.day_type,
              mode,
              values,
              markFinished: false,
              clearSkipFirst: false,
              note: gLog.note,
            })
            preview.push({
              key: `plan:${date}`,
              icon: '📅',
              label: formatDay(date, today),
              detail: `${summaryOfLog(gLog)} (planned)`,
            })
            addedForDay = true
          } else {
            conflicts++
          }
        }
        if (gLog.skip_planned && !targetOut && !aSettled && !aLog?.skip_planned) {
          plannedSkips.push(date)
          if (!addedForDay) {
            preview.push({ key: `skip:${date}`, icon: '😴', label: formatDay(date, today), detail: 'Scheduled rest' })
            addedForDay = true
          }
        }
        if (!gHasWorkout && gLog.day_type !== E.planDayType(effectivePlan, date)) {
          const currentType = aLog?.day_type ?? E.planDayType(effectivePlan, date)
          if (!aSettled && !aHasWorkout && currentType !== gLog.day_type) {
            dayTypes.push({ date, type: gLog.day_type })
            if (!addedForDay) {
              preview.push({
                key: `type:${date}`,
                icon: gLog.day_type === 'CARDIO_CORE' ? '🏃' : '💪',
                label: formatDay(date, today),
                detail: gLog.day_type === 'CARDIO_CORE' ? 'Cardio day' : 'Strength day',
              })
              addedForDay = true
            }
          }
        }
      }
    } else if (date < today) {
      const pastSettled = gLog.status === 'CLEARED' || gLog.status === 'SPECIAL_CLEARED' || (gLog.status === 'SKIPPED' && gLog.resolved_via !== 'auto_skip')
      if (pastSettled) {
        if (isPersonal && !overlapsFriendGroup(date)) {
          if (!aSettled && !aHasWorkout && !aLog?.skip_planned) {
            pastLogs.push({
              log_date: date,
              day_type: gLog.day_type,
              mode: gLog.mode,
              status: gLog.status as 'CLEARED' | 'SPECIAL_CLEARED' | 'SKIPPED',
              resolved_via: gLog.resolved_via,
              pullups: gLog.pullups,
              pushups: gLog.pushups,
              squats: gLog.squats,
              distance_km: gLog.distance_km,
              plank_seconds: gLog.plank_seconds,
              jumps: gLog.jumps,
              expiring_skips_used: gLog.expiring_skips_used,
              banked_skips_used: gLog.banked_skips_used,
              note: gLog.note,
              grace_note: gLog.grace_note,
              comment: gComment || null,
            })
            preview.push({
              key: `past:${date}`,
              icon: gLog.status === 'SPECIAL_CLEARED' ? '🌟' : gLog.status === 'SKIPPED' ? '😴' : '✅',
              label: formatDay(date, today),
              detail:
                gLog.status === 'SKIPPED'
                  ? 'Rest day'
                  : summaryOfLog(gLog) || (gLog.resolved_via === 'grace_self' ? 'Logged late' : 'Finished workout'),
            })
            addedForDay = true
          } else {
            conflicts++
          }
        } else {
          unimportablePastCount++
        }
      }
    }

    const addedToPast = pastLogs.length > 0 && pastLogs[pastLogs.length - 1].log_date === date
    if (gComment && !aLog?.comment?.trim() && !addedToPast) {
      comments.push({ date, text: gComment })
      if (!addedForDay) {
        preview.push({ key: `comment:${date}`, icon: '💬', label: formatDay(date, today), detail: 'Day note' })
      }
    }
  }

  if (dayPlan && preview.length > 0) {
    preview.push({ key: 'plan:alternate', icon: '🔁', label: 'Workout plan', detail: 'Push-ups, then a run' })
  }

  const transferableCount =
    pastLogs.length +
    dayTypes.length +
    plannedWorkouts.length +
    openWorkouts.length +
    (openRest ? 1 : 0) +
    plannedSkips.length +
    comments.length
  const hasFinishedWorkout =
    openWorkouts.some((w) => w.markFinished) || pastLogs.some((p) => p.status === 'CLEARED' || p.status === 'SPECIAL_CLEARED')

  return {
    groupId: targetGroupId,
    isPersonal,
    dayPlan: transferableCount > 0 ? dayPlan : null,
    pastLogs,
    dayTypes,
    plannedWorkouts,
    openWorkouts,
    openRest,
    plannedSkips,
    comments,
    preview,
    transferableCount,
    hasFinishedWorkout,
    conflicts,
    unimportablePastCount,
    canClearGuestAfter: unimportablePastCount === 0,
  }
}

const isSchemaMissing = (err: unknown) => err instanceof Error && /schema\.sql|PGRST202/i.test(err.message)

/** Execute a transfer plan against the signed-in backend. Re-throws OfflineError so the user can retry. */
export async function executeGuestImport(backend: Backend, plan: GuestImportPlan): Promise<GuestImportResult> {
  let saved = 0
  let skipped = 0
  let pastNeedsSchemaUpdate = false

  const step = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      saved++
    } catch (err) {
      if (err instanceof OfflineError) throw err
      skipped++
    }
  }

  if (plan.dayPlan) {
    await step(() => backend.setDayPlan(plan.dayPlan!))
  }

  if (plan.pastLogs.length > 0) {
    try {
      const res = await backend.importGuestHistory(plan.pastLogs)
      saved += res.imported
      skipped += res.skipped
    } catch (err) {
      if (err instanceof OfflineError) throw err
      if (isSchemaMissing(err)) {
        pastNeedsSchemaUpdate = true
        for (const p of plan.pastLogs) {
          if (p.comment) await step(() => backend.setDayComment(plan.groupId, p.log_date, p.comment!))
        }
      } else {
        throw err
      }
    }
  }

  for (const item of plan.dayTypes) {
    await step(() => backend.setDayType(plan.groupId, item.date, item.type))
  }

  for (const item of plan.plannedWorkouts) {
    await step(() =>
      backend.logWorkout({
        groupId: plan.groupId,
        date: item.date,
        type: item.type,
        mode: item.mode,
        values: item.values,
        note: item.note,
        markFinished: false,
      }),
    )
  }

  for (const item of plan.openWorkouts) {
    await step(async () => {
      if (item.markFinished && item.clearSkipFirst) await backend.setSkipPlanned(plan.groupId, item.date, false)
      await backend.logWorkout({
        groupId: plan.groupId,
        date: item.date,
        type: item.type,
        mode: item.mode,
        values: item.values,
        note: item.note,
        markFinished: item.markFinished,
      })
    })
  }

  if (plan.openRest) {
    const restDate = plan.openRest
    await step(() => backend.spendSkip(plan.groupId, restDate))
  }

  for (const date of plan.plannedSkips) {
    await step(() => backend.setSkipPlanned(plan.groupId, date, true))
  }

  for (const item of plan.comments) {
    await step(() => backend.setDayComment(plan.groupId, item.date, item.text))
  }

  return { saved, skipped, pastNeedsSchemaUpdate }
}
