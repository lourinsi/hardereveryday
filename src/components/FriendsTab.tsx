import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react' // PICTURE/VIDEO OFF: Video, VideoOff
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { badgeFor, findLogIn, firstDayOf, isOwner, missionOfLog, reservedBreakdown, skipsUsedText, summaryOfLog, unitsOfLog } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META, dayMeta, dayWords } from './badgeMeta'
import { DayLoading } from './DayLoading'
import { CommentText } from './DayComment'
import { DemoSosButtons } from './DemoSosButtons'
import { FriendsStrip } from './FriendsStrip'
import { GroupSwitcher, NoGroupCard } from './GroupSwitcher'
import { ReinstateButton, RescuesUsed, StatusPills } from './PlayerBadges' // PICTURE/VIDEO OFF: VideoStreak
import { RescueBoard, UpcomingHelp } from './RescueBoard'
import { HelpFriendButton } from './RescueSheet'
import { SaveDayButton } from './SaveDay'
import { MonthSkipsChip, ScheduledSkipsButton } from './SkipBadges'
import { Badge, Pill, SectionTitle } from './ui'

const DOT: Record<E.LogStatus, string> = {
  CLEARED: 'bg-mint-pop',
  SPECIAL_CLEARED: 'bg-violet-400',
  SKIPPED: 'bg-slate-300',
  SAVED: 'bg-sky-pop',
  MISSED: 'bg-sos',
  PENDING: 'bg-white border-2 border-line-strong',
}

function MemberRow({ p, date }: { p: Profile; date: E.ISODate }) {
  const { snapshot, world, me, today, isLive, openPersonCalendar } = useApp()
  const log = findLogIn(snapshot, p.id, date)
  const badge = badgeFor(snapshot, p, date, today)
  const meta = BADGE_META[badge]
  const history = Array.from({ length: 14 }, (_, i) => E.addDays(date, i - 13)).filter((d) => E.isInChallenge(d) && d >= firstDayOf(p))
  return (
    <article className="card p-4">
      <div className="flex items-start gap-3">
        <Avatar profile={p} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-display text-xl font-semibold">{p.id === me.id && p.display_name.trim().toLowerCase() !== 'you' ? `${p.display_name} (you)` : p.display_name}</span>
            {isOwner(world, snapshot.groupId, p.id) && <Pill tone="amber">👑 owner</Pill>}
            <StatusPills person={p} />
          </div>
          {E.owesDays(p.status) && p.grace_deadline_date && <div className="mt-0.5 text-xs font-extrabold text-ink-soft">until {E.formatCutoff(p.grace_deadline_date)}</div>}
        </div>
        <Pill tone={meta.tone}>{meta.label}</Pill>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-ink-soft">
        <Badge tone="amber" className="rounded-full! py-0.5! font-extrabold!">
          🪙 {reservedBreakdown(snapshot, p.id, today).free} reserved
        </Badge>
        <MonthSkipsChip userId={p.id} date={date} />
        {p.id !== me.id && <ScheduledSkipsButton person={p} />}
        {/* PICTURE/VIDEO OFF: <VideoStreak person={p} /> */}
        <RescuesUsed person={p} date={date} />
        <button
          type="button"
          onClick={() => openPersonCalendar(p.id)}
          className="btn-press inline-flex items-center gap-1 rounded-full border-2 border-line bg-white px-2.5 py-0.5 text-xs font-extrabold text-sky-ink"
        >
          <CalendarDays className="size-3.5" /> {p.id === me.id ? 'Your calendar' : `${p.display_name}'s calendar`}
        </button>
        {E.isOut(p.status) && p.eliminated_reason && <span className="text-sos-ink">{p.eliminated_reason}</span>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
        <SaveDayButton person={p} />
        <ReinstateButton person={p} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-cream px-3 py-2 text-sm font-bold">
        {log && (E.isWorkoutDone(log.status) || (log.status === 'PENDING' && unitsOfLog(log) > 0)) ? (
          <span>
            {log.mode === 'SPECIAL_EVENT' && '⭐ Special Event: '}
            {log.status === 'PENDING' ? 'So far: ' : ''}
            {summaryOfLog(log)} = <b>{E.formatUnits(missionOfLog(log).family, unitsOfLog(log))}</b>
            {log.status === 'SPECIAL_CLEARED' && <span className="text-violet-700"> · +3 reserved</span>}
          </span>
        ) : log?.status === 'SKIPPED' ? (
          <span>
            {dayMeta(log)?.icon} {dayWords(log)}
            {log.expiring_skips_used + log.banked_skips_used > 0 && ` · ${skipsUsedText(log.expiring_skips_used, log.banked_skips_used)}`}
          </span>
        ) : log?.status === 'SAVED' ? (
          <span>Helped by a friend 🤝</span>
        ) : (
          <span className="text-ink-soft">{badge === 'READY' ? 'Not started' : badge === 'BEFORE' ? `First day: ${E.formatShortDate(firstDayOf(p))}` : 'Nothing logged yet'}</span>
        )}
        {/* PICTURE/VIDEO OFF
        {log && E.isSettledStatus(log.status) && (
          <span className={cx('ml-auto inline-flex items-center gap-1 text-xs', log.video_posted ? 'text-mint-deep' : 'text-ink-soft')}>
            {log.video_posted ? <Video className="size-4" /> : lacksVideo(log) && <VideoOff className="size-4" />}
            {log.video_posted ? 'GC picture/video ✓' : lacksVideo(log) && 'No picture/video'}
          </span>
        )}
        */}
      </div>
      {(log?.grace_note || log?.note) && <p className="mt-1.5 px-1 text-xs font-semibold text-ink-soft">📝 {[log.grace_note, log.note].filter(Boolean).join(' · ')}</p>}
      {log?.comment && <CommentText text={'💬 ' + log.comment} className="mt-1.5 px-1 text-sm font-semibold" />}

      {history.length > 1 && (
        <div className="mt-3 flex items-center gap-1" aria-label="Last 14 days">
          {history.map((d) => {
            const l = findLogIn(snapshot, p.id, d)
            return (
              <span
                key={d}
                title={`${E.formatShortDate(d)}: ${dayMeta(l, isLive(d))?.words ?? 'nothing logged'}`}
                className={cx('h-3 flex-1 rounded-full', l ? DOT[l.status] : 'bg-cream-deep', d === date && 'ring-2 ring-sky-pop ring-offset-1')}
              />
            )
          })}
        </div>
      )}
    </article>
  )
}

/** Who is still in without ever having been out, who was brought back, and who is out: they aren't the same in the bet. */
const STANDINGS: { title: string; has: (p: Profile) => boolean }[] = [
  { title: '🛡️ Undefeated', has: (p) => !E.isOut(p.status) && p.revived_count === 0 },
  { title: '💪 Revived', has: (p) => !E.isOut(p.status) && p.revived_count > 0 },
  { title: '🍕 Out, owes libre food', has: (p) => E.isOut(p.status) },
]

export function FriendsTab() {
  const { snapshot, demo, selectedDate, setSelectedDate, today, activeGroup, isLoaded } = useApp()
  const home = E.clampToChallenge(today)
  // Before Jan 1 and after Dec 31, today isn't one of the days.
  const homeName = home === today ? 'today' : home > today ? 'Day 1' : 'the last day'
  if (!activeGroup) return <NoGroupCard />
  return (
    <div className="space-y-6">
      <GroupSwitcher />
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Previous day" disabled={selectedDate <= E.CHALLENGE_START} onClick={() => setSelectedDate(E.addDays(selectedDate, -1))} className="grid size-10 place-items-center rounded-full bg-white shadow-[0_3px_0_0_var(--color-line)] disabled:opacity-30">
          <ChevronLeft className="size-6" strokeWidth={3} />
        </button>
        <button type="button" onClick={() => setSelectedDate(home)} className="text-center">
          <div className="font-display text-xl font-semibold tracking-wide uppercase">{E.formatWeekdayDate(selectedDate)}</div>
          <div className="text-xs font-extrabold text-ink-soft">{selectedDate !== home ? `Tap for ${homeName}` : home === today ? 'Today' : home > today ? 'Day 1' : 'Last day'}</div>
        </button>
        <button type="button" aria-label="Next day" disabled={selectedDate >= E.CHALLENGE_END} onClick={() => setSelectedDate(E.addDays(selectedDate, 1))} className="grid size-10 place-items-center rounded-full bg-white shadow-[0_3px_0_0_var(--color-line)] disabled:opacity-30">
          <ChevronRight className="size-6" strokeWidth={3} />
        </button>
      </div>

      {!isLoaded(selectedDate) ? (
        <DayLoading />
      ) : (
        <>
          <FriendsStrip date={selectedDate} includeMe title="Group" />

          <section className="space-y-3">
            <SectionTitle icon="🤝">Help a Friend</SectionTitle>
            <HelpFriendButton date={selectedDate} />
            <RescueBoard date={selectedDate} emptyText="Nobody is getting help this day. Offer yours for any day you like, even if they still have skips: your friend gets a 🔔 and can accept." />
            <UpcomingHelp date={selectedDate} />
            {demo && (
              <div className="space-y-2 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50 p-3">
                <p className="text-sm font-bold text-violet-800">🧸 Demo: have a friend ask for help today:</p>
                <DemoSosButtons />
              </div>
            )}
          </section>

          <section className="space-y-3">
            <SectionTitle icon="📋">Shared checklist</SectionTitle>
            {STANDINGS.map(({ title, has }) => {
              const people = snapshot.profiles.filter(has)
              if (people.length === 0) return null
              return (
                <section key={title} aria-label={title} className="space-y-3">
                  <h3 className="px-1 font-display text-base font-semibold">
                    {title} ({people.length})
                  </h3>
                  {people.map((p) => (
                    <MemberRow key={p.id} p={p} date={selectedDate} />
                  ))}
                </section>
              )
            })}
          </section>
        </>
      )}
    </div>
  )
}
