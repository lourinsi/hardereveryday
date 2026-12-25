/**
 * Live backend: reads the tables (RLS returns only me and people I share a group
 * with) and performs every mutation through the SECURITY DEFINER RPCs in schema.sql.
 * Realtime postgres_changes trigger a debounced reload.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import * as E from './harderEveryday'
import {
  BackendError,
  type ActionResult,
  type Backend,
  type DailyLog,
  type Group,
  type GroupMember,
  type LogWorkoutInput,
  type MonthlyWallet,
  type Profile,
  type ProfilePatch,
  type RescueRequest,
  type SkipTransaction,
  type Snapshot,
} from './types'

const PAGE = 1000

export class SupabaseBackend implements Backend {
  readonly mode = 'supabase' as const
  private client: SupabaseClient
  private userId: string

  constructor(client: SupabaseClient, userId: string) {
    this.client = client
    this.userId = userId
  }

  private async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args)
    if (error) throw new BackendError(error.message || `${fn} failed`)
    return data as T
  }

  private async fetchAll<T>(table: string, orderBy: string): Promise<T[]> {
    const rows: T[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from(table)
        .select('*')
        .order(orderBy, { ascending: true })
        .range(from, from + PAGE - 1)
      if (error) {
        // The database is older than this build (table missing from the API or from Postgres).
        if (error.code === 'PGRST205' || error.code === '42P01') throw new BackendError(`the ${table} table is missing — re-run supabase/schema.sql`)
        throw new BackendError(`${table}: ${error.message}`)
      }
      rows.push(...((data ?? []) as T[]))
      if (!data || data.length < PAGE) return rows
    }
  }

  async load(): Promise<Snapshot> {
    const [groups, groupMembers, profiles, wallets, logs, rescues, txRes, cfgRes] = await Promise.all([
      this.fetchAll<Group>('groups', 'created_at'),
      this.fetchAll<GroupMember>('group_members', 'joined_at'),
      this.fetchAll<Profile>('profiles', 'created_at'),
      this.fetchAll<MonthlyWallet>('monthly_wallets', 'year_month'),
      this.fetchAll<DailyLog>('daily_logs', 'log_date'),
      this.fetchAll<RescueRequest>('rescue_requests', 'created_at'),
      this.client.from('skip_transactions').select('*').eq('user_id', this.userId).order('id', { ascending: false }).limit(500),
      this.client.from('app_config').select('preview_mode').maybeSingle(),
    ])
    if (txRes.error) throw new BackendError(`skip_transactions: ${txRes.error.message}`)
    const previewMode = Boolean((cfgRes.data as { preview_mode?: boolean } | null)?.preview_mode)
    return {
      meId: this.userId,
      groups,
      groupMembers,
      profiles,
      wallets,
      logs: logs.map((l) => ({ ...l, distance_km: Number(l.distance_km) })),
      rescues,
      transactions: ((txRes.data ?? []) as SkipTransaction[]).reverse(),
      previewWindowOpen: previewMode || E.manilaToday() < E.CHALLENGE_START,
    }
  }

  subscribe(onChange: () => void) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const bump = () => {
      clearTimeout(timer)
      timer = setTimeout(onChange, 250)
    }
    const channel = this.client.channel('harder-everyday-sync')
    for (const table of ['daily_logs', 'profiles', 'monthly_wallets', 'rescue_requests', 'groups', 'group_members']) {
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
    const res = await this.rpc<{ status: E.LogStatus; special_bonus: number }>('log_workout', {
      p_date: input.date,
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

  async spendSkip(date: E.ISODate): Promise<ActionResult> {
    const res = await this.rpc<{ cost: number }>('use_skip', { p_date: date })
    const cost = res?.cost ?? 1
    return { status: 'SKIPPED', message: `Rest day! −${cost} skip${cost > 1 ? 's' : ''}` }
  }

  async setSkipPlanned(date: E.ISODate, planned: boolean) {
    await this.rpc('set_skip_planned', { p_date: date, p_planned: planned })
  }

  async setVideoPosted(date: E.ISODate, posted: boolean) {
    await this.rpc('set_video_posted', { p_date: date, p_posted: posted })
  }

  async setMissedVideoReason(date: E.ISODate, reason: string) {
    await this.rpc('set_missed_video_reason', { p_date: date, p_reason: reason })
  }

  async requestRescue(targetUserId: string, date: E.ISODate, groupId: string) {
    return this.rpc<string>('request_rescue', { p_target_user_id: targetUserId, p_date: date, p_group_id: groupId })
  }

  async claimRescue(requestId: string, mode: E.RescueMode) {
    await this.rpc('claim_rescue', { p_request_id: requestId, p_mode: mode })
  }

  async cancelRescue(requestId: string) {
    await this.rpc('cancel_rescue', { p_request_id: requestId })
  }

  async completeRescueSolo(requestId: string): Promise<ActionResult> {
    await this.rpc('complete_rescue_solo', { p_request_id: requestId })
    return { message: 'Rescue complete! +1 reserved skip' }
  }

  async completeRescueCoop(requestId: string): Promise<ActionResult> {
    await this.rpc('complete_rescue_coop', { p_request_id: requestId })
    return { message: 'Co-op rescue complete! The saved friend picks who gets the +1 skip' }
  }

  async awardCoopSkip(requestId: string, recipientId: string) {
    await this.rpc('award_coop_skip', { p_request_id: requestId, p_recipient_id: recipientId })
  }

  async confirmThankYou(requestId: string, fb: boolean, ig: boolean) {
    await this.rpc('confirm_thank_you', { p_request_id: requestId, p_fb: fb, p_ig: ig })
  }

  async updateProfile(patch: ProfilePatch) {
    await this.rpc('update_profile', {
      p_display_name: patch.display_name ?? null,
      p_avatar_emoji: patch.avatar_emoji ?? null,
      p_avatar_color: patch.avatar_color ?? null,
    })
  }

  async adminSetStatus(userId: string, status: E.MemberStatus) {
    await this.rpc('admin_set_member_status', { p_user_id: userId, p_status: status })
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
    await this.client.auth.signOut()
  }
}
