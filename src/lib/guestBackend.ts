import * as E from './harderEveryday.ts'
import * as R from './demoRules.ts'
import { LocalBackend } from './localBackend.ts'
import { firstDayOf, newPlayer } from './selectors.ts'
import { BackendError, NOTIFICATION_ROWS, type Backend, type DailyLog, type World } from './types.ts'

// One solo challenge, at most 365 daily logs. Keep the logs, skips and ledger in one atomic write.
const STORAGE_KEY = `he.guest.${E.CHALLENGE_YEAR}.v1`
const ME = 'guest'
const SPACE = 'guest-solo'

function start(now: number): R.DemoDB {
  const at = new Date(now).toISOString()
  return {
    accounts: [
      {
        id: ME,
        display_name: 'Guest',
        avatar_emoji: '🐶',
        avatar_color: '#FFE27A',
        role: 'member',
        day_plan: 'STRENGTH',
        email_sections: [],
        created_at: at,
      },
    ],
    groups: [{ id: SPACE, name: 'Just me', emoji: '🙂', invite_code: '', created_by: ME, created_at: at, personal_of: ME }],
    groupMembers: [{ group_id: SPACE, user_id: ME, role: 'owner', joined_at: at }],
    players: [newPlayer(SPACE, ME, at)],
    wallets: [],
    logs: [],
    rescues: [],
    transactions: [],
    standings: [],
    notifications: [],
    openedOn: E.getEffectiveToday(now),
    simulatedThrough: null,
    now,
    nextTxId: 1,
    nextNotificationId: 1,
  }
}

const mine = (row: { group_id: string; user_id: string }) => row.group_id === SPACE && row.user_id === ME

function validLog(log: DailyLog) {
  return (
    mine(log) &&
    E.isValidISODate(log.log_date) && E.isInChallenge(log.log_date) &&
    (log.day_type === 'STRENGTH' || log.day_type === 'CARDIO_CORE') &&
    (log.mode === 'REGULAR' || log.mode === 'SPECIAL_EVENT') &&
    ['PENDING', 'CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'MISSED'].includes(log.status) &&
    [log.pushups, log.pullups, log.squats, log.distance_km, log.plank_seconds, log.jumps].every(Number.isFinite) &&
    (log.comment === null || typeof log.comment === 'string')
  )
}

/** Reject an unreadable or unrelated save before it reaches the UI or a new write can replace it. */
function restore(raw: string): R.DemoDB {
  const db: R.DemoDB = JSON.parse(raw)
  const [account] = db.accounts
  const [player] = db.players
  // A save from before each group had its own in or out. "Just me" has neither.
  db.standings ??= []
  if (
    !Number.isFinite(db.now) || !Number.isFinite(new Date(db.now).getTime()) ||
    db.accounts.length !== 1 || account.id !== ME || typeof account.display_name !== 'string' ||
    typeof account.avatar_emoji !== 'string' || !/^#[0-9a-f]{6}$/i.test(account.avatar_color) ||
    db.groups.length !== 1 || db.groups[0].id !== SPACE || db.groups[0].personal_of !== ME ||
    db.groupMembers.length !== 1 || !mine(db.groupMembers[0]) ||
    db.players.length !== 1 || !mine(player) || !Number.isFinite(Date.parse(player.joined_at)) ||
    !E.isValidISODate(player.settled_through) || player.settled_through < E.addDays(E.CHALLENGE_START, -1) ||
    db.rescues.length !== 0 || db.logs.length > 365 || !db.logs.every(validLog) ||
    !db.wallets.every(mine) || !db.transactions.every(mine) || !db.notifications.every(mine)
  ) {
    throw new BackendError('Unreadable guest history')
  }
  player.counts_from ??= firstDayOf(player)
  return db
}

const accountOnly = () => Promise.reject(new BackendError('Sign in to use this feature'))

export class GuestBackend extends LocalBackend implements Backend {
  readonly mode = 'guest'
  protected readonly meId = ME
  private db?: R.DemoDB
  private raw?: string
  private temporary = false

  now() {
    return Date.now()
  }

  /** Read existing guest progress without creating or writing a save. */
  peek(): R.DemoDB | null {
    if (!this.temporary) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw === null) {
          this.db = undefined
          this.raw = undefined
          return null
        }
        if (raw !== this.raw) {
          this.db = restore(raw)
          this.raw = raw
        }
      } catch {
        return this.db ? structuredClone(this.db) : null
      }
    }
    return this.db ? structuredClone(this.db) : null
  }

  /** Remove local guest progress once it has been saved to an account. */
  clear() {
    this.db = undefined
    this.raw = undefined
    this.temporary = false
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* ignore */
    }
  }

  private save(db: R.DemoDB) {
    this.db = db
    if (this.temporary) return
    try {
      const raw = JSON.stringify(db)
      localStorage.setItem(STORAGE_KEY, raw)
      this.raw = raw
    } catch {
      // Quota or privacy settings. Keep this edit and later ones available for export in this tab.
      this.temporary = true
    }
  }

  /** Read the latest revision before editing, including changes from other tabs. */
  private current(): R.DemoDB {
    const now = this.now()
    if (!this.temporary) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw !== this.raw) {
          this.db = raw === null ? undefined : restore(raw)
          this.raw = raw ?? undefined
        }
      } catch {
        this.temporary = true
      }
    }
    if (this.db && R.todayIn(this.db) === E.getEffectiveToday(now)) return this.db
    const db = this.db ? structuredClone(this.db) : start(now)
    db.now = now
    R.catchUp(db)
    this.save(db)
    return db
  }

  protected async mutate<T>(fn: (db: R.DemoDB) => T): Promise<T> {
    const current = this.current()
    // Reuse the serialized snapshot for copy-on-write, especially once it contains months of logs.
    const draft: R.DemoDB = this.raw && !this.temporary ? JSON.parse(this.raw) : structuredClone(current)
    draft.now = this.now()
    const result = fn(draft)
    this.save(draft)
    return result
  }

  async load(): Promise<World> {
    const db = this.current()
    return {
      meId: ME,
      guestTemporary: this.temporary,
      accounts: db.accounts,
      groups: db.groups,
      groupMembers: db.groupMembers,
      players: db.players,
      wallets: db.wallets,
      logs: db.logs,
      rescues: [],
      transactions: db.transactions,
      notifications: db.notifications.slice(-NOTIFICATION_ROWS).reverse(),
      videos: [],
      pushKey: null,
      emails: null,
      months: null,
      results: null,
    }
  }

  async exportAll() {
    return structuredClone(this.current())
  }

  subscribe(onChange: () => void) {
    const refresh = (event: StorageEvent) => {
      if (!this.temporary && (event.key === STORAGE_KEY || event.key === null)) onChange()
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }

  async closeOverdueDays() {
    this.current()
  }

  // Guest data never goes through the account client, even if called outside the normal UI.
  askToSave = accountOnly
  requestRescue = accountOnly
  offerHelp = accountOnly
  answerHelp = accountOnly
  cancelRescue = accountOnly
  completeRescueSolo = accountOnly
  rescueMissedDay = accountOnly
  confirmThankYou = accountOnly
  savePushSubscription = accountOnly
  removePushSubscription = accountOnly
  setEmailSections = accountOnly
  eliminateMember = accountOnly
  reinstateMember = accountOnly
  createGroup = accountOnly
  joinGroup = accountOnly
  leaveGroup = accountOnly
  renameGroup = accountOnly
  regenerateInviteCode = accountOnly
  removeGroupMember = accountOnly
  importGuestHistory = accountOnly
  signOut = accountOnly
}

// Reads storage only when mounted or peeked. Keeps temporary workouts across sign-in and sign-out in this tab.
export const guestBackend = new GuestBackend()
