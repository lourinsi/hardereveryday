import { HeartHandshake } from 'lucide-react' // PICTURE/VIDEO OFF: Video, VideoOff
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { badgeFor, canHelp, findLogIn, firstDayOf, helpersOf, nameOf, rescueForTarget, summaryOfLog } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { CommentText } from './DayComment'
import { FriendSheet } from './FriendSheet'
import { StatusPills } from './PlayerBadges' // PICTURE/VIDEO OFF: VideoStreak
import { SaveDayButton } from './SaveDay'
import { ScheduledSkipsButton } from './SkipBadges'
import { Pill } from './ui'

/** How a day off came about, before the number of skips it used. */
const RESTED: Partial<Record<E.ResolvedVia, string>> = { auto_skip: '⏰ Auto-skipped,', pulled_scheduled_skip: '🪝 Missed,', missed_skip: '🪙 Missed,' }

export function FriendCard({ profile, date, onHelp }: { profile: Profile; date: E.ISODate; onHelp?: (p: Profile) => void }) {
  const { snapshot, today, me, canPlan } = useApp()
  const [open, setOpen] = useState(false)
  const badge = badgeFor(snapshot, profile, date, today)
  const meta = BADGE_META[badge]
  const log = findLogIn(snapshot, profile.id, date)
  const rescue = rescueForTarget(snapshot, profile.id, date)
  const summary = summaryOfLog(log)
  const used = (log?.expiring_skips_used ?? 0) + (log?.banked_skips_used ?? 0)
  const helpable = canHelp(snapshot, profile, date, today) && canPlan(date)

  return (
    <article
      className={cx(
        'relative flex min-h-[10.5rem] flex-col items-center rounded-3xl border-[3px] bg-white px-3 pt-5 pb-3 text-center shadow-[0_4px_0_0_var(--color-line)]',
        meta.border,
        badge === 'SOS' && 'pulse-ring bg-sos-wash/40',
      )}
    >
      <div className="absolute -top-3 left-1/2 -translate-x-1/2">
        <Pill tone={meta.tone}>{meta.label}</Pill>
      </div>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${profile.id === me.id ? 'Your' : `${profile.display_name}'s`} skips and calendar`}
        onClick={() => setOpen(true)}
        className="btn-press flex max-w-full flex-col items-center"
      >
        <span className="flex max-w-full items-center gap-2">
          <Avatar profile={profile} size="md" />
          <span className="truncate font-display text-xl font-semibold">{profile.id === me.id ? 'You' : profile.display_name}</span>
        </span>
        <span className="mt-1 text-[11px] font-extrabold text-sky-ink">📅 Skips &amp; calendar</span>
      </button>
      <div className="mt-1 flex flex-wrap justify-center gap-1 empty:hidden">
        <StatusPills person={profile} brief />
      </div>
      {profile.id !== me.id && (
        <ScheduledSkipsButton person={profile} className="mt-1.5 max-w-full px-2! text-[11px]! whitespace-normal!" />
      )}
      <div className="mt-2 flex min-h-[2.5rem] flex-col items-center justify-center gap-1 text-[13px] leading-tight font-bold text-ink">
        {badge === 'SPECIAL' && (
          <span className="rounded-lg border-2 border-violet-300 bg-violet-50 px-2 py-0.5 text-xs text-violet-700">⭐ Special Event · +3 Skips!</span>
        )}
        {(badge === 'CLEARED' || badge === 'SPECIAL') && <span>{summary || 'Workout logged'}</span>}
        {badge === 'RESTING' && (
          <span>
            {(log && RESTED[log.resolved_via ?? 'skip']) ?? 'Used'} {used} skip{used === 1 ? '' : 's'}
          </span>
        )}
        {badge === 'SAVED' && rescue && (
          <span>
            Carried by {nameOf(snapshot, rescue.savior_1_id)}
            {rescue.savior_2_id && ` + ${nameOf(snapshot, rescue.savior_2_id)}`}
          </span>
        )}
        {badge === 'SOS' && (
          <span className="rounded-lg border-2 border-amber-pop/60 bg-amber-wash px-2 py-0.5 text-xs text-amber-ink">
            ⚠️ Needs help today!
          </span>
        )}
        {(badge === 'NOT_YET' || badge === 'HELP') && summary && (
          <span className="text-ink-soft">
            {log?.mode === 'SPECIAL_EVENT' ? '⭐ Special so far: ' : 'So far: '}
            {summary}
          </span>
        )}
        {badge === 'NOT_YET' && !summary && <span className="text-ink-soft">No log yet</span>}
        {badge === 'HELP' && !summary && rescue && (
          <span className="text-ink-soft">{rescue.savior_1_id ? `From ${helpersOf(rescue).map((id) => nameOf(snapshot, id, 'you')).join(' and ')}` : 'Needs a helper'}</span>
        )}
        {badge === 'ELIMINATED' && <span className="text-ink-soft">Owes the group libre food</span>}
        {badge === 'BEFORE' && <span className="text-ink-soft">First day: {E.formatShortDate(firstDayOf(profile))}</span>}
        {badge === 'READY' && <span className="text-ink-soft">{date < E.CHALLENGE_START ? 'Waiting for Jan 1' : 'Upcoming'}</span>}
      </div>
      {log?.comment && <CommentText text={'💬 ' + log.comment} className="mt-1 line-clamp-3 w-full text-xs font-semibold text-ink-soft" />}
      <div className="mt-auto flex flex-wrap items-center justify-center gap-2 pt-2">
        {/* PICTURE/VIDEO OFF
        {log && E.isSettledStatus(log.status) && log.video_posted && (
          <span className="inline-flex items-center gap-1 rounded-lg border-2 border-mint-pop/40 bg-mint-wash px-2 py-1 text-[11px] font-extrabold text-mint-deep" title="GC picture/video posted">
            <Video className="size-4" /> GC
          </span>
        )}
        {log && lacksVideo(log) && (
          <span className="inline-flex items-center gap-1 rounded-lg border-2 border-line bg-cream px-2 py-1 text-[11px] font-extrabold text-ink-soft" title="No GC picture/video yet">
            <VideoOff className="size-4" /> No pic/video
          </span>
        )}
        <VideoStreak person={profile} mini />
        */}
        <SaveDayButton person={profile} brief />
        {helpable && onHelp && (
          <button
            type="button"
            data-tour="help"
            onClick={() => onHelp(profile)}
            className={cx(
              'btn-press inline-flex items-center gap-1.5 rounded-2xl border-2 px-3 py-2 font-display text-sm font-semibold uppercase',
              // Loud only when they can't rest: otherwise it's an offer, not an emergency.
              badge === 'SOS'
                ? 'border-white bg-gradient-to-b from-coral to-tangerine text-white shadow-[0_4px_0_0_#e05a4a]'
                : 'border-line bg-white text-sky-ink shadow-[0_3px_0_0_var(--color-line)]',
            )}
          >
            <HeartHandshake className="size-4" /> Help {profile.display_name}
          </button>
        )}
      </div>
      {open && <FriendSheet profile={profile} date={date} onClose={() => setOpen(false)} />}
    </article>
  )
}
