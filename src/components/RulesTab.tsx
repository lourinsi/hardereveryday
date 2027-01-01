import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { MAX_GROUPS } from '../lib/types'
import { useApp } from '../state/appContext'
import { ExerciseIcon } from './ExerciseIcon'
import { SettingsPanel } from './SettingsPanel'
import { ChunkyButton, SectionTitle } from './ui'

/** A few rules that belong together. */
function Rules({ title, tone, children }: { title: string; tone: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="card overflow-hidden">
      <h3 className={cx('px-4 py-2 font-display text-base font-semibold tracking-wide', tone)}>{title}</h3>
      <div className="divide-y-2 divide-line">{children}</div>
    </section>
  )
}

/** One rule: what it comes down to, and all of it once it is tapped. */
function Rule({ id, icon, title, short, children }: { id?: string; icon: string; title: string; short: ReactNode; children: ReactNode }) {
  return (
    <details id={id} className="group scroll-mt-4">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 select-none hover:bg-cream [&::-webkit-details-marker]:hidden">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-cream-deep text-xl" aria-hidden="true">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-base leading-tight font-semibold">{title}</span>
          <span className="block text-sm leading-snug font-bold text-ink-soft">{short}</span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-ink-soft transition-transform group-open:rotate-180" strokeWidth={3} aria-hidden="true" />
      </summary>
      <div className="space-y-2 px-4 pt-1 pb-4 text-sm font-semibold text-ink">{children}</div>
    </details>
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

/** What each exercise is worth, in whole points. */
const WORTH: { key: E.ExerciseKey; n: number; points: number }[] = [
  { key: 'pushups', n: 1, points: 1 },
  { key: 'pullups', n: 1, points: 5 },
  { key: 'squats', n: 3, points: 1 },
  { key: 'distanceTenths', n: 1, points: 1 },
  { key: 'plankSeconds', n: 9, points: 1 },
  { key: 'jumps', n: 20, points: 1 },
]

/** The exchange rates, the first thing anyone looks for here. */
function Worth() {
  return (
    <div className="space-y-2.5 p-4">
      <ul className="grid grid-cols-3 gap-2">
        {WORTH.map(({ key, n, points }) => (
          <li key={key} className="flex flex-col items-center rounded-2xl bg-cream px-1 py-2 text-center">
            <ExerciseIcon kind={key} className="size-11" />
            <span className="font-display text-sm leading-tight font-semibold">{key === 'distanceTenths' ? E.formatKm(n) : key === 'plankSeconds' ? `${n} sec plank` : E.exerciseText(E.exerciseDef(key), n)}</span>
            <span className={cx('text-xs font-extrabold', points > 1 ? 'text-coral' : 'text-ink-soft')}>
              {points} {points === 1 ? 'pt' : 'pts'}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-center font-display text-base font-semibold text-balance">10 push-ups = 1 km. Mix what you like!</p>
    </div>
  )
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
          <li key={doy} className="rounded-2xl bg-violet-50 px-3 py-2">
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
  const { snapshot, today, setTourAgain, guest } = useApp()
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
    <div className="space-y-5">
      <SectionTitle
        // The smallest phones only have room for the words.
        icon={<span className="max-[349px]:hidden">📜</span>}
        right={
          <span className="flex shrink-0 gap-2">
            <ChunkyButton tone="white" size="sm" onClick={() => document.getElementById('settings')?.scrollIntoView({ behavior: 'smooth' })}>
              ⚙️ Settings
            </ChunkyButton>
            <span data-tour="replay">
              <ChunkyButton tone="white" size="sm" onClick={() => setTourAgain(true)}>
                👋 Tour
              </ChunkyButton>
            </span>
          </span>
        }
      >
        Rules
      </SectionTitle>

      <Rules title="The workout" tone="bg-sky-wash text-sky-ink">
        <Worth />
        <Rule icon="🔀" title="Push-ups, a run, or both" short="Any day, any mix">
          <p>
            Every day starts as push-ups. Tap <b>🏃 Cardio</b> to switch it, today or any day ahead, and back again if you like. It weighs the same both ways.
          </p>
          <p>
            A day of 10 push-ups is also done with <b>5 push-ups + 0.5 km</b>. Split your sets over the day as you like.
          </p>
          <p>
            Want both by default? Pick <b>Push-ups, then a run</b> as your workout plan, on the Calendar or in the settings below: odd days are push-ups, even days are cardio.
            Skips never shift that, and you can still switch any day.
          </p>
          <p>Run or walk in steps of 0.1 km. Skip rope or jumping jacks, both count.</p>
        </Rule>
        <Rule icon="📈" title="Harder every day" short="+1 push-up or +0.1 km a day">
          <p>
            Each day has one number: <b>month × 10 + day</b> (Jan = 0 … Dec = 11). So Jan 1 is 1, Jan 2 is 2, Jan 3 is 3. Skips never shift it.
          </p>
          <table className="w-full text-center text-xs font-extrabold tabular-nums">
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
        </Rule>
        <Rule icon="🔒" title="Boss Day" short="The last day of every month">
          <p>
            The number jumps to the <b>day of the year</b>: Jan 31 is {eitherWay(E.dayNumber('2027-01-31'))}, Dec 31 is {eitherWay(finalBoss)} (
            {E.alternativesText(E.missionFor(E.CHALLENGE_END, 'STRENGTH'))}).
          </p>
          <p>
            Resting on it costs <b>{E.BOSS_SKIP_COST} skips</b>.
          </p>
        </Rule>
        <Rule icon="⭐" title="Special Event" short={`Days 100, 200 and 300: +${E.SPECIAL_EVENT_BONUS} 🪙`}>
          <p>Pick one:</p>
          <p>💪 🏃 The regular workout, split any way. Nothing extra.</p>
          <p>😴 Rest, for 1 skip.</p>
          <p>
            ⭐ The Special Event: the day number in push-ups, and only push-ups, for <b>+{E.SPECIAL_EVENT_BONUS} 🪙</b>.
          </p>
          <SpecialEventDays />
          <p>A day that a friend helps you with never earns the +{E.SPECIAL_EVENT_BONUS}.</p>
        </Rule>
        <Rule icon="🏁" title="The whole year" short={`${E.formatCount(daily.regular.pushups)} push-ups`}>
          <p>
            💪 Push-ups every day: <b>{totalText(daily.regular)}</b>, or {totalText(daily.withSpecials)} with all 3 Special Events.
          </p>
          <p>
            🔁 Push-ups, then a run: <b>{totalText(alternating.regular)}</b>, or {totalText(alternating.withSpecials)} with all 3 Special Events.
          </p>
          {/* PICTURE/VIDEO OFF: <p>Pictures and videos stay in your group chat — this app stores 0 MB of media.</p> */}
          <p className="text-xs text-ink-soft">
            🤓 How the app adds up: push-ups×180 + pull-ups×900 + squats×60 + tenths of a km×180 + plank sec×20 + jumps×9 ≥ target×180. Whole numbers only, so nobody is ever short by a
            rounding error.
          </p>
        </Rule>
      </Rules>

      <Rules title="Your day" tone="bg-mint-wash text-mint-deep">
        <Rule icon="⏰" title={`Midnight to ${E.CUTOFF}`} short="Only FINISHED counts">
          <p>
            A day opens at <b>midnight</b> (Asia/Manila) and closes at <b>{E.CUTOFF}</b> the next morning. In between, both days are open: a workout at 1 AM can finish yesterday, or
            already start today.
          </p>
          <p>
            Your exercise is already picked, but the day only counts once you tap <b>FINISHED</b>.{!guest?.temporary && ' What you change is saved right away.'}
          </p>
          <p>
            Skips change over at {E.CUTOFF} too: until then on Feb 1, January’s are the ones in use. A rest on a day that has just opened is paid when it closes.
          </p>
        </Rule>
        <Rule icon="✏️" title="Edit or undo" short="Any finished day, any time">
          <p>
            <b>Edit</b> changes what you did: 5 push-ups can become 15 squats, as long as it still adds up to that day’s number.
          </p>
          <p>
            <b>Undo</b> takes the FINISHED back. While the day is open, that’s free. Once it’s over, it becomes a rest day and uses a skip ({E.BOSS_SKIP_COST} on a Boss Day). The app says
            so first. Within {E.GRACE_DAYS} days you can still log it late, and the skip comes back.
          </p>
          <p>Skips that workout earned you go back as well. No free skip left, or a friend’s workout done on top of it? Then you can only edit it.</p>
        </Rule>
        <Rule icon="⏳" title="Missed a day?" short={`You get ${E.GRACE_DAYS} days to fix it`}>
          <p>
            Not logged by {E.CUTOFF}? The app asks: <b>did you forget to log it, or did you rest?</b>
          </p>
          <p>
            <b>With a free skip</b> nothing is lost: it covers the day for now. Log the day within {E.GRACE_DAYS} full days, with a short note or a comment on that day, and the skip comes
            back. Miss Apr 11, and you have until Apr 15, {E.CUTOFF}. If you rested, it’s used.
          </p>
          <p>
            <b>Without one</b> it’s a missed day. Use the skip of a rest day you planned, ask a friend to save you (only the day after), or log it late. That last one is the{' '}
            <b>grace period</b>: once a month, the same {E.GRACE_DAYS} full days. Days you miss in between are added, but the deadline stays.
          </p>
          <p>
            <b>Last chance:</b> that month’s grace is used up. You have one day, and only a skip or a friend can still save it.
          </p>
          <p>
            <b>At the deadline</b> your skips pay for what’s left, the closest planned ones too, and those rest days are workout days again. If they can’t cover all of it they stay
            untouched, and you’re <b>out</b> of every group where nobody saved you: libre food for that group 🍕
          </p>
        </Rule>
        <Rule icon="👋" title="Join any time" short="You start the day you join">
          <p>
            You get the same number everyone has that day: join on {E.formatShortDate(JOIN_EXAMPLE)}, and you start with {eitherWay(E.dayNumber(JOIN_EXAMPLE))}. Join after{' '}
            <b>9:00 PM</b>, and you start the next day.
          </p>
          <p>
            <b>The days before are optional.</b> They aren’t missed, use no skips and can’t put you out. You can still log any of them, whenever you like: open the day in your Calendar. They
            give points for the 🏆 winners, but no skips, so no ⭐ Special Event either.
          </p>
          <p>
            <b>Skips of that first month:</b> the {E.EXPIRING_SKIPS_PER_MONTH} ⏳, less one for each full week you missed (start on the 8th:{' '}
            {E.expiringSkipsFor('2027-03-08', '2027-03-08')}, on the 15th: {E.expiringSkipsFor('2027-03-15', '2027-03-15')}), but not its 🪙, nor anything of the months before. From the
            next 1st on you get all of both, and you can earn the 🏅 perfect month.
          </p>
        </Rule>
      </Rules>

      <Rules title="Skips" tone="bg-amber-wash text-amber-ink">
        <Rule icon="🎟️" title="Your skips" short={`${E.EXPIRING_SKIPS_PER_MONTH} ⏳ + ${E.BANKED_SKIPS_PER_MONTH} 🪙 every month`}>
          <p>
            On the 1st of every month you get <b>{E.EXPIRING_SKIPS_PER_MONTH} ⏳</b> that are gone when it ends, and <b>{E.BANKED_SKIPS_PER_MONTH} 🪙</b> reserved, that never expires. Use
            them back to back if you like. The 🪙 is for whoever is in a group from the 1st on.
          </p>
          <p>⏳ always go first, and 🪙 cover the rest, also together on a Boss Day. Planned rest days set theirs aside in the same order.</p>
          <p>
            <b>Auto-skip:</b> a day you leave unfinished uses free skips by itself when it closes. ⏳ first, and only those of its own month. They come back if you only forgot to log it.
          </p>
        </Rule>
        <Rule icon="🪙" title="Earn more" short="Events, friends, perfect months">
          <p>
            ⭐ <b>+{E.SPECIAL_EVENT_BONUS}</b> for each Special Event
          </p>
          <p>
            🤝 <b>+{E.RESCUE_BONUS}</b> for each friend you help or save, <b>+{E.BOSS_RESCUE_BONUS}</b> on a Boss Day of theirs
          </p>
          <p>
            🏅 <b>+{E.PERFECT_MONTH_BONUS}</b> for each perfect month
          </p>
          <p>There’s no other way to get more.</p>
        </Rule>
        <Rule icon="🏅" title="Perfect month" short={`Every workout yourself: +${E.PERFECT_MONTH_BONUS} 🪙`}>
          <p>
            Do every workout of a month yourself, from the 1st to the last, without using a skip. A day you log late is fine, a day a friend saved isn’t.
          </p>
          <p>
            The +{E.PERFECT_MONTH_BONUS} 🪙 lands when the month ends. The month you join in doesn’t count for it, the next one does.
          </p>
        </Rule>
        {/* PICTURE/VIDEO OFF
        <Rule icon="🎬" title="Picture/video every day" short={`+${E.VIDEO_MONTH_BONUS} 🪙`}>
          <p>
            Send one to the group chat for every day of the month, <b>even the days you skip</b>, and tick it off. The +{E.VIDEO_MONTH_BONUS} reserved lands when the month ends, or once
            you tick the last one missing. A missed day that stays missed ends it, and so does joining after the 1st. One month can earn both bonuses.
          </p>
        </Rule>
        */}
        {E.ENABLE_SEPT_GIFT && (
          <Rule icon="🎁" title="Sept 1 gift" short={`+${E.SEPT_GIFT_SKIPS} 🪙`}>
            <p>+{E.SEPT_GIFT_SKIPS} reserved skips for every member still in the game.</p>
          </Rule>
        )}
      </Rules>

      <Rules title="Friends" tone="bg-violet-100 text-violet-700">
        <Rule icon="🤝" title="Help a friend" short={`Do theirs too: +${E.RESCUE_BONUS} 🪙`}>
          <p>
            Do a friend’s workout for them on any day, even if they still have skips. Tap a friend, or <b>Help a friend</b> on the Friends tab, and pick the day. They get a 🔔 and accept it
            or not. If they asked for help themselves, that’s already a yes.
          </p>
          <p>
            <b>One helper a day</b> per group: your own workout + all of theirs. You get <b>+{E.RESCUE_BONUS} 🪙</b>, or <b>+{E.BOSS_RESCUE_BONUS} 🪙 on a Boss Day</b>. They keep their skips, and
            their day counts as done.
          </p>
          <p>
            Log their workout on top of yours and tap FINISHED. It counts by itself at {E.CUTOFF}, or right away with “Mark as helped”. If it isn’t all finished by then it doesn’t count,
            and you both get a 🔔.
          </p>
          <p>
            <b>You can both change your mind</b>, before the day and on the day itself, until it’s done: they can turn a yes into a no or a no into a yes, and you can step out or come back.
          </p>
          <p>The day you help is a regular workout day for you too: no rest and no Special Event.</p>
          <p>Whoever is helped pays the thank-you tax: a public Story on Facebook and Instagram.</p>
          <p>
            <b>The limit</b>, help and saved days together: you can be saved {E.MAX_RESCUES_PER_MONTH} times a month in each group, and save friends {E.MAX_RESCUES_PER_MONTH} times a month
            in total.
          </p>
        </Rule>
        <Rule icon="🛟" title="Save a missed day" short="Only on the day after">
          <p>A friend missed a day? The day after, you can still save it: do your own workout of today, plus all of the one they missed.</p>
          <p>It settles that day only: they still have to do today themselves.</p>
          <p>
            You get <b>+{E.RESCUE_BONUS} 🪙</b>, or <b>+{E.BOSS_RESCUE_BONUS} 🪙 if the day you save is a Boss Day</b>. Once someone is out, it’s too late.
          </p>
          <p>
            <b>It only counts in the groups you share.</b> Mark is in Barkada and saves you: you stay in Barkada. If nobody from Gym Bros saves you, you’re out there.
          </p>
        </Rule>
        <Rule icon="👥" title="All your groups" short="One workout counts in all">
          <p>
            You can be in up to {MAX_GROUPS} groups, with the same workouts, rest days and skips in each. Log it once and it counts everywhere, by itself.
          </p>
          <p>
            <b>Each group has its own list of who is out.</b> You can be out of one and still in another. A new group counts from the day you join it.
          </p>
          <p>
            <b>Leaving one doesn’t stop its clock:</b> come back to it, and the days in between count too. Workouts you did on your own cover them, the others
            cost skips or can put you out. Months you were in no group bring no skips.
          </p>
        </Rule>
        {/* PICTURE/VIDEO OFF
        <Rule icon="📹" title="Picture/video proof (optional)" short="For the group chat">
          <p>
            Toggle “Sent picture/video to Group Chat!” on any day: workouts, skips and helped days alike. One for <b>every day of a month</b> earns +{E.VIDEO_MONTH_BONUS} reserved skip.
          </p>
          <p>
            <b>A missing one never puts you out.</b> The day says “No picture/video” and your 🔔 reminds you from 9:00 PM until you tick it off, however late.
          </p>
          <p>
            <b>Verified streak</b> 📹 = days in a row with their picture/video. The first one without it starts the count over.
          </p>
        </Rule>
        */}
        <Rule icon="🍕" title="Out?" short="You treat the whole group">
          <p>
            <b>Each person who goes out is another libre</b>, for everyone in the group, whoever went out before them included. You only owe the groups you’re out of.
          </p>
          <p>Out of one group, you play on in the others. Out of all of them, you can still log workouts, just for fun.</p>
          <p>
            Only a group’s owner can bring someone back (themself too), in that group only: on Friends, or in Group admin below. They get a <b>Revived</b> badge for good and are listed apart from the{' '}
            <b>Undefeated</b>, so the bet stays fair. They go on with the skips they had left, and that month’s grace period counts as used.
          </p>
        </Rule>
        <Rule icon="🏆" title="The winners" short="Most points after Dec 31">
          <p>
            Each group gets its list of winners, on Today. Everyone still in that group is ranked by <b>points</b>: each day you worked out yourself gives that day’s number (Jan 1 = {first}, Dec 31 ={' '}
            {finalBoss}), and a Special Event its day of the year.
          </p>
          <p>
            Rest days, missed days and days a friend did for you give nothing, and doing extra gives nothing more. So <b>whoever rested least is number 1</b>. The same points share a place.
          </p>
          <p>Final on {E.formatCutoff(E.RESULTS_FINAL)}, once the last days can’t be logged late any more.</p>
        </Rule>
      </Rules>

      <div className="card overflow-hidden">
        <Rule id="skip-ledger" icon="🧾" title="My skips" short="Everything in and out">
          {ledger.length === 0 ? (
            <p className="text-ink-soft">Nothing yet. They come on the 1st of each month.</p>
          ) : (
            <ul className="max-h-80 divide-y-2 divide-dashed divide-line overflow-y-auto pr-1">
              {ledger.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 font-bold">
                  <span className="w-14 shrink-0 text-xs text-ink-soft">{t.log_date ? E.formatShortDate(t.log_date) : '—'}</span>
                  <span className="min-w-0 flex-1 leading-snug">
                    {t.bucket === 'BANKED' ? '🪙' : '⏳'} {t.source_date ? `Skip of ${E.formatShortDate(t.source_date)}, pulled for this missed day` : (REASONS[t.reason] ?? t.reason)}
                    {t.delta < 0 && TAKEN_BACK.includes(t.reason) && ', taken back: you undid it'}
                  </span>
                  <span className={cx('font-display text-base tabular-nums', t.delta > 0 ? 'text-mint-deep' : 'text-sos-ink')}>{t.delta > 0 ? `+${t.delta}` : t.delta}</span>
                </li>
              ))}
            </ul>
          )}
        </Rule>
      </div>

      <div id="settings" className="scroll-mt-4 space-y-4">
        <SectionTitle icon="⚙️">Settings</SectionTitle>
        <SettingsPanel />
      </div>
    </div>
  )
}
