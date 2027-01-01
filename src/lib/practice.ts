import * as E from './harderEveryday'
import { newLog, sameGameAs, walletOf, workoutPatch } from './selectors'
import { BackendError, type Backend, type DailyLog, type Snapshot, type World } from './types'

/**
 * Practice, during the guided tour: what someone tries out shows on the real pages, on top of what is loaded, and is gone
 * when the tour moves on. None of it reaches the server, or the demo's data. My days, by date.
 */
export type Practice = Readonly<Record<E.ISODate, Partial<DailyLog>>>

/** Not finished (any more). */
export const UNFINISHED: Partial<DailyLog> = { status: 'PENDING', resolved_via: null, finished_at: null, video_posted: false }

/** A day as if nothing had happened on it yet, whatever is really on it. */
export const UNTOUCHED: Partial<DailyLog> = {
  ...UNFINISHED,
  mode: 'REGULAR',
  skip_planned: false,
  pushups: 0,
  pullups: 0,
  squats: 0,
  distance_km: 0,
  plank_seconds: 0,
  jumps: 0,
  note: null,
  grace_note: null,
  pulled_for: null,
  expiring_skips_used: 0,
  banked_skips_used: 0,
  rescue_carry_units: 0,
}

export function withPractice(w: World, groupId: string, practice: Practice): World {
  const same = sameGameAs(w, groupId)
  const mine = (l: DailyLog) => l.user_id === w.meId && same.includes(l.group_id)
  const plan = w.accounts.find((a) => a.id === w.meId)?.day_plan
  const dates = Object.keys(practice)
  if (dates.length === 0) return w
  const practised = same.flatMap((g) =>
    dates.map((date) => ({
      ...(w.logs.find((l) => l.user_id === w.meId && l.group_id === g && l.log_date === date) ?? newLog(g, w.meId, date, E.planDayType(plan, date))),
      ...practice[date],
    })),
  )
  return { ...w, logs: [...w.logs.filter((l) => !(mine(l) && practice[l.log_date])), ...practised] }
}

/** Stands in for the backend meanwhile: what the tour lets people try only changes the screen (`edit`), and the rest is refused. */
export function practiceBackend(backend: Backend, read: () => Snapshot | null, edit: (date: E.ISODate, patch: Partial<DailyLog>) => void): Backend {
  const own: Partial<Backend> = {
    async logWorkout({ date, type, mode, values, markFinished }) {
      const special = mode === 'SPECIAL_EVENT'
      const status = !markFinished ? 'PENDING' : special ? 'SPECIAL_CLEARED' : 'CLEARED'
      edit(date, {
        ...workoutPatch(E.missionFor(date, type, mode), values),
        ...(markFinished && { status, resolved_via: 'normal', finished_at: new Date().toISOString() }),
      })
      return { status, specialBonus: markFinished && special ? E.SPECIAL_EVENT_BONUS : undefined }
    },
    async undoWorkout(_groupId, date) {
      edit(date, UNFINISHED)
      return { expiring: 0, reserved: 0, takenBack: 0 }
    },
    async setVideoPosted(_groupId, date, posted) {
      edit(date, { video_posted: posted })
    },
    async spendSkip(_groupId, date) {
      const s = read()
      const plan = s && E.planSkipSpend(E.skipCostOf(date), walletOf(s, s.meId, date))
      if (!plan?.affordable) throw new BackendError('No skips left')
      edit(date, { status: 'SKIPPED', resolved_via: 'skip', expiring_skips_used: plan.fromExpiring, banked_skips_used: plan.fromBanked })
      return { status: 'SKIPPED', message: `Rest day! −${plan.cost} skip${plan.cost > 1 ? 's' : ''}` }
    },
    async requestRescue() {
      return 'practice'
    },
    async offerHelp(targetUserId, date, groupId) {
      return {
        id: 'practice',
        group_id: groupId,
        group_ids: [groupId],
        request_date: date,
        target_user_id: targetUserId,
        status: 'OPEN',
        savior_1_id: read()?.meId ?? null,
        savior_1_share_units: 0,
        fb_story_posted: false,
        ig_story_posted: false,
        created_at: new Date().toISOString(),
        accepted_at: null,
        declined_at: null,
        late: false,
        completed_at: null,
      }
    },
  }
  return new Proxy(backend, {
    get(target, key) {
      if (key in own) return own[key as keyof Backend]
      const value: unknown = Reflect.get(target, key, target)
      if (typeof value !== 'function') return value
      // The bell renews this device's phone notifications by itself: no part of the game.
      if (key === 'savePushSubscription') return value.bind(target)
      return () => Promise.reject(new BackendError('That works once the tour is over'))
    },
  })
}
