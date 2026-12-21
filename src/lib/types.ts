import type {
  DayType,
  ISODate,
  LogStatus,
  MemberStatus,
  RescueMode,
  RescueStatus,
  SkipBucket,
  WorkoutValues,
} from './harderEveryday'

/** Row shapes mirror supabase/schema.sql exactly (snake_case). */
export interface Profile {
  id: string
  display_name: string
  avatar_emoji: string
  avatar_color: string
  role: 'member' | 'admin'
  status: MemberStatus
  eliminated_date: ISODate | null
  eliminated_reason: string | null
  banked_skips: number
  sept_gift_claimed: boolean
  created_at: string
}

export interface MonthlyWallet {
  user_id: string
  year_month: string
  expiring_skips_left: number
  banked_granted: boolean
  created_at: string
}

export interface DailyLog {
  user_id: string
  log_date: ISODate
  day_type: DayType
  base_target: number
  cardio_target_tenths: number
  status: LogStatus
  skip_planned: boolean
  pullups: number
  pushups: number
  squats: number
  distance_km: number
  plank_seconds: number
  video_posted: boolean
  note: string | null
  missed_video_reason: string | null
  expiring_skips_used: number
  banked_skips_used: number
  farm_awarded: boolean
  rescue_carry_units: number
  finished_at: string | null
  updated_at: string
}

export interface RescueRequest {
  id: string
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
  user_id: string
  log_date: ISODate | null
  bucket: SkipBucket
  delta: number
  reason: string
  ref_id: string | null
  created_at: string
}

export interface Snapshot {
  meId: string
  profiles: Profile[]
  wallets: MonthlyWallet[]
  logs: DailyLog[]
  rescues: RescueRequest[]
  transactions: SkipTransaction[]
  /** Server allows logging any 2027 date (always true pre-launch). */
  previewWindowOpen: boolean
}

export interface LogWorkoutInput {
  date: ISODate
  values: WorkoutValues
  videoPosted?: boolean
  note?: string | null
  markFinished: boolean
}

export interface ActionResult {
  status?: LogStatus
  farmed?: boolean
  message?: string
}

export type ProfilePatch = Partial<Pick<Profile, 'display_name' | 'avatar_emoji' | 'avatar_color'>>

/** Everything the UI can ask of a data source. Demo + Supabase both implement it. */
export interface Backend {
  readonly mode: 'demo' | 'supabase'
  load(): Promise<Snapshot>
  subscribe(onChange: () => void): () => void
  ensureWallets(yearMonth: string): Promise<void>
  /** Close every past challenge day that isn't fully closed yet (idempotent). */
  closeOverdueDays(): Promise<void>
  logWorkout(input: LogWorkoutInput): Promise<ActionResult>
  spendSkip(date: ISODate): Promise<ActionResult>
  setSkipPlanned(date: ISODate, planned: boolean): Promise<void>
  setVideoPosted(date: ISODate, posted: boolean): Promise<void>
  setMissedVideoReason(date: ISODate, reason: string): Promise<void>
  requestRescue(targetUserId: string, date: ISODate): Promise<string>
  claimRescue(requestId: string, mode: RescueMode): Promise<void>
  cancelRescue(requestId: string): Promise<void>
  completeRescueSolo(requestId: string): Promise<ActionResult>
  completeRescueCoop(requestId: string): Promise<ActionResult>
  awardCoopSkip(requestId: string, recipientId: string): Promise<void>
  confirmThankYou(requestId: string, fb: boolean, ig: boolean): Promise<void>
  updateProfile(patch: ProfilePatch): Promise<void>
  adminSetStatus(userId: string, status: MemberStatus): Promise<void>
  signOut(): Promise<void>
}

export class BackendError extends Error {}
