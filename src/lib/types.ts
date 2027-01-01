import type {
  DayMode,
  DayPlan,
  DayType,
  ISODate,
  LogStatus,
  MemberStatus,
  RescueStatus,
  ResolvedVia,
  SkipBucket,
  VideoStats,
  WorkoutValues,
  YearResult,
} from './harderEveryday.ts'

/** How many friend groups one person can be in. Twin of he_max_groups() in supabase/schema.sql. */
export const MAX_GROUPS = 5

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

/**
 * One person's game, as one of their groups shows it. There is only one: their workouts, rests and skips are the same in all their groups
 * (he_mirror in supabase/schema.sql), and they bring it along to the next group they join. What each group has for itself is whether they are in
 * or out, since only friends from a group can save a day there. "Just me" is a game of its own.
 */
export interface GroupPlayer {
  group_id: string
  user_id: string
  /** In this group. */
  status: MemberStatus
  /** Days from this one on can put them out of this group: when they joined it, or were brought back. */
  counts_from: ISODate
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
  /** When they first joined a group. */
  joined_at: string
  /** When they left this group, if they are not in it now. */
  left_at?: string | null
}

/** Verified group chat videos of one person in one group, up to today. */
export interface PlayerVideos extends VideoStats {
  group_id: string
  user_id: string
}

/** A person and their game. */
export type Profile = Account & Omit<GroupPlayer, 'group_id' | 'user_id'> & { videos: VideoStats }

export interface MonthlyWallet {
  group_id: string
  user_id: string
  year_month: string
  expiring_skips_left: number
  banked_granted: boolean
  /** One grace period a month. */
  grace_used: boolean
  /** How often friends did their day this month in this group, and how often they did a friend's in all. Help that is only planned isn't in here (savesIn). */
  rescues_received: number
  rescues_given: number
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

/** A friend group: people who see each other's game. */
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
  /** A group the two share. */
  group_id: string
  /** The groups it counts in: those the two are both in. Once it is COMPLETED, those are where the day is saved. Without a helper yet: where one is needed. */
  group_ids: string[]
  request_date: ISODate
  target_user_id: string
  status: RescueStatus
  /** The helper. There is one at most: the savior_2 columns are from when two could share it. */
  savior_1_id: string | null
  /** The load they do for it, in thirds of a point (E.loadUnits). */
  savior_1_share_units: number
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
  /** The groups it is about, of those the person told is in. Without it: all that the two share. */
  groups?: string[]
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

/** What someone's year came to, in one of my groups. Twin of challenge_results in supabase/schema.sql. */
export interface PlayerResult extends YearResult {
  group_id: string
  user_id: string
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
  /** What everyone's year came to, once it is over. Null before that. */
  results: PlayerResult[] | null
}

/** What the screen shows: one group's people, and the game of everyone I know. */
export interface Snapshot {
  meId: string
  /** The group on screen, or my "Just me" space. */
  groupId: string
  /** That group's members, me first, in or out of that group. */
  profiles: Profile[]
  /** Everyone I share a group with, me first: a friend can get help from someone in another group. The rows below are theirs, once each (`scope`). */
  mates: Profile[]
  /**
   * The groups someone is shown by. Friends in the group on screen: that one. Me: all of mine, so that a day one of them still waits for isn't done, and
   * I'm only out once I'm out of all.
   */
  scope: ReadonlyMap<string, readonly string[]>
  /** Where the rows of each group are. */
  world: World
  wallets: MonthlyWallet[]
  logs: DailyLog[]
  rescues: RescueRequest[]
  transactions: SkipTransaction[]
  months: World['months']
}

export interface LogWorkoutInput {
  /** Any of my groups: it counts in all of them. */
  groupId: string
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
}

/** What undoing a workout took. */
export interface UndoResult {
  expiring: number
  reserved: number
  /** Reserved skips it had earned. */
  takenBack: number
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

/**
 * Everything the UI can ask of a data source. Guests can only use the solo game. Where it takes a group for something about my own days, any of mine will
 * do: they all show the same game.
 */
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
  /** Save my progress on a day, finish it, or change what I did on a finished one (at any time). */
  logWorkout(input: LogWorkoutInput): Promise<ActionResult>
  /** Take back FINISHED, at any time. A day that is over takes the skips of a rest day then (E.undoCost). */
  undoWorkout(groupId: string, date: ISODate): Promise<UndoResult>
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
  /** Ask my friends to save the day I missed yesterday. */
  askToSave(groupId: string, date: ISODate): Promise<void>
  /** My comment on any day; empty removes it. */
  setDayComment(groupId: string, date: ISODate, text: string): Promise<void>
  /** Import past solo guest logs (< today) into "Just me" without overwriting existing days. */
  importGuestHistory(entries: readonly GuestHistoryEntry[]): Promise<{ imported: number; skipped: number }>
  /** Ask my friends for help with my own day, today or later. */
  requestRescue(date: ISODate, groupId: string): Promise<string>
  /** Offer to do a friend's workout on a day I pick. Until `accepted_at` is set they still have to say yes. */
  offerHelp(targetUserId: string, date: ISODate, groupId: string): Promise<RescueRequest>
  /** My yes or no to an offer. I can change it either way until the workout is done or the day is over. */
  answerHelp(requestId: string, accept: boolean): Promise<void>
  /** Say no to the help I'm getting after all, or step out of helping. */
  cancelRescue(requestId: string): Promise<void>
  /** The helper did it, on top of their own workout. */
  completeRescueSolo(requestId: string): Promise<ActionResult>
  /** I did a friend's missed day, on top of my own workout of today: the day after it. */
  rescueMissedDay(groupId: string, targetUserId: string, date: ISODate): Promise<RescueRequest>
  confirmThankYou(requestId: string, fb: boolean, ig: boolean): Promise<void>
  /** I have seen my bell, up to and including this notification. */
  markNotificationsRead(upToId: number): Promise<void>
  /** Send my phone notifications to this device too, or no longer. */
  savePushSubscription(device: PushSubscriptionJSON): Promise<void>
  removePushSubscription(endpoint: string): Promise<void>
  /** Which sections of my bell I also get by email. None turns emails off. */
  setEmailSections(sections: readonly BellSection[]): Promise<void>
  updateProfile(patch: ProfilePatch): Promise<void>
  /** By group vote: out of this group. Group owner (or an app admin in the group) only. */
  eliminateMember(groupId: string, userId: string): Promise<void>
  /** Bring someone back who is out of this group (or myself), with the Revived badge. Group owner only. */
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
