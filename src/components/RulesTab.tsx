import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { MAX_GROUPS } from '../lib/types'
import { useApp } from '../state/appContext'
import { ExerciseIcon } from './ExerciseIcon'
import { GroupSwitcher } from './GroupSwitcher'
import { SettingsPanel } from './SettingsPanel'
import { ChunkyButton, SectionTitle } from './ui'

function RuleCard({ emoji, title, tone, children, className }: { emoji: string; title: string; tone: string; children: ReactNode; className?: string }) {
  return (
    <article className={cx('rounded-3xl border-[3px] border-white p-4 shadow-[0_4px_0_0_var(--color-line)]', tone, className)}>
      <h3 className="mb-1.5 flex items-center gap-2 font-display text-lg font-semibold">
        <span className="text-2xl" aria-hidden="true">
          {emoji}
        </span>
        {title}
      </h3>
      <div className="space-y-1 text-sm font-semibold text-ink">{children}</div>
    </article>
  )
}

const REASONS: Record<string, string> = {
  MONTHLY_EXPIRING: 'Monthly expiring skips',
  MONTHLY_BANKED: 'Monthly reserved skip',
  SEPT_MIDWAY_GIFT: 'Sept 1 midway gift',
  SPECIAL_EVENT_BONUS: 'Special Event cleared ⭐',
  PERFECT_MONTH: 'Perfect month 🏅 no skips used',
  // PICTURE/VIDEO OFF: VIDEO_MONTH: 'Picture/video every day of the month 🎬',
  FARMED_2X: '2× Double Load (retired rule)',
  RESCUE_SOLO: 'Helped a friend',
  SKIP_DAY: 'Rest day',
  SKIP_BOSS_DAY: 'Rest day (Boss Day)',
  SKIP_DAY_AUTO: `Auto-skip at ${E.CUTOFF}`,
  SKIP_BOSS_DAY_AUTO: `Auto-skip at ${E.CUTOFF} (Boss Day)`,
  SKIP_PULLED: 'Skip for a missed day',
  SKIP_RETURNED: 'Back again: you logged the day late',
  // Ledger rows written by the earlier rule set.
  RESCUE_COOP: 'Helped a friend (co-op)',
  SKIP_LOCKED_DAY: 'Rest day (month-end)',
  SKIP_LOCKED_DAY_AUTO: 'Auto-skip (month-end)',
  DEMO_DRAIN: 'Demo: drained',
}

/** What a workout paid, and an Undo takes back. */
const TAKEN_BACK = ['SPECIAL_EVENT_BONUS', 'PERFECT_MONTH']

const JOIN_EXAMPLE = '2027-03-10'

/** The numbers a month starts and ends with. */
function monthRow(month: number) {
  const first = E.toISODate(E.CHALLENGE_YEAR, month, 1)
  return { start: E.dayNumber(first), boss: E.doyOfMonthEnd(first) }
}

/** "31 push-ups or 3.1 km" */
const eitherWay = (n: number) => `${E.targetText('STRENGTH', n)} or ${E.targetText('CARDIO_CORE', n)}`

/** "14,337 push-ups + 1,425.9 km" */
const totalText = (t: E.PathTotals) => [`${E.formatCount(t.pushups)} push-ups`, t.cardioDays > 0 && E.formatKm(t.cardioTenths)].filter(Boolean).join(' + ')

function SpecialEventDays() {
  return (
    <ul className="space-y-1.5 pt-1">
      {E.SPECIAL_EVENT_DAYS.map((doy) => {
        const date = E.dateFromDayOfYear(doy)
        const special = E.missionFor(date, 'STRENGTH', 'SPECIAL_EVENT')
        return (
          <li key={doy} className="rounded-2xl bg-white/80 px-3 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-display text-base">
                ⭐ Day {doy} · {E.formatWeekdayDate(date)}
              </span>
              <span className="text-xs font-extrabold text-ink-soft">regular: {eitherWay(E.dayNumber(date))}</span>
            </div>
            <div className="text-xs font-bold text-violet-700">Special Event: {E.missionEquivalents(special).join(' / ')}</div>
          </li>
        )
      })}
    </ul>
  )
}

export function RulesTab() {
  const { snapshot, groups, today, setTourAgain, guest } = useApp()
  const daily = E.yearTotals('STRENGTH')
  const alternating = E.yearTotals('ALTERNATE')
  // A later month's skips aren't mine yet, even if testing has already handed them out.
  const ledger = snapshot.transactions
    .filter((t) => !t.reason.startsWith('MONTHLY_') || !t.log_date || t.log_date <= today)
    .sort((a, b) => b.id - a.id)
    .slice(0, 80)
  const first = E.dayNumber(E.CHALLENGE_START)
  const finalBoss = E.dayNumber(E.CHALLENGE_END)
  return (
    <div className="space-y-6">
      <SectionTitle
        icon="📜"
        right={
          <span data-tour="replay" className="shrink-0">
            <ChunkyButton tone="white" size="sm" onClick={() => setTourAgain(true)}>
              👋 Take the tour
            </ChunkyButton>
          </span>
        }
      >
        The rules
      </SectionTitle>

      <div className="grid gap-3 sm:grid-cols-2">
        <RuleCard emoji="🔀" title="Strength, cardio or both: you pick" tone="bg-sun/50" className="sm:col-span-2">
          <p>
            Your calendar starts as push-ups every day: Jan 1 = 1, Jan 2 = 2, Jan 3 = 3. Open any day from today on and switch it to cardio, or back. It weighs the same both
            ways: <b>10 push-ups = 1 km</b>.
          </p>
          <p>
            Mix both in one workout too. A day of 10 push-ups is also done with <b>5 push-ups + 0.5 km</b>, whichever way your calendar shows it.
          </p>
          <p>
            Want both by default? Set your workout plan to <b>Every other day</b>, on the Calendar or in the settings below: odd days are strength, even days are cardio. Skips
            never shift that, and you can still switch every one of them.
          </p>
        </RuleCard>

        <RuleCard emoji="💪" title="Strength" tone="bg-sky-wash">
          <div className="flex items-center gap-1">
            <ExerciseIcon kind="pushups" className="size-10" />
            <ExerciseIcon kind="pullups" className="size-10" />
            <ExerciseIcon kind="squats" className="size-10" />
          </div>
          <p className="font-display text-lg">1 pull-up = 5 push-ups = 15 squats</p>
          <p>Push-up = 1 pt · pull-up = 5 pts · squat = 0.33 pt (3 squats = 1 pt)</p>
          <p>
            Day 1: {E.targetText('STRENGTH', first)} → Dec 31: {E.targetText('STRENGTH', finalBoss)}
          </p>
        </RuleCard>
        <RuleCard emoji="🏃" title="Cardio / Core" tone="bg-mint-wash">
          <div className="flex items-center gap-1">
            <ExerciseIcon kind="distanceTenths" className="size-10" />
            <ExerciseIcon kind="plankSeconds" className="size-10" />
            <ExerciseIcon kind="jumps" className="size-10" />
          </div>
          <p className="font-display text-lg">0.1 km = 9 sec plank = 20 jumps</p>
          <p>Each of these is 1 pt, like a push-up. Run or walk in 0.1 km steps · skip rope or jumping jacks</p>
          <p>
            Day 1: {E.targetText('CARDIO_CORE', first)} → Dec 31: {E.targetText('CARDIO_CORE', finalBoss)}
          </p>
        </RuleCard>

        <RuleCard emoji="📈" title="Harder every day" tone="bg-cream-deep" className="sm:col-span-2">
          <p>
            Every day has one number: <b>month × 10 + day</b> (Jan = 0 … Dec = 11). Do it in push-ups or in tenths of a km, so normal days climb +1 push-up / +0.1 km a day.
          </p>
          <p>Skips never shift it. Mix &amp; match and split sets across the day.</p>
          <table className="mt-2 w-full text-center text-xs font-extrabold tabular-nums">
            <thead className="text-ink-soft">
              <tr>
                <th className="py-1 text-left font-extrabold">Month</th>
                <th className="font-extrabold">💪 starts</th>
                <th className="font-extrabold">🏃 starts</th>
                <th className="font-extrabold">🔒 Boss Day</th>
              </tr>
            </thead>
            <tbody className="divide-y-2 divide-dashed divide-line">
              {E.MONTH_SHORT.map((m, i) => {
                const r = monthRow(i)
                return (
                  <tr key={m}>
                    <td className="py-1 text-left font-display text-sm">{m}</td>
                    <td>{E.formatCount(r.start)}</td>
                    <td>{E.formatKm(r.start)}</td>
                    <td className="text-amber-ink">
                      {E.formatCount(r.boss)} · {E.formatKm(r.boss)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </RuleCard>

        <RuleCard emoji="⏰" title={`A day runs from midnight to ${E.CUTOFF}`} tone="bg-cream-deep" className="sm:col-span-2">
          <p>
            Every challenge day opens at <b>midnight</b> (Asia/Manila) and closes at <b>{E.CUTOFF}</b> the next morning. Between the two times both days are open: a
            workout at 1 AM can still finish yesterday, or already start today.{' '}
            {guest?.temporary ? 'The' : 'What you tick is saved right away, but the'} day only counts once you tap <b>FINISHED</b>.
          </p>
          <p>
            Skips change over at {E.CUTOFF}: until then on Feb 1, January&apos;s are the ones in use. A rest on a day that has just opened can be scheduled, and is paid when
            it closes.
          </p>
        </RuleCard>

        <RuleCard emoji="✏️" title="Made a mistake? Edit or undo" tone="bg-mint-wash" className="sm:col-span-2">
          <p>
            A finished day is never locked for good, however long ago it was. <b>Edit</b> changes what you did: 5 push-ups can become 15 squats, as long as it still adds up to
            that day&apos;s number.
          </p>
          <p>
            <b>Undo</b> takes the FINISHED back. While the day is open that costs nothing. Once it is over it becomes a rest day and uses a skip ({E.BOSS_SKIP_COST} on a Boss
            Day): the app says so first. Within {E.GRACE_DAYS} days you can still log it late, and the skip comes back.
          </p>
          <p>Skips that workout earned you go back as well. No free skip left, or a friend&apos;s workout done on top of it? Then it can only be edited.</p>
        </RuleCard>

        <RuleCard emoji="👋" title="Join any time" tone="bg-sky-soft/60" className="sm:col-span-2">
          <p>
            You don&apos;t have to be there on January 1. Your first day is <b>the date you join</b>, with the same number everyone has that day: join on{' '}
            {E.formatShortDate(JOIN_EXAMPLE)} and you start with {eitherWay(E.dayNumber(JOIN_EXAMPLE))}.
          </p>
          <p>
            <b>The days before don&apos;t count.</b> They aren&apos;t missed days, use no skips and can&apos;t put you out.
          </p>
          <p>
            <b>Join after 9:00 PM</b>, and you start the next day.
          </p>
          <p>
            <b>Skips:</b> of the month you join you get the {E.EXPIRING_SKIPS_PER_MONTH} ⏳ expiring ones, less one for each full week of it you missed (start on the 8th:{' '}
            {E.expiringSkipsFor('2027-03-08', '2027-03-08')}, on the 15th: {E.expiringSkipsFor('2027-03-15', '2027-03-15')}), but not its 🪙 reserved one, nor anything of
            the months before. From the next 1st on you get all of both, and you can earn the 🏅 perfect month.
          </p>
        </RuleCard>

        <RuleCard emoji="🔒" title="Month-End Boss Day" tone="bg-amber-wash">
          <p>On the last day of every month the target jumps to its day of the year.</p>
          <p>
            Jan 31 = {eitherWay(E.dayNumber('2027-01-31'))} … Dec 31 = {eitherWay(finalBoss)} ({E.alternativesText(E.missionFor(E.CHALLENGE_END, 'STRENGTH'))}).
          </p>
          <p className="font-extrabold">Resting on a Boss Day costs {E.BOSS_SKIP_COST} skips.</p>
        </RuleCard>

        <RuleCard emoji="⭐" title="Special Event Days 100 · 200 · 300" tone="bg-gradient-to-br from-violet-100 to-sun/60">
          <p>Pick one:</p>
          <p>
            💪 / 🏃 the regular workout (earns nothing extra, split it any way) · 😴 rest for 1 skip · ⭐ the Special Event = the day number in
            push-ups for a flat +{E.SPECIAL_EVENT_BONUS} reserved skips. Push-ups only: nothing else can be mixed in.
          </p>
          <SpecialEventDays />
          <p className="pt-1 text-xs">A friend helped on one of these days never earns the +{E.SPECIAL_EVENT_BONUS}.</p>
        </RuleCard>

        <RuleCard emoji="🎟️" title="Skip economy" tone="bg-amber-wash">
          <p>
            On the 1st of every month: {E.EXPIRING_SKIPS_PER_MONTH} ⏳ expiring (gone at month-end, back-to-back OK) + {E.BANKED_SKIPS_PER_MONTH} 🪙 reserved
            (stacks forever). The reserved one is for whoever is in a group from the 1st on.
          </p>
          <p>Expiring skips always burn first; reserved covers the rest (mixing allowed on {E.BOSS_SKIP_COST}-skip Boss Days). Scheduled rest days set theirs aside in the same order.</p>
          <p>
            <b>Auto-skip:</b> a day you leave unfinished uses up free skips by itself when it closes. Expiring ones first, and only those of its own month. They come back
            if you only forgot to log it.
          </p>
          <p className="font-extrabold">
            The only ways to earn more: +{E.SPECIAL_EVENT_BONUS} reserved per Special Event, +{E.RESCUE_BONUS} per friend you help or save
            (+{E.BOSS_RESCUE_BONUS} for a Boss Day of theirs), +{E.PERFECT_MONTH_BONUS} per perfect month.
          </p>
          <p>
            🏅 Perfect month = you did every workout of it yourself, from the 1st to the last, without using a skip. A day you log late is fine, a day a friend
            saved isn&apos;t. The +{E.PERFECT_MONTH_BONUS} reserved lands when the month ends. The month you join in doesn&apos;t count for it, the next one does.
          </p>
          {/* PICTURE/VIDEO OFF
          <p>
            🎬 Picture/video every day = send one to the group chat for every day of the month, <b>even the days you skip</b>, and tick it off. The +{E.VIDEO_MONTH_BONUS} reserved
            lands when the month ends, or once you tick the last one missing. A missed day that stays missed ends it, and so does joining after the 1st. One month can earn
            both bonuses.
          </p>
          */}
        </RuleCard>

        <RuleCard emoji="⏳" title="Missed a day?" tone="bg-sos-wash">
          <p>
            Not logged by {E.CUTOFF}? Then the app asks: <b>did you forget to log it, or did you rest?</b>
          </p>
          <p>
            <b>With a free skip</b> nothing is lost: it covers the day for now. Log the day within {E.GRACE_DAYS} full days, with a short note or a comment on that day, and the
            skip comes back. Miss Apr 11, and you have until Apr 15, {E.CUTOFF}. If you rested, it is used.
          </p>
          <p>
            <b>Without one</b> it&apos;s a missed day. Pick a rest day you scheduled and use its skip instead, ask a friend to save you (only the day after), or log it late. That
            last one is the <b>grace period</b>: once a month, the same {E.GRACE_DAYS} full days. Days you miss in between are added, but the deadline stays.
          </p>
          <p>
            <b>Last chance</b>, when that month&apos;s grace is used up: one day, and only a skip or a friend can still save it.
          </p>
          <p>
            <b>At the deadline</b> your skips pay for what is left, the closest scheduled ones too, and those days are workout days again. If they can&apos;t cover all of it
            they stay untouched, and you&apos;re <b>eliminated</b>: libre food for the group 🍕
          </p>
        </RuleCard>

        <RuleCard emoji="🛟" title="Save a missed day" tone="bg-rose-50">
          <p>
            The day after a friend misses one you can still save it: do your own workout of today, plus all of the one they missed.
          </p>
          <p>It settles that day only: they still have to do today themselves.</p>
          <p>
            You get +{E.RESCUE_BONUS} reserved skip, or <b>+{E.BOSS_RESCUE_BONUS} if the day you save is a Boss Day</b>. Once someone is eliminated it&apos;s too late.
          </p>
        </RuleCard>

        <RuleCard emoji="🤝" title="Help a Friend (any day)" tone="bg-sky-soft/60">
          <p>
            Do a friend&apos;s workout for them on any day, even if they still have skips. Tap <b>Help a friend</b> on Today or Friends, then pick who and which
            day. They get a 🔔 and accept it or not. If they asked for help themselves, that&apos;s already a yes.
          </p>
          <p>
            You can both change your mind, before the day and on the day itself, until it&apos;s done: they can turn a yes into a no or a no into a yes, and you can step out or
            come back.
          </p>
          <p>
            Log their workout on top of yours, tap FINISHED, and it counts by itself at {E.CUTOFF}, or right away with “Mark as helped”. If it isn&apos;t all finished by then it doesn&apos;t
            count, and you both get a 🔔.
          </p>
          <p>
            <b>One helper a day</b>: your own workout + all of theirs. You get +{E.RESCUE_BONUS} reserved skip, and <b>+{E.BOSS_RESCUE_BONUS} on a Boss Day</b>. They keep their
            skips, and their day counts as done.
          </p>
          <p>The day you help is a Regular workout day for you too: no resting and no Special Event.</p>
          <p>Helped friends pay the thank-you tax: a public Story on Facebook and Instagram.</p>
          <p className="font-extrabold">
            The limit, counting help and saved missed days together: you can be saved {E.MAX_RESCUES_PER_MONTH} times a month, and save friends {E.MAX_RESCUES_PER_MONTH} times a
            month.
          </p>
        </RuleCard>

        {E.ENABLE_SEPT_GIFT && (
          <RuleCard emoji="🎁" title="Sept 1 midway gift" tone="bg-mint-wash">
            <p>+{E.SEPT_GIFT_SKIPS} reserved skips for every member still in the game.</p>
          </RuleCard>
        )}

        <RuleCard emoji="👥" title="One game, in all your groups" tone="bg-violet-50">
          <p>
            You can be in up to {MAX_GROUPS} groups, and you are the same in each of them: the same workouts, rest days, skips and saves. Log it once and it counts everywhere,
            by itself.
          </p>
          <p>
            <b>Out in one is out in all.</b> Brought back in one is back in all of them.
          </p>
          <p>
            Joining another group changes nothing for you. <b>Leaving your last one doesn&apos;t stop the clock:</b> join again and you go on where you left off, days in between
            included. Workouts you did on your own cover them, the others cost skips or can put you out. Months you were away for bring no skips.
          </p>
        </RuleCard>

        {/* PICTURE/VIDEO OFF
        <RuleCard emoji="📹" title="Picture/video proof (optional)" tone="bg-rose-50">
          <p>
            Toggle “Sent picture/video to Group Chat!” on any day: workouts, skips and helped days alike. One for <b>every day of a month</b> earns +{E.VIDEO_MONTH_BONUS} reserved skip.
          </p>
          <p>
            <b>A missing one never puts you out.</b> The day says “No picture/video” and your 🔔 reminds you from 9:00 PM until you tick it off, however late.
          </p>
          <p>
            <b>Verified streak</b> 📹 = days in a row with their picture/video. The first one without it starts the count over.
          </p>
        </RuleCard>
        */}

        <RuleCard emoji="🍕" title="Out: libre food, every time" tone="bg-sos-wash">
          <p>
            Whoever is out treats the whole group. <b>Each person who goes out is another libre</b>, for everyone in the group, whoever went out before them included. In more
            groups? Then you owe each of them one.
          </p>
          <p>You can go on logging workouts after that, just for fun.</p>
          <p>
            Only a group&apos;s owner can bring someone back (themself too), on Friends or in Group admin below. They get a <b>Revived</b> badge for good and are listed apart from
            the <b>Undefeated</b>, so the bet stays fair. They go on with the skips they had left, and that month&apos;s grace period counts as used.
          </p>
        </RuleCard>

        <RuleCard emoji="🏆" title="The winners" tone="bg-gradient-to-br from-sun/60 to-amber-wash">
          <p>
            After Dec 31 each group gets its list of winners, on Today. Everyone still in is ranked by <b>points</b>: each day you worked out yourself gives that day&apos;s number
            (Jan 1 = {first}, Dec 31 = {finalBoss}), and a Special Event its day of the year.
          </p>
          <p>
            Rest days, missed days and days a friend did for you give nothing, and doing extra gives nothing more. So <b>whoever rested least is number 1</b>. The same points share
            a place.
          </p>
          <p>Final on {E.formatCutoff(E.RESULTS_FINAL)}, once the last days can&apos;t be logged late any more.</p>
        </RuleCard>

        <RuleCard emoji="🏁" title="The whole year" tone="bg-violet-50">
          <p>
            💪 Push-ups every day: <b>{totalText(daily.regular)}</b>, or {totalText(daily.withSpecials)} with all 3 Special Events.
          </p>
          <p>
            🔁 Every other day: <b>{totalText(alternating.regular)}</b>, or {totalText(alternating.withSpecials)} with all 3 Special Events.
          </p>
          {/* PICTURE/VIDEO OFF: <p>Pictures and videos stay in your group chat — this app stores 0 MB of media.</p> */}
          <details className="pt-1">
            <summary className="cursor-pointer font-extrabold text-violet-700">Nerdy math (how the app scores)</summary>
            <p className="pt-1 text-xs">
              Push-ups×180 + pull-ups×900 + squats×60 + tenths of a km×180 + plank sec×20 + jumps×9 ≥ target×180. Whole numbers only, so nobody
              is ever short by a rounding error.
            </p>
          </details>
        </RuleCard>
      </div>

      {groups.length > 1 && <GroupSwitcher />}

      <section id="skip-ledger" className="card scroll-mt-4 p-4">
        <SectionTitle icon="🧾" className="mb-3">
          My skip ledger
        </SectionTitle>
        {ledger.length === 0 ? (
          <p className="text-sm font-bold text-ink-soft">No skip activity yet — wallets fill up on the 1st of each 2027 month.</p>
        ) : (
          <ul className="max-h-80 divide-y-2 divide-dashed divide-line overflow-y-auto pr-1">
            {ledger.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2 text-sm font-bold">
                <span className="w-14 shrink-0 text-xs text-ink-soft">{t.log_date ? E.formatShortDate(t.log_date) : '—'}</span>
                <span className="min-w-0 flex-1 leading-snug">
                  {t.bucket === 'BANKED' ? '🪙' : '⏳'} {t.source_date ? `Skip of ${E.formatShortDate(t.source_date)}, pulled for this missed day` : (REASONS[t.reason] ?? t.reason)}
                  {t.delta < 0 && TAKEN_BACK.includes(t.reason) && ', taken back: you undid it'}
                </span>
                <span className={cx('font-display text-base tabular-nums', t.delta > 0 ? 'text-mint-deep' : 'text-sos-ink')}>
                  {t.delta > 0 ? `+${t.delta}` : t.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SettingsPanel />
    </div>
  )
}
