import { HeartHandshake } from 'lucide-react' // PICTURE/VIDEO OFF: Video, VideoOff
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { badgeFor, canHelp, findLogIn, firstDayOf, helpingOn, isOwner, logIn } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META, dayMeta } from './badgeMeta'
import { CommentText } from './DayComment'
import { DayResult } from './DayResult'
import { FriendSheet } from './FriendSheet'
import { ReinstateButton, StatusPills } from './PlayerBadges' // PICTURE/VIDEO OFF: VideoStreak
import { SaveDayButton } from './SaveDay'
import { Pill } from './ui'

const DOT: Record<E.LogStatus, string> = {
  CLEARED: 'bg-mint-pop',
  SPECIAL_CLEARED: 'bg-violet-400',
  SKIPPED: 'bg-slate-300',
  SAVED: 'bg-sky-pop',
  MISSED: 'bg-sos',
  PENDING: 'bg-white border border-line-strong',
}

/** One person on the Friends tab: their day, their last two weeks, and what I can do for them. Tapping it shows the rest. */
export function FriendCard({ profile: p, date, onHelp }: { profile: Profile; date: E.ISODate; onHelp: (p: Profile) => void }) {
  const { snapshot, world, me, today, isLive, canPlan } = useApp()
  const [open, setOpen] = useState(false)
  const badge = badgeFor(snapshot, p, date, today)
  const meta = BADGE_META[badge]
  const log = findLogIn(snapshot, p.id, date)
  const helpable = canHelp(snapshot, p, date, today) && canPlan(date)
  /** They haven't said yes or no yet. */
  const offered = helpingOn(snapshot, me.id, date).some((r) => r.target_user_id === p.id)
  const days = Array.from({ length: 14 }, (_, i) => E.addDays(date, i - 13)).filter((d) => E.isInChallenge(d) && (d >= firstDayOf(p) || E.isWorkoutDone(logIn(snapshot, snapshot.groupId, p.id, d)?.status)))
  return (
    <article className={cx('card relative flex flex-col gap-2.5 p-3', badge === 'SOS' && 'pulse-ring border-sos!')}>
      <div className="flex items-center gap-2">
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="btn-press flex min-w-0 flex-1 items-center gap-3 text-left">
          <span aria-hidden="true">
            <Avatar profile={p} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="max-w-full truncate font-display text-lg leading-tight font-semibold">{p.id === me.id ? 'You' : p.display_name}</span>
              {isOwner(world, snapshot.groupId, p.id) && (
                <span role="img" aria-label="Owner" title="Owner">
                  👑
                </span>
              )}
              <StatusPills person={p} brief />
            </span>
            <span className="block text-sm font-bold text-ink-soft empty:hidden">
              <DayResult person={p} date={date} />
            </span>
          </span>
        </button>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <Pill tone={meta.tone}>{meta.label}</Pill>
          {/* PICTURE/VIDEO OFF
          {log && E.isSettledStatus(log.status) && (log.video_posted ? <Video className="size-4 text-mint-deep" /> : lacksVideo(log) && <VideoOff className="size-4 text-ink-soft" />)}
          <VideoStreak person={p} mini />
          */}
          {helpable && (
            <button
              type="button"
              data-tour="help"
              aria-label={offered ? `You offered to help ${p.display_name}` : `Help ${p.display_name}`}
              onClick={() => onHelp(p)}
              className={cx(
                'btn-press inline-flex min-h-8 items-center gap-1.5 rounded-full border-2 px-3 font-display text-sm font-semibold',
                // Loud only when they can't rest: otherwise it's an offer, not an emergency.
                badge === 'SOS' && !offered ? 'border-white bg-gradient-to-b from-coral to-tangerine text-white shadow-[0_3px_0_0_#e05a4a]' : 'border-line bg-white text-sky-ink shadow-[0_3px_0_0_var(--color-line)]',
              )}
            >
              <HeartHandshake className="size-4" /> {offered ? 'Offered ✓' : 'Help'}
            </button>
          )}
        </div>
      </div>
      {log?.comment && <CommentText text={'💬 ' + log.comment} className="line-clamp-3 px-1 text-sm font-semibold" />}
      {days.length > 1 && (
        <div role="img" aria-label={`Last ${days.length} days`} className="flex items-center gap-1 px-1">
          {days.map((d) => {
            const l = logIn(snapshot, snapshot.groupId, p.id, d)
            return (
              <span
                key={d}
                title={`${E.formatShortDate(d)}: ${dayMeta(l, isLive(d))?.words ?? 'nothing logged'}`}
                className={cx('h-2 flex-1 rounded-full', l ? DOT[l.status] : 'bg-cream-deep', d === date && 'ring-2 ring-sky-pop ring-offset-1')}
              />
            )
          })}
        </div>
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        <SaveDayButton person={p} />
        <ReinstateButton person={p} />
      </div>
      {open && (
        <FriendSheet
          profile={p}
          date={date}
          onClose={() => setOpen(false)}
          onHelp={
            helpable
              ? () => {
                  setOpen(false)
                  onHelp(p)
                }
              : undefined
          }
        />
      )}
    </article>
  )
}
