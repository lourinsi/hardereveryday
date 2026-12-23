import { HeartHandshake, Video, VideoOff } from 'lucide-react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { badgeFor, findLogIn, nameOf, rescueForTarget, summaryOfLog, walletOf } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { Pill } from './ui'

export function FriendCard({ profile, date, onSave }: { profile: Profile; date: E.ISODate; onSave?: (p: Profile) => void }) {
  const { snapshot, today, me, canLog } = useApp()
  const badge = badgeFor(snapshot, profile, date, today)
  const meta = BADGE_META[badge]
  const log = findLogIn(snapshot, profile.id, date)
  const rescue = rescueForTarget(snapshot, profile.id, date)
  const wallet = walletOf(snapshot, profile.id, date)
  const summary = summaryOfLog(log)
  const settled = E.isSettledStatus(log?.status)
  const canHelp = badge === 'SOS' && E.unlocksActive(date) && profile.id !== me.id && canLog(date)
  const sosLabel = badge === 'SOS' && wallet.expiringLeft + wallet.banked > 0 ? '🆘 Not enough skips!' : meta.label

  return (
    <article
      className={cx(
        'relative flex min-h-[10.5rem] flex-col items-center rounded-3xl border-[3px] bg-white px-3 pt-5 pb-3 text-center shadow-[0_4px_0_0_var(--color-line)]',
        meta.border,
        badge === 'SOS' && 'animate-pulse-soft bg-sos-wash/40',
      )}
    >
      <div className="absolute -top-3 left-1/2 -translate-x-1/2">
        <Pill tone={meta.tone}>{badge === 'SOS' ? sosLabel : meta.label}</Pill>
      </div>
      <div className="flex items-center gap-2">
        <Avatar profile={profile} size="md" />
        <span className="truncate font-display text-xl font-semibold">{profile.id === me.id ? 'You' : profile.display_name}</span>
      </div>
      <div className="mt-2 flex min-h-[2.5rem] flex-col items-center justify-center gap-1 text-[13px] leading-tight font-bold text-ink">
        {badge === 'SPECIAL' && (
          <span className="rounded-lg border-2 border-violet-300 bg-violet-50 px-2 py-0.5 text-xs text-violet-700">⭐ Special Event · +3 Skips!</span>
        )}
        {(badge === 'CLEARED' || badge === 'SPECIAL') && <span>{summary || 'Workout logged'}</span>}
        {badge === 'RESTING' && (
          <span>
            Used {(log?.expiring_skips_used ?? 0) + (log?.banked_skips_used ?? 0)} skip
            {(log?.expiring_skips_used ?? 0) + (log?.banked_skips_used ?? 0) === 1 ? '' : 's'}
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
            ⚠️ {E.unlocksActive(date) ? 'Needs help today!' : 'Must clear today!'}
          </span>
        )}
        {badge === 'NOT_YET' && summary && (
          <span className="text-ink-soft">
            {log?.mode === 'SPECIAL_EVENT' ? '⭐ Special so far: ' : 'So far: '}
            {summary}
          </span>
        )}
        {badge === 'NOT_YET' && !summary && <span className="text-ink-soft">No log yet</span>}
        {badge === 'ELIMINATED' && <span className="text-ink-soft">Owes the group libre food</span>}
        {badge === 'READY' && <span className="text-ink-soft">{date < E.CHALLENGE_START ? 'Waiting for Jan 1' : 'Upcoming'}</span>}
      </div>
      <div className="mt-auto flex items-center gap-2 pt-2">
        {settled &&
          (log?.video_posted ? (
            <span className="inline-flex items-center gap-1 rounded-lg border-2 border-mint-pop/40 bg-mint-wash px-2 py-1 text-[11px] font-extrabold text-mint-deep" title="GC video posted">
              <Video className="size-4" /> GC
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1 rounded-lg border-2 border-line bg-cream px-2 py-1 text-[11px] font-extrabold text-ink-soft"
              title={log?.missed_video_reason ? `Reason: ${log.missed_video_reason}` : 'No GC video yet'}
            >
              <VideoOff className="size-4" /> {log?.missed_video_reason ? 'Excused' : 'No video'}
            </span>
          ))}
        {canHelp && onSave && (
          <button
            type="button"
            onClick={() => onSave(profile)}
            className="btn-press inline-flex items-center gap-1.5 rounded-2xl border-2 border-white bg-gradient-to-b from-coral to-tangerine px-3 py-2 font-display text-sm font-semibold text-white uppercase shadow-[0_4px_0_0_#e05a4a]"
          >
            <HeartHandshake className="size-4" /> Save {profile.display_name}
          </button>
        )}
      </div>
    </article>
  )
}
