/**
 * Live backend: reads the tables (RLS returns only what happened in my own groups)
 * and performs every mutation through the SECURITY DEFINER RPCs in schema.sql.
 * Realtime postgres_changes trigger a debounced reload, unless they only bring what is already loaded.
 *
 * Logs are by far the biggest table, so they are fetched a month at a time and kept: after that,
 * a reload only asks for rows changed since the last one.
 */
import type { RealtimePostgresChangesPayload, SupabaseClient } from '@supabase/supabase-js'
import * as E from './harderEveryday'
import { turnOffPush } from './push'
import {
  BackendError,
  OfflineError,
  NOTIFICATION_ROWS,
  type Account,
  type ActionResult,
  type AppNotification,
  type Backend,
  type BellSection,
  type DailyLog,
  type Group,
  type GroupMember,
  type GroupPlayer,
  type GuestHistoryEntry,
  type LogWorkoutInput,
  type MonthlyWallet,
  type PlayerResult,
  // PICTURE/VIDEO OFF: type PlayerVideos,
  type ProfilePatch,
  type RescueRequest,
  type SkipTransaction,
  type UndoResult,
  type World,
} from './types'

const PAGE = 1000
/** Rows get their transaction's start time, so a slow one can land just behind what was already fetched. */
const OVERLAP_MS = 60_000
const LEDGER_ROWS = 200
/** How many live connections were opened so far. */
let channels = 0
/** An id that no group has. */
const NOWHERE = '00000000-0000-0000-0000-000000000000'

/** When the live connection takes longer than this after a load began, what changed in between is loaded again. */
const SLOW_JOIN_MS = 3000

/** The database is older than this build: a table, column or function is missing. */
const OUTDATED = new Set(['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883'])
/** The server was reached, but couldn't take it right now: too busy, restarting, or it wants a newer login first. None of it was done. */
const NOT_NOW = (status: number) => status === 401 || status === 408 || status === 429 || status > 501
/** `status` is 0 when a request never got through. */
function fail(what: string, error: { code?: string; message: string }, status: number) {
  if (OUTDATED.has(error.code ?? '')) return new BackendError("the app and the database don't match. Reload the page (if that doesn't help: re-run supabase/schema.sql)")
  if (status === 0) return new OfflineError('no connection, check your internet')
  if (NOT_NOW(status)) return new OfflineError("the server isn't answering right now")
  return new BackendError(what + error.message)
}

const logKey = (l: DailyLog) => `${l.group_id}|${l.user_id}|${l.log_date}`
const monthEnd = (ym: string) => `${ym}-${E.daysInMonth(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1)}`

type Query = ReturnType<ReturnType<SupabaseClient['from']>['select']>

type Row = Record<string, unknown>
type Change = RealtimePostgresChangesPayload<Row>

/** The tables that changes come in for: where their rows are in the loaded world, and what tells those apart. */
const WATCHED: Record<string, { rows: (w: World) => readonly object[]; key: readonly string[] }> = {
  daily_logs: { rows: (w) => w.logs, key: ['group_id', 'user_id', 'log_date'] },
  profiles: { rows: (w) => w.accounts, key: ['id'] },
  monthly_wallets: { rows: (w) => w.wallets, key: ['group_id', 'user_id', 'year_month'] },
  rescue_requests: { rows: (w) => w.rescues, key: ['id'] },
  groups: { rows: (w) => w.groups, key: ['id'] },
  group_members: { rows: (w) => w.groupMembers, key: ['group_id', 'user_id'] },
  group_players: { rows: (w) => w.players, key: ['group_id', 'user_id'] },
  notifications: { rows: (w) => w.notifications, key: ['id'] },
  // Everything was wiped (reset_at), or push got its key, or emails their sender: always loads again.
  app_config: { rows: () => [], key: ['id'] },
}

const isTime = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d\d-\d\d[T ]\d\d:/.test(x)
/** The same value, however the two ways of getting it write it down. */
const same = (a: unknown, b: unknown) =>
  (a ?? null) === (b ?? null) ||
  (isTime(a) && isTime(b) && Date.parse(a) === Date.parse(b)) ||
  (typeof a === 'number' && typeof b === 'string' && a === Number(b)) ||
  (typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b))

/** Whether the loaded world already has this change. When in doubt it doesn't. */
function hasChange(w: World, change: Change): boolean {
  const { rows, key } = WATCHED[change.table]
  const row: Row = change.eventType === 'DELETE' ? change.old : change.new
  if (key.some((k) => row[k] === undefined)) return false
  const mine = rows(w).find((x) => key.every((k) => same((x as Row)[k], row[k]))) as Row | undefined
  if (change.eventType === 'DELETE') return !mine
  // Older than the bell goes back: marked as read together with the ones it shows.
  if (!mine && change.table === 'notifications' && w.notifications.length >= NOTIFICATION_ROWS) {
    return Number(row.id) < Math.min(...w.notifications.map((n) => n.id))
  }
  return !!mine && Object.keys(row).every((k) => same(mine[k], row[k]))
}

/** Logs and skip history kept between loads. */
interface Cache {
  /** The groups it was filled for, and when everything was last wiped. Joining one reveals older rows, so then it starts over. */
  scope: string
  months: Set<string>
  logs: Map<string, DailyLog>
  /** Newest updated_at seen (the server's clock, never this device's). */
  newest: string
  ledger: Map<number, SkipTransaction>
}

export class SupabaseBackend implements Backend {
  readonly mode = 'supabase' as const
  private client: SupabaseClient
  private userId: string
  private email: string | undefined
  private cache: Cache | null = null
  /** Every month asked for so far. */
  private wanted = new Set<string>()
  /** The day video streaks count up to. */
  private today: E.ISODate = E.getEffectiveToday()
  private running: Promise<World> | null = null
  private waiting: Promise<World> | null = null
  /** When the last load began, and what the last one that worked brought. */
  private startedAt = 0
  private world: World | null = null

  constructor(client: SupabaseClient, userId: string, email: string | undefined) {
    this.client = client
    this.userId = userId
    this.email = email
  }

  private async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error, status } = await this.client.rpc(fn, args)
    if (error) throw fail('', { code: error.code, message: error.message || `${fn} failed` }, status)
    return data as T
  }

  /** Every row of a query, a page at a time. `orderBy` must be unique per row, or pages could overlap. */
  private async fetchAll<T>(table: string, orderBy: string[], narrow: (q: Query) => Query = (q) => q): Promise<T[]> {
    const rows: T[] = []
    for (let from = 0; ; from += PAGE) {
      let q = narrow(this.client.from(table).select('*'))
      for (const column of orderBy) q = q.order(column, { ascending: true })
      const { data, error, status } = await q.range(from, from + PAGE - 1)
      if (error) throw fail(`${table}: `, error, status)
      rows.push(...((data ?? []) as T[]))
      if (!data || data.length < PAGE) return rows
    }
  }

  private async fetchLogs(narrow?: (q: Query) => Query): Promise<DailyLog[]> {
    const logs = await this.fetchAll<DailyLog>('daily_logs', ['log_date', 'group_id', 'user_id'], narrow)
    return logs.map((l) => ({ ...l, distance_km: Number(l.distance_km) }))
  }

  /**
   * One load at a time, so an older answer can never replace a newer one. Anything asked for while
   * one is running shares a single follow-up, which starts after it and so includes every change
   * made up to now.
   */
  load(months: readonly string[], today: E.ISODate): Promise<World> {
    for (const m of months) this.wanted.add(m)
    this.today = today
    if (this.waiting) return this.waiting
    if (!this.running) return this.start()
    const next = () => {
      this.waiting = null
      return this.start()
    }
    this.waiting = this.running.then(next, next)
    return this.waiting
  }

  private start(): Promise<World> {
    this.startedAt = Date.now()
    const load = this.fetchWorld([...this.wanted].sort()).finally(() => {
      if (this.running === load) this.running = null
    })
    this.running = load
    return load
  }

  private async fetchWorld(months: string[]): Promise<World> {
    const [groups, ...small] = await Promise.all([
      this.fetchAll<Group>('groups', ['id']),
      this.fetchAll<GroupMember>('group_members', ['group_id', 'user_id']),
      this.fetchAll<GroupPlayer>('group_players', ['group_id', 'user_id']),
      this.fetchAll<Account>('profiles', ['id']),
      this.fetchAll<MonthlyWallet>('monthly_wallets', ['group_id', 'user_id', 'year_month']),
      // Rescues are few and have no change date: refetch the span on screen, and all from today on. Those can be
      // months ahead, and one I said no to is still mine to accept. From any month: help I still owe a thank-you for.
      this.fetchAll<RescueRequest>('rescue_requests', ['created_at', 'id'], (q) =>
        q.or(
          [
            'status.eq.OPEN',
            `request_date.gte.${E.getEffectiveToday()}`,
            `and(target_user_id.eq.${this.userId},status.eq.COMPLETED,or(fb_story_posted.eq.false,ig_story_posted.eq.false))`,
            ...(months.length > 0 ? [`and(request_date.gte.${months[0]}-01,request_date.lte.${monthEnd(months[months.length - 1])})`] : []),
          ].join(),
        ),
      ),
      this.client.from('app_config').select('*').maybeSingle(),
      this.client.from('notifications').select('*').order('id', { ascending: false }).limit(NOTIFICATION_ROWS),
      // From Jan 1, 2028 on: who won.
      this.today > E.CHALLENGE_END ? this.rpc<PlayerResult[]>('challenge_results') : null,
      // PICTURE/VIDEO OFF: this.rpc<PlayerVideos[]>('video_stats', { p_today: this.today }),
    ])
    const [groupMembers, players, accounts, wallets, rescues, config, bell, results] = small
    if (bell.error) throw fail('notifications: ', bell.error, bell.status)
    if (config.error) throw fail('app_config: ', config.error, config.status)
    const settings = config.data as { push_public_key?: string | null; email_from?: string | null; reset_at?: string | null } | null
    const cache = await this.refresh([settings?.reset_at, ...groups.map((g) => g.id).sort()].join(), months, (groups.find((g) => !g.personal_of) ?? groups[0])?.id)
    this.world = {
      meId: this.userId,
      groups,
      groupMembers,
      players,
      accounts,
      wallets,
      logs: [...cache.logs.values()],
      rescues,
      transactions: [...cache.ledger.values()],
      notifications: (bell.data ?? []) as AppNotification[],
      videos: [], // PICTURE/VIDEO OFF: videos, the last one in `small`
      pushKey: settings?.push_public_key ?? null,
      emails: settings?.email_from && this.email ? { from: settings.email_from, to: this.email } : null,
      months: [...cache.months],
      results,
    }
    return this.world
  }

  /** Brings the cache up to date: whole months it doesn't have yet, and changed rows for the rest. Skip history is the same in all my groups: one will do. */
  private async refresh(scope: string, months: string[], groupId = NOWHERE): Promise<Cache> {
    const old = this.cache?.scope === scope ? this.cache : null
    const lastId = old ? Math.max(0, ...old.ledger.keys()) : 0
    const since = old?.newest ? new Date(Date.parse(old.newest) - OVERLAP_MS).toISOString() : null
    const missing = months.filter((m) => !since || !old?.months.has(m))
    const mine = this.client.from('skip_transactions').select('*').eq('user_id', this.userId).eq('group_id', groupId)
    const [ledger, changed, ...fresh] = await Promise.all([
      lastId > 0 ? mine.gt('id', lastId).order('id', { ascending: true }) : mine.order('id', { ascending: false }).limit(LEDGER_ROWS),
      // The first time, from any month: rest days that are scheduled, because every one of them sets skips aside.
      // PICTURE/VIDEO OFF: and my own days that still need a video. Nobody ticks them off now, so that would be every day so far:
      // q.or(`and(skip_planned.eq.true,status.eq.PENDING),and(user_id.eq.${this.userId},video_posted.eq.false,status.in.(CLEARED,SPECIAL_CLEARED,SKIPPED,SAVED))`)
      this.fetchLogs((q) =>
        since
          ? q.gte('updated_at', since)
          : q.eq('skip_planned', true).eq('status', 'PENDING'),
      ),
      ...missing.map((m) => this.fetchLogs((q) => q.gte('log_date', `${m}-01`).lte('log_date', monthEnd(m)))),
    ])
    if (ledger.error) throw fail('skip_transactions: ', ledger.error, ledger.status)
    const next: Cache = {
      scope,
      months: new Set([...(old?.months ?? []), ...missing]),
      logs: new Map(old?.logs),
      newest: old?.newest ?? '',
      ledger: new Map(old?.ledger),
    }
    for (const l of [...fresh.flat(), ...changed]) {
      const key = logKey(l)
      const known = next.logs.get(key)
      if (!known || known.updated_at <= l.updated_at) next.logs.set(key, l)
      if (l.updated_at > next.newest) next.newest = l.updated_at
    }
    for (const t of (ledger.data ?? []) as SkipTransaction[]) next.ledger.set(t.id, t)
    this.cache = next
    return next
  }

  async exportAll(): Promise<unknown> {
    const world = await this.load([], this.today)
    const [logs, rescues, transactions] = await Promise.all([
      this.fetchLogs(),
      this.fetchAll<RescueRequest>('rescue_requests', ['created_at', 'id']),
      this.fetchAll<SkipTransaction>('skip_transactions', ['id'], (q) => q.eq('user_id', this.userId)),
    ])
    return { ...world, logs, rescues, transactions, emails: null, months: null }
  }

  subscribe(onChange: () => void, onLive: (live: boolean) => void) {
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let joined = false
    let changes: Change[] = []
    // What I change myself is loaded right after, and then comes in here as well: that needs no second load.
    const check = async () => {
      await this.running?.catch(() => undefined)
      const news = changes.some((x) => !this.world || !hasChange(this.world, x))
      changes = []
      if (news && !stopped) onChange()
    }
    // A name of its own: asked for one that is still closing, the client hands that back, and nothing would come in any more.
    const channel = this.client.channel(`harder-everyday-sync-${++channels}`)
    for (const table of Object.keys(WATCHED)) {
      channel.on<Row>('postgres_changes', { event: '*', schema: 'public', table }, (change) => {
        changes.push(change)
        clearTimeout(timer)
        timer = setTimeout(() => void check(), 250)
      })
    }
    channel.subscribe((status) => {
      if (stopped) return
      const live = status === 'SUBSCRIBED'
      // Whatever changed while it was away didn't come in.
      if (live && (joined || (this.startedAt > 0 && Date.now() - this.startedAt > SLOW_JOIN_MS))) onChange()
      joined ||= live
      onLive(live)
    })
    return () => {
      stopped = true
      clearTimeout(timer)
      void this.client.removeChannel(channel)
    }
  }

  async closeOverdueDays() {
    await this.rpc('close_overdue_days')
  }

  async logWorkout(input: LogWorkoutInput): Promise<ActionResult> {
    const v = input.values
    const res = await this.rpc<{ status: E.LogStatus; special_bonus: number }>('log_workout', {
      p_group_id: input.groupId,
      p_date: input.date,
      p_day_type: input.type,
      p_pullups: v.pullups,
      p_pushups: v.pushups,
      p_squats: v.squats,
      p_distance_km: E.tenthsToKm(v.distanceTenths),
      p_plank_seconds: v.plankSeconds,
      p_jumps: v.jumps,
      p_is_special_event: input.mode === 'SPECIAL_EVENT',
      p_video_posted: input.videoPosted ?? null,
      p_note: input.note ?? null,
      p_mark_finished: input.markFinished,
    })
    return { status: res?.status, specialBonus: Number(res?.special_bonus ?? 0) }
  }

  async undoWorkout(groupId: string, date: E.ISODate): Promise<UndoResult> {
    const res = await this.rpc<{ expiring_used: number; banked_used: number; taken_back: number }>('undo_workout', { p_group_id: groupId, p_date: date })
    return { expiring: Number(res?.expiring_used ?? 0), reserved: Number(res?.banked_used ?? 0), takenBack: Number(res?.taken_back ?? 0) }
  }

  async spendSkip(groupId: string, date: E.ISODate): Promise<ActionResult> {
    const res = await this.rpc<{ cost: number }>('use_skip', { p_group_id: groupId, p_date: date })
    const cost = res?.cost ?? 1
    return { status: 'SKIPPED', message: `Rest day! −${cost} skip${cost > 1 ? 's' : ''}` }
  }

  async setSkipPlanned(groupId: string, date: E.ISODate, planned: boolean) {
    await this.rpc('set_skip_planned', { p_group_id: groupId, p_date: date, p_planned: planned })
  }

  async setDayType(groupId: string, date: E.ISODate, type: E.DayType) {
    await this.rpc('set_day_type', { p_group_id: groupId, p_date: date, p_type: type })
  }

  async setDayPlan(plan: E.DayPlan) {
    await this.rpc('set_day_plan', { p_plan: plan })
  }

  async setVideoPosted(groupId: string, date: E.ISODate, posted: boolean) {
    await this.rpc('set_video_posted', { p_group_id: groupId, p_date: date, p_posted: posted })
  }

  async selfClearGraceDay(groupId: string, date: E.ISODate, note: string) {
    await this.rpc('self_clear_grace_day', { p_group_id: groupId, p_date: date, p_note: note, p_proof_posted: false }) // PICTURE/VIDEO OFF: it was a tick box
  }

  async keepAutoSkip(groupId: string, date: E.ISODate) {
    await this.rpc('keep_auto_skip', { p_group_id: groupId, p_date: date })
  }

  async payMissedDay(groupId: string, date: E.ISODate, cancel: readonly E.ISODate[]) {
    await this.rpc('pay_missed_day', { p_group_id: groupId, p_date: date, p_cancel: cancel })
  }

  async askToSave(groupId: string, date: E.ISODate) {
    await this.rpc('ask_to_save', { p_group_id: groupId, p_date: date })
  }

  async setDayComment(groupId: string, date: E.ISODate, text: string) {
    await this.rpc('set_day_comment', { p_group_id: groupId, p_date: date, p_comment: text })
  }

  async importGuestHistory(entries: readonly GuestHistoryEntry[]) {
    const res = await this.rpc<{ imported?: number; skipped?: number }>('import_guest_history', { p_logs: entries })
    return { imported: Number(res?.imported ?? 0), skipped: Number(res?.skipped ?? 0) }
  }

  async requestRescue(date: E.ISODate, groupId: string) {
    return this.rpc<string>('request_rescue', { p_date: date, p_group_id: groupId })
  }

  async offerHelp(targetUserId: string, date: E.ISODate, groupId: string) {
    return this.rpc<RescueRequest>('offer_help', { p_target_user_id: targetUserId, p_date: date, p_group_id: groupId })
  }

  async answerHelp(requestId: string, accept: boolean) {
    await this.rpc('answer_help', { p_request_id: requestId, p_accept: accept })
  }

  async cancelRescue(requestId: string) {
    await this.rpc('cancel_rescue', { p_request_id: requestId })
  }

  async completeRescueSolo(requestId: string): Promise<ActionResult> {
    await this.rpc('complete_rescue_solo', { p_request_id: requestId })
    return { message: 'You helped a friend!' }
  }

  async rescueMissedDay(groupId: string, targetUserId: string, date: E.ISODate) {
    return this.rpc<RescueRequest>('rescue_missed_day', { p_group_id: groupId, p_target_user_id: targetUserId, p_date: date })
  }

  async confirmThankYou(requestId: string, fb: boolean, ig: boolean) {
    await this.rpc('confirm_thank_you', { p_request_id: requestId, p_fb: fb, p_ig: ig })
  }

  async markNotificationsRead(upToId: number) {
    await this.rpc('mark_notifications_read', { p_up_to: upToId })
  }

  async savePushSubscription({ endpoint, keys }: PushSubscriptionJSON) {
    await this.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth })
  }

  async removePushSubscription(endpoint: string) {
    await this.rpc('remove_push_subscription', { p_endpoint: endpoint })
  }

  async setEmailSections(sections: readonly BellSection[]) {
    await this.rpc('set_email_sections', { p_sections: sections })
  }

  async updateProfile(patch: ProfilePatch) {
    await this.rpc('update_profile', {
      p_display_name: patch.display_name ?? null,
      p_avatar_emoji: patch.avatar_emoji ?? null,
      p_avatar_color: patch.avatar_color ?? null,
    })
  }

  async eliminateMember(groupId: string, userId: string) {
    await this.rpc('admin_set_member_status', { p_group_id: groupId, p_user_id: userId, p_status: 'ELIMINATED' })
  }

  async reinstateMember(groupId: string, userId: string) {
    await this.rpc('reinstate_member', { p_group_id: groupId, p_target_user_id: userId })
  }

  async createGroup(name: string, emoji: string) {
    return this.rpc<Group>('create_group', { p_name: name, p_emoji: emoji })
  }

  async joinGroup(inviteCode: string) {
    return this.rpc<Group>('join_group_by_code', { p_invite_code: inviteCode })
  }

  async leaveGroup(groupId: string) {
    await this.rpc('leave_group', { p_group_id: groupId })
  }

  async renameGroup(groupId: string, name: string, emoji: string) {
    return this.rpc<Group>('rename_group', { p_group_id: groupId, p_name: name, p_emoji: emoji })
  }

  async regenerateInviteCode(groupId: string) {
    return this.rpc<Group>('regenerate_invite_code', { p_group_id: groupId })
  }

  async removeGroupMember(groupId: string, userId: string) {
    await this.rpc('remove_group_member', { p_group_id: groupId, p_user_id: userId })
  }

  async signOut() {
    // My notifications are not for whoever signs in here next.
    await turnOffPush(this).catch((err: unknown) => console.warn('Turning off phone notifications failed', err))
    // Only here: other devices stay signed in. This one is signed out even when the server can't be told.
    const { error } = await this.client.auth.signOut({ scope: 'local' })
    if (error) console.warn('Telling the server about signing out failed', error)
  }
}
