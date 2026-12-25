import type {
  DayMode,
  DayType,
  ISODate,
  LogStatus,
  MemberStatus,
  RescueMode,
  RescueStatus,
  SkipBucket,
  WorkoutValues,
} from './harderEveryday'

/** How many friend groups one person can be in. Twin of he_max_groups() in supabase/schema.sql. */
export const MAX_GROUPS = 2

/** Row shapes mirror supabase/schema.sql exactly (snake_case). Reserved skips are stored as "banked". */
export interface Account {
  id: string
  display_name: string
  avatar_emoji: string
  avatar_color: string
  role: 'member' | 'admin'
  created_at: string
}

/** One person's game in one group. Kept when they leave, so joining again brings back the same skips and status. */
export interface GroupPlayer {
  group_id: string
  user_id: string
  status: MemberStatus
  eliminated_date: ISODate | null
  eliminated_reason: string | null
  banked_skips: number
  joined_at: string
}

/** A person as the group on screen sees them: their account plus their game in that group. */
export type Profile = Account & Omit<GroupPlayer, 'group_id' | 'user_id'>

export interface MonthlyWallet {
  group_id: string
  user_id: string
  year_month: string
  expiring_skips_left: number
  banked_granted: boolean
  created_at: string
}

export interface DailyLog {
  group_id: string
  user_id: string
  log_date: ISODate
  /** True DOY parity of the date (never changes with the mode). */
  day_type: DayType
  mode: DayMode
  /** Targets of the chosen mode (computed server-side from the date): push-ups, else 0. */
  target_pushups: number
  /** Targets of the chosen mode: tenths of a km, else 0. */
  target_tenths: number
  status: LogStatus
  skip_planned: boolean
  pullups: number
  pushups: number
  squats: number
  distance_km: number
  plank_seconds: number
  jumps: number
  video_posted: boolean
  note: string | null
  missed_video_reason: string | null
  expiring_skips_used: number
  banked_skips_used: number
  /** Load already committed to carrying friends (Save a Friend). */
  rescue_carry_units: number
  finished_at: string | null
  updated_at: string
}

/** A friend group. Each one is its own game: its own workouts, skips, rescues and eliminations. */
export interface Group {
  id: string
  name: string
  emoji: string
  invite_code: string
  created_by: string | null
  created_at: string
  /** Set on the private "Just me" space of that person, which is played while they are in no friend group. */
  personal_of: string | null
}

export interface GroupMember {
  group_id: string
  user_id: string
  role: 'owner' | 'member'
  joined_at: string
}

export interface RescueRequest {
  id: string
  /** The group the SOS was posted in. It only settles the day there. */
  group_id: string
  request_date: ISODate
  target_user_id: string
  mode: RescueMode
  status: RescueStatus
  savior_1_id: string | null
  savior_1_share_units: number
  savior_2_id: string | null
  savior_2_share_units: number
  skip_recipient_id: string | null
  fb_story_posted: boolean
  ig_story_posted: boolean
  created_at: string
  completed_at: string | null
}

export interface SkipTransaction {
  id: number
  group_id: string
  user_id: string
  log_date: ISODate | null
  bucket: SkipBucket
  delta: number
  reason: string
  ref_id: string | null
  created_at: string
}

/** Everything loaded so far, across all my groups. */
export interface World {
  meId: string
  /** Groups I'm in ("Just me" included), and everyone's memberships in them. */
  groups: Group[]
  groupMembers: GroupMember[]
  players: GroupPlayer[]
  /** Me, plus everyone I share at least one group with. */
  accounts: Account[]
  wallets: MonthlyWallet[]
  logs: DailyLog[]
  rescues: RescueRequest[]
  /** My own skip history. */
  transactions: SkipTransaction[]
  /** Server allows logging any 2027 date (always true pre-launch). */
  previewWindowOpen: boolean
  /** Months ("2027-06") whose logs and rescues are loaded; null = the whole year. */
  months: readonly string[] | null
}

/** One group's game: what the screen shows. */
export interface Snapshot {
  meId: string
  /** The group on screen, or my "Just me" space. */
  groupId: string
  /** That group's members, me first. */
  profiles: Profile[]
  wallets: MonthlyWallet[]
  logs: DailyLog[]
  rescues: RescueRequest[]
  transactions: SkipTransaction[]
  previewWindowOpen: boolean
  months: World['months']
}

export interface LogWorkoutInput {
  groupId: string
  /** Once finished, count it in these other groups of mine too. */
  alsoGroupIds?: string[]
  date: ISODate
  /** REGULAR, or SPECIAL_EVENT on Days 100/200/300. */
  mode: DayMode
  values: WorkoutValues
  videoPosted?: boolean
  note?: string | null
  markFinished: boolean
}

export interface ActionResult {
  status?: LogStatus
  /** Reserved skips granted by a Special Event (+3). */
  specialBonus?: number
  message?: string
  /** The other groups this workout was also counted in. */
  also?: string[]
}

export type ProfilePatch = Partial<Pick<Account, 'display_name' | 'avatar_emoji' | 'avatar_color'>>

/** Everything the UI can ask of a data source. Demo + Supabase both implement it. */
export interface Backend {
  readonly mode: 'demo' | 'supabase'
  /** Loads at least these months ("2027-06") of logs and rescues, plus anything new since the last call. */
  load(months: readonly string[]): Promise<World>
  /** The whole year in every group, for a backup file. */
  exportAll(): Promise<unknown>
  subscribe(onChange: () => void): () => void
  ensureWallets(yearMonth: string): Promise<void>
  /** Close every past challenge day that isn't fully closed yet (idempotent). */
  closeOverdueDays(): Promise<void>
  logWorkout(input: LogWorkoutInput): Promise<ActionResult>
  /** Count a workout I finished in one group in another one too. */
  copyWorkout(date: ISODate, fromGroupId: string, toGroupId: string): Promise<void>
  spendSkip(groupId: string, date: ISODate): Promise<ActionResult>
  setSkipPlanned(groupId: string, date: ISODate, planned: boolean): Promise<void>
  setVideoPosted(groupId: string, date: ISODate, posted: boolean): Promise<void>
  setMissedVideoReason(groupId: string, date: ISODate, reason: string): Promise<void>
  requestRescue(targetUserId: string, date: ISODate, groupId: string): Promise<string>
  claimRescue(requestId: string, mode: RescueMode): Promise<void>
  cancelRescue(requestId: string): Promise<void>
  completeRescueSolo(requestId: string): Promise<ActionResult>
  completeRescueCoop(requestId: string): Promise<ActionResult>
  awardCoopSkip(requestId: string, recipientId: string): Promise<void>
  confirmThankYou(requestId: string, fb: boolean, ig: boolean): Promise<void>
  updateProfile(patch: ProfilePatch): Promise<void>
  /** Group owner (or an app admin in the group) only. */
  adminSetStatus(groupId: string, userId: string, status: MemberStatus): Promise<void>
  createGroup(name: string, emoji: string): Promise<Group>
  /** Fine to call for a group you're already in. */
  joinGroup(inviteCode: string): Promise<Group>
  leaveGroup(groupId: string): Promise<void>
  renameGroup(groupId: string, name: string, emoji: string): Promise<Group>
  regenerateInviteCode(groupId: string): Promise<Group>
  removeGroupMember(groupId: string, userId: string): Promise<void>
  signOut(): Promise<void>
}

export class BackendError extends Error {}
