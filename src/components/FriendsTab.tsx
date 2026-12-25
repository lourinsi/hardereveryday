import { ChevronLeft, ChevronRight, Video, VideoOff } from 'lucide-react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { badgeFor, findLogIn, membersOf, missionOfLog, reservedBreakdown, summaryOfLog, unitsOfLog } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { BADGE_META } from './badgeMeta'
import { DayLoading } from './DayView'
import { FriendsStrip } from './FriendsStrip'
import { GroupSwitcher, NoGroupCard } from './GroupSwitcher'
import { RescueBoard } from './RescueBoard'
import { MonthSkipsChip } from './SkipBadges'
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
  const { snapshot, world, me, today } = useApp()
  const log = findLogIn(snapshot, p.id, date)
  const badge = badgeFor(snapshot, p, date, today)
  const meta = BADGE_META[badge]
  const history = Array.from({ length: 14 }, (_, i) => E.addDays(date, i - 13)).filter((d) => E.isInChallenge(d))
  return (
    <article className={cx('card p-4', p.status === 'ELIMINATED' && 'opacity-80')}>
      <div className="flex items-start gap-3">
        <Avatar profile={p} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-display text-xl font-semibold">{p.id === me.id && p.display_name.trim().toLowerCase() !== 'you' ? `${p.display_name} (you)` : p.display_name}</span>
            {membersOf(world, snapshot.groupId).some((m) => m.user_id === p.id && m.role === 'owner') && <Pill tone="amber">👑 owner</Pill>}
            {p.status === 'ACTIVE' ? <Pill tone="mint">active</Pill> : <Pill tone="sos">out · owes libre food 🍕</Pill>}
          </div>
        </div>
        <Pill tone={meta.tone}>{meta.label}</Pill>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-ink-soft">
        <Badge tone="amber" className="rounded-full! py-0.5! font-extrabold!">
          🪙 {reservedBreakdown(snapshot, p.id, today).free} reserved
        </Badge>
        <MonthSkipsChip userId={p.id} date={date} />
        {p.status === 'ELIMINATED' && p.eliminated_reason && <span className="text-sos-ink">{p.eliminated_reason}</span>}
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
            Rest day · −{log.expiring_skips_used} expiring{log.banked_skips_used ? `, −${log.banked_skips_used} reserved` : ''}
          </span>
        ) : log?.status === 'SAVED' ? (
          <span>Saved by friends 🤝</span>
        ) : (
          <span className="text-ink-soft">{badge === 'READY' ? 'Not started' : 'Nothing logged yet'}</span>
        )}
        {log && E.isSettledStatus(log.status) && (
          <span className={cx('ml-auto inline-flex items-center gap-1 text-xs', log.video_posted ? 'text-mint-deep' : 'text-ink-soft')}>
            {log.video_posted ? <Video className="size-4" /> : <VideoOff className="size-4" />}
            {log.video_posted ? 'GC video ✓' : log.missed_video_reason ? `Excused: ${log.missed_video_reason}` : 'No video yet'}
          </span>
        )}
      </div>
      {log?.note && <p className="mt-1.5 px-1 text-xs font-semibold text-ink-soft">📝 {log.note}</p>}

      {history.length > 1 && (
        <div className="mt-3 flex items-center gap-1" aria-label="Last 14 days">
          {history.map((d) => {
            const l = findLogIn(snapshot, p.id, d)
            return (
              <span
                key={d}
                title={`${E.formatShortDate(d)}: ${l?.status.toLowerCase() ?? 'no log'}`}
                className={cx('h-3 flex-1 rounded-full', l ? DOT[l.status] : 'bg-cream-deep', d === date && 'ring-2 ring-sky-pop ring-offset-1')}
              />
            )
          })}
        </div>
      )}
    </article>
  )
}

export function FriendsTab() {
  const { snapshot, selectedDate, setSelectedDate, today, activeGroup, isLoaded } = useApp()
  const home = E.clampToChallenge(today)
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
          <div className="text-xs font-extrabold text-ink-soft">{selectedDate === home ? 'Today' : 'Tap for today'}</div>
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
            <SectionTitle icon="🆘">Save a Friend board</SectionTitle>
            {!E.unlocksActive(selectedDate) && (
              <p className="rounded-2xl border-2 border-dashed border-amber-pop/70 bg-amber-wash/60 p-3 text-sm font-bold text-amber-ink">
                🔒 Rescues unlock May 1, 2027. Until then, no skips left means you must clear the day.
              </p>
            )}
            <RescueBoard date={selectedDate} emptyText="No SOS today — everyone's got skips or gains 💪" />
          </section>

          <section className="space-y-3">
            <SectionTitle icon="📋">Shared checklist</SectionTitle>
            {snapshot.profiles.map((p) => (
              <MemberRow key={p.id} p={p} date={selectedDate} />
            ))}
          </section>
        </>
      )}
    </div>
  )
}
