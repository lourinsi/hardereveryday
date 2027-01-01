import { ChevronRight, HeartHandshake } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import type { ISODate } from '../lib/harderEveryday'
import { badgeFor, canHelp, doneCount, findLogIn, friendsOf, helpingOn, savableDay, whyNoMoreHelping, whyNoMoreSaves, type Badge } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { FriendSheet } from './FriendSheet'
import { InviteNudge, NoGroupCard } from './GroupSwitcher'
import { RescueSheet } from './RescueSheet'
import { SaveDayButton } from './SaveDay'
import { ChunkyButton } from './ui'

/** Someone's day as a ring around their picture, with an emoji on it. */
const RING: Record<Badge, { icon: string; ring: string }> = {
  CLEARED: { icon: '✅', ring: 'border-mint-pop' },
  SPECIAL: { icon: '🌟', ring: 'border-violet-400' },
  RESTING: { icon: '😴', ring: 'border-slate-300' },
  SAVED: { icon: '🤝', ring: 'border-sky-pop' },
  SOS: { icon: '🆘', ring: 'border-sos' },
  HELP: { icon: '🤝', ring: 'border-dashed border-sky-pop' },
  NOT_YET: { icon: '⏳', ring: 'border-line-strong' },
  MISSED: { icon: '❌', ring: 'border-sos' },
  ELIMINATED: { icon: '🍕', ring: 'border-dashed border-slate-300' },
  READY: { icon: '🎒', ring: 'border-line' },
  BEFORE: { icon: '👋', ring: 'border-dashed border-slate-300' },
}

const Corner = ({ icon, className }: { icon: string; className: string }) => (
  <span className={cx('absolute grid size-6 place-items-center rounded-full bg-white text-[13px] leading-none shadow-[0_1px_3px_rgba(43,35,64,0.25)]', className)}>{icon}</span>
)

/** My friends' day on Today, at a glance: who is done, and who needs someone. The Friends tab has the rest. */
export function FriendsStrip({ date }: { date: ISODate }) {
  const { snapshot, me, today, activeGroup, canPlan, setTab } = useApp()
  const [open, setOpen] = useState<Profile | null>(null)
  const [helping, setHelping] = useState<Profile | null>(null)
  if (!activeGroup) return <NoGroupCard />
  const friends = friendsOf(snapshot)
  if (friends.length === 0) return <InviteNudge />
  const { done, total } = doneCount(snapshot, date, today, false)
  const badgeOf = (p: Profile) => badgeFor(snapshot, p, date, today)
  const helpable = (p: Profile) => canHelp(snapshot, p, date, today) && canPlan(date)
  const offered = helpingOn(snapshot, me.id, date).map((r) => r.target_user_id)
  /** As long as the month's limit isn't used up, theirs or mine: nobody "needs me" when there is nothing I can do. */
  const within = (p: Profile, day: ISODate, late: boolean) => !whyNoMoreSaves(snapshot, p.id, day, late) && !whyNoMoreHelping(snapshot, day)
  const sos = (p: Profile) => badgeOf(p) === 'SOS' && helpable(p) && !offered.includes(p.id) && within(p, date, false)
  const savable = (p: Profile) => {
    const day = savableDay(snapshot, p, today)
    return !!day && within(p, day, true)
  }
  const needy = friends.filter((p) => sos(p) || savable(p))
  return (
    <section data-tour="friends" className="card space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold sm:text-xl">🤝 Friends</h2>
        <button type="button" onClick={() => setTab('friends')} className="btn-press inline-flex items-center gap-0.5 rounded-full bg-cream-deep py-1 pr-1.5 pl-3 text-xs font-extrabold text-ink-soft">
          {done}/{total} done <ChevronRight className="size-4" strokeWidth={3} />
        </button>
      </div>
      <ul className="flex flex-wrap justify-center gap-x-2 gap-y-3 sm:gap-x-4">
        {friends.map((p) => {
          const badge = badgeOf(p)
          const comment = !!findLogIn(snapshot, p.id, date)?.comment
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`${p.display_name}: ${BADGE_META[badge].label}${comment ? ', has a comment' : ''}`}
                onClick={() => setOpen(p)}
                className="btn-press flex w-18 flex-col items-center gap-1"
              >
                <span className={cx('relative rounded-full border-[3px] p-0.5', RING[badge].ring, badge === 'SOS' && 'pulse-ring')}>
                  <Avatar profile={p} size="md" className={cx('border-0! shadow-none!', (badge === 'BEFORE' || badge === 'ELIMINATED') && 'opacity-50')} />
                  {comment && <Corner icon="💬" className="-top-1 -left-1.5" />}
                  <Corner icon={RING[badge].icon} className="-right-1.5 -bottom-1" />
                </span>
                <span className="w-full truncate text-center font-display text-sm font-semibold">{p.display_name}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {/* Left out when there turns out to be nothing I can do for them. */}
      {needy.map((p) => (
        <div key={p.id} className="hidden flex-wrap items-center gap-x-2.5 gap-y-2 rounded-2xl bg-sos-wash p-2.5 has-[button]:flex">
          <Avatar profile={p} size="sm" />
          <span className="min-w-0 flex-1 font-display leading-tight font-semibold wrap-anywhere text-sos-ink">{p.display_name} needs you!</span>
          {sos(p) && (
            <ChunkyButton size="sm" onClick={() => setHelping(p)}>
              <HeartHandshake className="size-4" /> Help
            </ChunkyButton>
          )}
          {savable(p) && <SaveDayButton person={p} brief />}
        </div>
      ))}
      {open && (
        <FriendSheet
          profile={open}
          date={date}
          onClose={() => setOpen(null)}
          onHelp={
            helpable(open)
              ? () => {
                  setOpen(null)
                  setHelping(open)
                }
              : undefined
          }
        />
      )}
      {helping && <RescueSheet friend={helping} date={date} onClose={() => setHelping(null)} />}
    </section>
  )
}
