import { CalendarDays } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { badgeFor, reservedBreakdown, skipsUsedText } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META, dayMeta } from './badgeMeta'
import { RescuesUsed, StatusPills } from './PlayerBadges' // PICTURE/VIDEO OFF: VideoStreak
import { MonthSkipsStrip, PerfectMonthNote, ScheduledSkipsButton } from './SkipBadges' // PICTURE/VIDEO OFF: VideoMonthNote
import { ChunkyButton, Pill, Sheet } from './ui'

/** Someone in the group: their skips, their month so far, and the way to their calendar. Read-only. */
export function FriendSheet({ profile, date, onClose }: { profile: Profile; date: E.ISODate; onClose: () => void }) {
  const { snapshot, me, today, isLoaded, openPersonCalendar } = useApp()
  const isMe = profile.id === me.id
  const who = isMe ? 'You' : profile.display_name
  const month = E.parseISODate(date).monthIndex
  const ym = E.yearMonthOf(date)
  const { owned, held, free } = reservedBreakdown(snapshot, profile.id, today)
  const logs = snapshot.logs.filter((l) => l.user_id === profile.id && E.yearMonthOf(l.log_date) === ym)
  const count = (...s: E.LogStatus[]) => logs.filter((l) => s.includes(l.status)).length
  const rests = logs.filter((l) => l.status === 'SKIPPED').sort((a, b) => a.log_date.localeCompare(b.log_date))
  const badge = BADGE_META[badgeFor(snapshot, profile, date, today)]
  return (
    <Sheet open onClose={onClose} title={isMe ? 'Your game' : `${profile.display_name}'s game`}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Avatar profile={profile} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-xl font-semibold">{who}</div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <Pill tone={badge.tone}>{badge.label}</Pill>
              <span className="text-xs font-bold text-ink-soft">{E.formatWeekdayDate(date)}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPills person={profile} />
          {/* PICTURE/VIDEO OFF: <VideoStreak person={profile} /> */}
          <RescuesUsed person={profile} date={date} />
        </div>

        <section aria-label="Skips" className="space-y-2 rounded-2xl bg-cream p-3 text-center">
          <div className="font-display text-lg font-semibold text-amber-ink">
            🪙 {free} reserved skip{free === 1 ? '' : 's'}
            {held > 0 && <span className="block text-xs font-bold text-ink-soft">{owned} owned · {held} set aside for rest days</span>}
          </div>
          <MonthSkipsStrip userId={profile.id} month={month} />
          <PerfectMonthNote userId={profile.id} date={date} />
          {/* PICTURE/VIDEO OFF: <VideoMonthNote userId={profile.id} date={date} /> */}
          {/* Mine are in the header, where they can be cancelled. */}
          {!isMe && <ScheduledSkipsButton person={profile} className="px-4! py-1.5! text-sm!" />}
        </section>

        {isLoaded(date) && (
          <section>
            <h4 className="font-display font-semibold">{E.MONTH_NAMES[month]}</h4>
            <p className="text-sm font-bold text-ink-soft">
              ✅ {count('CLEARED', 'SPECIAL_CLEARED')} worked out · 😴 {rests.length} rested · 🤝 {count('SAVED')} helped
              {count('MISSED') > 0 && ` · ❌ ${count('MISSED')} missed`}
            </p>
            {rests.length > 0 && (
              <ul className="mt-2 space-y-1">
                {rests.map((l) => (
                  <li key={l.log_date} className="flex justify-between gap-2 rounded-xl bg-cream px-3 py-1.5 text-sm font-bold">
                    <span>
                      {dayMeta(l)?.icon} {E.formatWeekdayDate(l.log_date)}
                      {l.resolved_via === 'auto_skip' && ' · auto'}
                      {(l.resolved_via === 'pulled_scheduled_skip' || l.resolved_via === 'missed_skip') && ' · missed'}
                    </span>
                    <span className="text-right text-ink-soft">{skipsUsedText(l.expiring_skips_used, l.banked_skips_used)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <ChunkyButton
          tone="sky"
          className="w-full"
          onClick={() => {
            onClose()
            openPersonCalendar(profile.id)
          }}
        >
          <CalendarDays className="size-5" /> View {isMe ? 'your' : `${profile.display_name}'s`} calendar
        </ChunkyButton>
      </div>
    </Sheet>
  )
}
