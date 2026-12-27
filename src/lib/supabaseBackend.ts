/**
 * Live backend: reads the tables (RLS returns only what happened in my own groups)
 * and performs every mutation through the SECURITY DEFINER RPCs in schema.sql.
 * Realtime postgres_changes trigger a debounced reload.
 *
 * Logs are by far the biggest table, so they are fetched a month at a time and kept: after that,
 * a reload only asks for rows changed since the last one.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import * as E from './harderEveryday'
import { turnOffPush } from './push'
import {
  BackendError,
  NOTIFICATION_ROWS,
  type Account,
  type ActionResult,
  type AppNotification,
  type Backend,
  type DailyLog,
  type Group,
  type GroupMember,
  type GroupPlayer,
  type LogWorkoutInput,
  type MonthlyWallet,
  type PlayerVideos,
  type ProfilePatch,
  type RescueRequest,
  type SkipTransaction,
  type World,
} from './types'

const PAGE = 1000
/** Rows get their transaction's start time, so a slow one can land just behind what was already fetched. */
const OVERLAP_MS = 60_000
const LEDGER_ROWS = 200

/** The database is older than this build: a table, column or function is missing. */
const OUTDATED = new Set(['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703', '42883'])
const fail = (what: string, error: { code?: string; message: string }) =>
  new BackendError(OUTDATED.has(error.code ?? '') ? 'the database needs an update — re-run supabase/schema.sql' : what + error.message)

const logKey = (l: DailyLog) => `${l.group_id}|${l.user_id}|${l.log_date}`
const monthEnd = (ym: string) => `${ym}-${E.daysInMonth(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1)}`

type Query = ReturnType<ReturnType<SupabaseClient['from']>['select']>

/** Logs and skip history kept between loads. */
interface Cache {
  /** The groups it was filled for: joining one reveals older rows, so then it starts over. */
  groups: string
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
  private cache: Cache | null = null
  /** Every month asked for so far. */
  private wanted = new Set<string>()
  /** The day video streaks count up to. */
  private today: E.ISODate = E.getEffectiveToday()
  private running: Promise<World> | null = null
  private waiting: Promise<World> | null = null

  constructor(client: SupabaseClient, userId: string) {
    this.client = client
    this.userId = userId
  }

  private async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args)
    if (error) throw fail('', { code: error.code, message: error.message || `${fn} failed` })
    return data as T
  }

  /** Every row of a query, a page at a time. `orderBy` must be unique per row, or pages could overlap. */
  private async fetchAll<T>(table: string, orderBy: string[], narrow: (q: Query) => Query = (q) => q): Promise<T[]> {
    const rows: T[] = []
    for (let from = 0; ; from += PAGE) {
      let q = narrow(this.client.from(table).select('*'))
      for (const column of orderBy) q = q.order(column, { ascending: true })
      const { data, error } = await q.range(from, from + PAGE - 1)
      if (error) throw fail(`${table}: `, error)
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
      // months ahead, and one I said no to is still mine to accept.
      this.fetchAll<RescueRequest>('rescue_requests', ['created_at', 'id'], (q) => {
        const ahead = `status.eq.OPEN,request_date.gte.${E.getEffectiveToday()}`
        return q.or(months.length > 0 ? `${ahead},and(request_date.gte.${months[0]}-01,request_date.lte.${monthEnd(months[months.length - 1])})` : ahead)
      }),
      this.client.from('app_config').select('*').maybeSingle(),
      this.client.from('notifications').select('*').order('id', { ascending: false }).limit(NOTIFICATION_ROWS),
      this.rpc<PlayerVideos[]>('video_stats', { p_today: this.today }),
    ])
    const [groupMembers, players, accounts, wallets, rescues, config, bell, videos] = small
    if (bell.error) throw fail('notifications: ', bell.error)
    const cache = await this.refresh(groups.map((g) => g.id).sort().join(), months)
    const settings = config.data as { preview_mode?: boolean; push_public_key?: string | null } | null
    return {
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
      videos,
      previewWindowOpen: Boolean(settings?.preview_mode) || E.getEffectiveToday() < E.CHALLENGE_START,
      pushKey: settings?.push_public_key ?? null,
      months: [...cache.months],
    }
  }

  /** Brings the cache up to date: whole months it doesn't have yet, and changed rows for the rest. */
  private async refresh(groups: string, months: string[]): Promise<Cache> {
    const old = this.cache?.groups === groups ? this.cache : null
    const lastId = old ? Math.max(0, ...old.ledger.keys()) : 0
    const since = old?.newest ? new Date(Date.parse(old.newest) - OVERLAP_MS).toISOString() : null
    const missing = months.filter((m) => !since || !old?.months.has(m))
    const mine = this.client.from('skip_transactions').select('*').eq('user_id', this.userId)
    const [ledger, changed, ...fresh] = await Promise.all([
      lastId > 0 ? mine.gt('id', lastId).order('id', { ascending: true }) : mine.order('id', { ascending: false }).limit(LEDGER_ROWS),
      // The first time, from any month: rest days that are scheduled, because every one of them sets skips aside, and
      // my own days that still need a video.
      this.fetchLogs((q) =>
        since
          ? q.gte('updated_at', since)
          : q.or(
              `and(skip_planned.eq.true,status.eq.PENDING),and(user_id.eq.${this.userId},video_posted.eq.false,status.in.(CLEARED,SPECIAL_CLEARED,SKIPPED,SAVED))`,
            ),
      ),
      ...missing.map((m) => this.fetchLogs((q) => q.gte('log_date', `${m}-01`).lte('log_date', monthEnd(m)))),
    ])
    if (ledger.error) throw fail('skip_transactions: ', ledger.error)
    const next: Cache = {
      groups,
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
    return { ...world, logs, rescues, transactions, months: null }
  }

  subscribe(onChange: () => void) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const bump = () => {
      clearTimeout(timer)
      timer = setTimeout(onChange, 250)
    }
    const channel = this.client.channel('harder-everyday-sync')
    for (const table of ['daily_logs', 'profiles', 'monthly_wallets', 'rescue_requests', 'groups', 'group_members', 'group_players', 'notifications']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, bump)
    }
    channel.subscribe()
    return () => {
      clearTimeout(timer)
      void this.client.removeChannel(channel)
    }
  }

  async ensureWallets(yearMonth: string) {
    await this.rpc('ensure_wallets_for_month', { p_year_month: yearMonth })
  }

  async closeOverdueDays() {
    await this.rpc('close_overdue_days')
  }

  async logWorkout(input: LogWorkoutInput): Promise<ActionResult> {
    const v = input.values
    const res = await this.rpc<{ status: E.LogStatus; special_bonus: number; also?: { group_id: string }[] }>('log_workout', {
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
      p_also_group_ids: input.alsoGroupIds ?? null,
    })
    return { status: res?.status, specialBonus: Number(res?.special_bonus ?? 0), also: (res?.also ?? []).map((x) => x.group_id) }
  }

  async copyWorkout(date: E.ISODate, fromGroupId: string, toGroupId: string) {
    await this.rpc('copy_workout', { p_date: date, p_from_group_id: fromGroupId, p_to_group_id: toGroupId })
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

  async selfClearGraceDay(groupId: string, date: E.ISODate, note: string, proofPosted: boolean) {
    await this.rpc('self_clear_grace_day', { p_group_id: groupId, p_date: date, p_note: note, p_proof_posted: proofPosted })
  }

  async setDayComment(groupId: string, date: E.ISODate, text: string) {
    await this.rpc('set_day_comment', { p_group_id: groupId, p_date: date, p_comment: text })
  }

  async requestRescue(date: E.ISODate, groupId: string) {
    return this.rpc<string>('request_rescue', { p_date: date, p_group_id: groupId })
  }

  async offerHelp(targetUserId: string, date: E.ISODate, groupId: string, mode: E.RescueMode) {
    return this.rpc<RescueRequest>('offer_help', { p_target_user_id: targetUserId, p_date: date, p_group_id: groupId, p_mode: mode })
  }

  async answerHelp(requestId: string, accept: boolean) {
    await this.rpc('answer_help', { p_request_id: requestId, p_accept: accept })
  }

  async cancelRescue(requestId: string) {
    await this.rpc('cancel_rescue', { p_request_id: requestId })
  }

  async completeRescueSolo(requestId: string): Promise<ActionResult> {
    await this.rpc('complete_rescue_solo', { p_request_id: requestId })
    return { message: 'You helped a friend! +1 reserved skip' }
  }

  async completeRescueCoop(requestId: string): Promise<ActionResult> {
    await this.rpc('complete_rescue_coop', { p_request_id: requestId })
    return { message: 'Co-op complete! The helped friend picks who gets the +1 skip' }
  }

  async rescueMissedDay(groupId: string, targetUserId: string, date: E.ISODate, mode: E.RescueMode) {
    return this.rpc<RescueRequest>('rescue_missed_day', { p_group_id: groupId, p_target_user_id: targetUserId, p_date: date, p_mode: mode })
  }

  async awardCoopSkip(requestId: string, recipientId: string) {
    await this.rpc('award_coop_skip', { p_request_id: requestId, p_recipient_id: recipientId })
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
    await this.client.auth.signOut()
  }
}
