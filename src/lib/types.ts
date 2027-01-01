import type {
  DayMode,
  DayPlan,
  DayType,
  ISODate,
  LogStatus,
  MemberStatus,
  RescueMode,
  RescueStatus,
  ResolvedVia,
  SkipBucket,
  VideoStats,
  WorkoutValues,
} from './harderEveryday.ts'

/** How many friend groups one person can be in. Twin of he_max_groups() in supabase/schema.sql. */
export const MAX_GROUPS = 2

/** Longest comment on a day. Twin of set_day_comment in supabase/schema.sql. */
export const COMMENT_MAX = 2000

/** How far back the bell goes. */
export const NOTIFICATION_ROWS = 50

/**
 * The parts of the bell. TODO: stays on the badge until it's done. SOON: a reminder, until you've seen it. NEWS: something that
 * happened. Each can go out by email too: twin of profiles_email_sections_check in supabase/schema.sql.
 */
export const BELL_SECTIONS = ['TODO', 'SOON', 'NEWS'] as const
export type BellSection = (typeof BELL_SECTIONS)[number]

/** Row shapes mirror supabase/schema.sql exactly (snake_case). Reserved skips are stored as "banked". */
export interface Account {
  id: string
  display_name: string
  avatar_emoji: string
  avatar_color: string
  role: 'member' | 'admin'
  /** What their days are until they switch one, in every group. */
  day_plan: DayPlan
  /** What of their bell they also get by email. All of it until they choose; empty = no emails. */
  email_sections: readonly BellSection[]
  created_at: string
}

/** One person's game in one group. Kept when they leave: joining again goes on where they left, days in between included. */
export interface GroupPlayer {
  group_id: string
  user_id: string
  status: MemberStatus
  /** While there are missed days to sort out: the day after the first one. */
  grace_start_date: ISODate | null
  /** The day whose 4:00 AM is the cutoff for them. */
  grace_deadline_date: ISODate | null
  /** Whose grace period it is ("2027-04"); null on a last chance. */
  grace_month: string | null
  eliminated_date: ISODate | null
  eliminated_at: string | null
  eliminated_reason: string | null
  /** How often the group's owner brought them back. */
  revived_count: number
  last_revived_at: string | null
  banked_skips: number
  /** Every day up to this one is closed for them. */
  settled_through: ISODate
  /** When they first joined. */
  joined_at: string
}

/** Verified group chat videos of one person in one group, up to today. */
export interface PlayerVideos extends VideoStats {
  group_id: string
  user_id: string
}

/** A person as the group on screen sees them: their account plus their game in that group. */
export type Profile = Account & Omit<GroupPlayer, 'group_id' | 'user_id'> & { videos: VideoStats }

export interface MonthlyWallet {
  group_id: string
  user_id: string
  year_month: string
  expiring_skips_left: number
  banked_granted: boolean
  /** One grace period a month. */
  grace_used: boolean
  /** Missed days friends saved this month, over all their groups. */
  rescues_received: number
  created_at: string
}

export interface DailyLog {
  group_id: string
  user_id: string
  log_date: ISODate
  /** How the Regular workout is done: what their plan says, until they switch the day. */
  day_type: DayType
  mode: DayMode
  /** Targets of the chosen type and mode (computed server-side from the date): push-ups, else 0. */
  target_pushups: number
  /** The same in tenths of a km, else 0. */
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
  /** Written by the app. */
  note: string | null
  /** Whatever the player wants to say about the day. */
  comment: string | null
  /** How the day got settled; null while it isn't. */
  resolved_via: ResolvedVia | null
  /** What they wrote to clear a missed day themselves. */
  grace_note: string | null
  /** When they asked their friends to save this missed day. */
  save_asked_at: string | null
  /** A rest day was scheduled here, but its skip went to this missed day. */
  pulled_for: ISODate | null
  expiring_skips_used: number
  banked_skips_used: number
  /** Load already committed to carrying friends (Help a Friend), in thirds of a point (E.loadUnits). */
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
  /** The group the request was made in. It only settles the day there. */
  group_id: string
  request_date: ISODate
  target_user_id: string
  mode: RescueMode
  status: RescueStatus
  savior_1_id: string | null
  /** Their part of the load, in thirds of a point (E.loadUnits). */
  savior_1_share_units: number
  savior_2_id: string | null
  savior_2_share_units: number
  skip_recipient_id: string | null
  fb_story_posted: boolean
  ig_story_posted: boolean
  created_at: string
  /** When the helped friend said yes: at once if they asked for help, else once they accept the offer. */
  accepted_at: string | null
  /** When they said no. It is CANCELLED then, but they can still make it a yes. */
  declined_at: string | null
  /** A missed day being saved on the day after it, not help planned for the day itself. */
  late: boolean
  completed_at: string | null
}

/** Twin of notifications_kind_check in supabase/schema.sql, which says who gets told about each. */
export type NotificationKind =
  | 'HELP_OFFER'
  | 'HELP_ACCEPTED'
  | 'HELP_DECLINED'
  | 'HELP_ASKED'
  | 'HELP_JOINED'
  | 'HELP_LEFT'
  | 'HELP_CANCELLED'
  | 'HELP_DONE'
  | 'HELP_COUNTED'
  | 'HELP_EXPIRED'
  | 'HELP_FAILED'
  | 'HELP_SKIP'
  | 'THANK_YOU'
  | 'SPECIAL_CLEARED'
  | 'PERFECT_MONTH'
  // PICTURE/VIDEO OFF: | 'VIDEO_MONTH'
  | 'AUTO_SKIP'
  | 'GRACE_STARTED'
  | 'LAST_CHANCE'
  | 'SKIP_PULLED'
  | 'RESCUED'
  | 'ELIMINATED'
  | 'REINSTATED'
  | 'MEMBER_JOINED'
  | 'MEMBER_LEFT'
  | 'REMOVED'
  | 'NEW_OWNER'

/** What a notification has to say besides who and when. */
export interface NotificationDetail {
  /** Skips used, by kind. */
  expiring?: number
  reserved?: number
  /** The scheduled rest days they came from. */
  sources?: ISODate[]
  /** The day whose 4:00 AM is the cutoff. */
  deadline?: ISODate
  /** Whoever left the group, or for REMOVED the group itself: neither can be looked up any more. */
  name?: string
}

/** Something that happened, for one person's bell. */
export interface AppNotification {
  id: number
  /** Who is told. */
  user_id: string
  group_id: string
  kind: NotificationKind
  /** Who it is about. */
  actor_id: string | null
  request_id: string | null
  log_date: ISODate | null
  detail: NotificationDetail | null
  created_at: string
  read_at: string | null
}

export interface SkipTransaction {
  id: number
  group_id: string
  user_id: string
  log_date: ISODate | null
  bucket: SkipBucket
  delta: number
  reason: string
  /** The rest day a pulled skip was scheduled for; log_date is the missed day it paid for. */
  source_date: ISODate | null
  ref_id: string | null
  created_at: string
}

/** Everything loaded so far, across all my groups. */
export interface World {
  meId: string
  /** Guest changes can only be kept for this tab when browser storage is unavailable. */
  guestTemporary?: boolean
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
  /** The latest in my bell, newest first. */
  notifications: AppNotification[]
  /** Everyone's verified videos. Someone without any has no row. PICTURE/VIDEO OFF: nothing shows them, and the real app doesn't load them. */
  videos: PlayerVideos[]
  /** The server's public key for phone notifications; null = it can't send any. */
  pushKey: string | null
  /** Where emails come from and where mine go; null = the server can't send any. */
  emails: { from: string; to: string } | null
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
  months: World['months']
}

export interface LogWorkoutInput {
  groupId: string
  /** Once finished, count it in these other groups of mine too. */
  alsoGroupIds?: string[]
  date: ISODate
  /** Strength or cardio, for the Regular workout. */
  type: DayType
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

/** Past guest day imported into a solo "Just me" space on sign-in or sign-up. */
export interface GuestHistoryEntry {
  log_date: ISODate
  day_type: DayType
  mode: DayMode
  status: 'CLEARED' | 'SPECIAL_CLEARED' | 'SKIPPED'
  resolved_via: ResolvedVia | null
  pullups: number
  pushups: number
  squats: number
  distance_km: number
  plank_seconds: number
  jumps: number
  expiring_skips_used: number
  banked_skips_used: number
  note: string | null
  grace_note: string | null
  comment: string | null
}

/** Everything the UI can ask of a data source. Guests can only use the solo game. */
export interface Backend {
  readonly mode: 'guest' | 'demo' | 'supabase'
  /** Loads at least these months ("2027-06") of logs and rescues, plus anything new since the last call. Video streaks count up to `today`. */
  load(months: readonly string[], today: ISODate): Promise<World>
  /** The whole year in every group, for a backup file. */
  exportAll(): Promise<unknown>
  /** `onChange`: something changed that isn't loaded yet. `onLive`: whether changes are coming in at all right now. */
  subscribe(onChange: () => void, onLive: (live: boolean) => void): () => void
  /** Close every challenge day that is over, and add this month's skips (idempotent). */
  closeOverdueDays(): Promise<void>
  logWorkout(input: LogWorkoutInput): Promise<ActionResult>
  /** Count a workout I finished in one group in another one too. */
  copyWorkout(date: ISODate, fromGroupId: string, toGroupId: string): Promise<void>
  spendSkip(groupId: string, date: ISODate): Promise<ActionResult>
  setSkipPlanned(groupId: string, date: ISODate, planned: boolean): Promise<void>
  /** Make one of my days, today or later, strength or cardio. Back to the Regular workout if it was on the Special Event. */
  setDayType(groupId: string, date: ISODate, type: DayType): Promise<void>
  /** What my days are from now on, in every group. Days I switched myself or already logged something on stay as they are. */
  setDayPlan(plan: DayPlan): Promise<void>
  /** Today's video, or a late one of any settled day. */
  setVideoPosted(groupId: string, date: ISODate, posted: boolean): Promise<void>
  /**
   * I did the workout of a day that closed without it, with a note or a comment on it: a missed one during my grace period, or
   * one that a skip covers for now. That skip comes back.
   */
  selfClearGraceDay(groupId: string, date: ISODate, note: string): Promise<void>
  /** I rested on that day: the skip that covers it is spent. */
  keepAutoSkip(groupId: string, date: ISODate): Promise<void>
  /** Pay for a missed day with my skips, before its cutoff. These scheduled rest days are cancelled for it. */
  payMissedDay(groupId: string, date: ISODate, cancel: readonly ISODate[]): Promise<void>
  /** Ask my group to save the day I missed yesterday. */
  askToSave(groupId: string, date: ISODate): Promise<void>
  /** My comment on any day; empty removes it. */
  setDayComment(groupId: string, date: ISODate, text: string): Promise<void>
  /** Import past solo guest logs (< today) into "Just me" without overwriting existing days. */
  importGuestHistory(entries: readonly GuestHistoryEntry[]): Promise<{ imported: number; skipped: number }>
  /** Ask my group for help with my own day, today or later. */
  requestRescue(date: ISODate, groupId: string): Promise<string>
  /** Offer to do a friend's workout on a day I pick, or join in on it. Until `accepted_at` is set they still have to say yes. */
  offerHelp(targetUserId: string, date: ISODate, groupId: string, mode: RescueMode): Promise<RescueRequest>
  /** My yes or no to an offer. I can change it either way until the workout is done or the day is over. */
  answerHelp(requestId: string, accept: boolean): Promise<void>
  /** Say no to the help I'm getting after all, or step out of helping. */
  cancelRescue(requestId: string): Promise<void>
  completeRescueSolo(requestId: string): Promise<ActionResult>
  completeRescueCoop(requestId: string): Promise<ActionResult>
  /** I did a friend's missed day (SOLO), or half of it (COOP), on top of my own workout of today: the day after it. */
  rescueMissedDay(groupId: string, targetUserId: string, date: ISODate, mode: RescueMode): Promise<RescueRequest>
  awardCoopSkip(requestId: string, recipientId: string): Promise<void>
  confirmThankYou(requestId: string, fb: boolean, ig: boolean): Promise<void>
  /** I have seen my bell, up to and including this notification. */
  markNotificationsRead(upToId: number): Promise<void>
  /** Send my phone notifications to this device too, or no longer. */
  savePushSubscription(device: PushSubscriptionJSON): Promise<void>
  removePushSubscription(endpoint: string): Promise<void>
  /** Which sections of my bell I also get by email. None turns emails off. */
  setEmailSections(sections: readonly BellSection[]): Promise<void>
  updateProfile(patch: ProfilePatch): Promise<void>
  /** By group vote. Group owner (or an app admin in the group) only. */
  eliminateMember(groupId: string, userId: string): Promise<void>
  /** Bring someone back who is out, with the Revived badge. Group owner only. */
  reinstateMember(groupId: string, userId: string): Promise<void>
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
/** The request never got through, so trying again later makes sense. */
export class OfflineError extends BackendError {}
