import * as E from './harderEveryday.ts'
import * as R from './demoRules.ts'
import { BackendError, type ActionResult, type LogWorkoutInput, type ProfilePatch } from './types.ts'

/** The guest and demo play by the same rules. Each supplies its own clock and atomic edits. */
export abstract class LocalBackend {
  protected abstract readonly meId: string
  protected abstract mutate<T>(fn: (db: R.DemoDB) => T): Promise<T>
  abstract now(): number

  getToday() {
    return E.getEffectiveToday(this.now())
  }

  protected assertToday(date: E.ISODate) {
    const today = this.getToday()
    if (!E.isInChallenge(today)) throw new BackendError('Pick a day in the 2027 challenge')
    if (date !== today) throw new BackendError(`You can only log today (${E.formatShortDate(today)})`)
  }

  protected assertOpen(date: E.ISODate) {
    if (!E.isOpenDay(date, this.now())) this.assertToday(date)
  }

  protected assertPlanDate(date: E.ISODate) {
    if (!E.isInChallenge(date) || date < this.getToday()) throw new BackendError('Pick today or a later challenge day')
  }

  /** Today, a later day, or one from before I joined. */
  private assertWorkoutDate(db: R.DemoDB, groupId: string, date: E.ISODate) {
    if (!R.canCatchUp(db, groupId, this.meId, date)) this.assertPlanDate(date)
  }

  logWorkout(input: LogWorkoutInput): Promise<ActionResult> {
    return this.mutate((db) => {
      // A finished day can be changed at any time.
      if (!E.isWorkoutDone(R.findLog(db, input.groupId, this.meId, input.date)?.status)) this.assertWorkoutDate(db, input.groupId, input.date)
      return R.logWorkout(db, this.meId, input)
    })
  }

  undoWorkout(groupId: string, date: E.ISODate) {
    return this.mutate((db) => R.undoWorkout(db, groupId, this.meId, date))
  }

  spendSkip(groupId: string, date: E.ISODate) {
    return this.mutate((db) => {
      this.assertToday(date)
      return R.takeRest(db, groupId, this.meId, date)
    })
  }

  setSkipPlanned(groupId: string, date: E.ISODate, planned: boolean) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      R.setSkipPlanned(db, groupId, this.meId, date, planned)
    })
  }

  setDayType(groupId: string, date: E.ISODate, type: E.DayType) {
    return this.mutate((db) => {
      this.assertWorkoutDate(db, groupId, date)
      R.setDayType(db, groupId, this.meId, date, type)
    })
  }

  setDayPlan(plan: E.DayPlan) {
    return this.mutate((db) => R.setDayPlan(db, this.meId, plan))
  }

  setVideoPosted(groupId: string, date: E.ISODate, posted: boolean) {
    return this.mutate((db) => R.setVideoPosted(db, groupId, this.meId, date, posted))
  }

  selfClearGraceDay(groupId: string, date: E.ISODate, note: string) {
    return this.mutate((db) => R.selfClearGraceDay(db, groupId, this.meId, date, note))
  }

  keepAutoSkip(groupId: string, date: E.ISODate) {
    return this.mutate((db) => R.keepAutoSkip(db, groupId, this.meId, date))
  }

  payMissedDay(groupId: string, date: E.ISODate, cancel: readonly E.ISODate[]) {
    return this.mutate((db) => R.payMissedDay(db, groupId, this.meId, date, cancel))
  }

  setDayComment(groupId: string, date: E.ISODate, text: string) {
    return this.mutate((db) => R.setDayComment(db, groupId, this.meId, date, text))
  }

  markNotificationsRead(upToId: number) {
    return this.mutate((db) => R.markNotificationsRead(db, this.meId, upToId))
  }

  updateProfile(patch: ProfilePatch) {
    return this.mutate((db) => {
      const me = R.accountOf(db, this.meId)
      if (patch.display_name !== undefined) {
        const name = patch.display_name.trim().slice(0, 40)
        if (!name) throw new BackendError('Name cannot be empty')
        me.display_name = name
      }
      if (patch.avatar_emoji) me.avatar_emoji = patch.avatar_emoji
      if (patch.avatar_color) me.avatar_color = patch.avatar_color
    })
  }
}
