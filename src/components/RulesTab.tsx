import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { MAX_GROUPS } from '../lib/types'
import { useApp } from '../state/appContext'
import { ExerciseIcon } from './ExerciseIcon'
import { GroupSwitcher } from './GroupSwitcher'
import { SettingsPanel } from './SettingsPanel'
import { SectionTitle } from './ui'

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
  FARMED_2X: '2× Double Load (retired rule)',
  RESCUE_SOLO: 'Solo rescue reward',
  RESCUE_COOP: 'Co-op rescue reward',
  SKIP_DAY: 'Rest day',
  SKIP_BOSS_DAY: 'Rest day (Boss Day)',
  SKIP_DAY_AUTO: 'Auto-skip at midnight',
  SKIP_BOSS_DAY_AUTO: 'Auto-skip at midnight (Boss Day)',
  // Ledger rows written by the earlier rule set.
  SKIP_LOCKED_DAY: 'Rest day (month-end)',
  SKIP_LOCKED_DAY_AUTO: 'Auto-skip at midnight (month-end)',
  DEMO_DRAIN: 'Demo: drained',
}

/** The month's first strength + cardio targets and its Boss-Day number. */
function monthRow(month: number) {
  const first = E.toISODate(E.CHALLENGE_YEAR, month, 1)
  const second = E.addDays(first, 1)
  const [s, c] = E.dayTypeOf(first) === 'STRENGTH' ? [first, second] : [second, first]
  const last = E.toISODate(E.CHALLENGE_YEAR, month, E.daysInMonth(E.CHALLENGE_YEAR, month))
  return { pushups: E.regularTarget(s), tenths: E.regularTarget(c), boss: E.dayOfYear(last) }
}

function SpecialEventDays() {
  return (
    <ul className="space-y-1.5 pt-1">
      {E.SPECIAL_EVENT_DAYS.map((doy) => {
        const date = E.dateFromDayOfYear(doy)
        const regular = E.missionFor(date)
        const special = E.missionFor(date, 'SPECIAL_EVENT')
        return (
          <li key={doy} className="rounded-2xl bg-white/80 px-3 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-display text-base">
                ⭐ Day {doy} · {E.formatWeekdayDate(date)}
              </span>
              <span className="text-xs font-extrabold text-ink-soft">regular: {E.targetText(regular.family, regular.target)}</span>
            </div>
            <div className="text-xs font-bold text-violet-700">Special Event: {E.missionEquivalents(special).join(' / ')}</div>
          </li>
        )
      })}
    </ul>
  )
}

export function RulesTab() {
  const { snapshot, activeGroup, groups } = useApp()
  const { regular, withSpecials } = E.yearTotals()
  const ledger = [...snapshot.transactions].sort((a, b) => b.id - a.id).slice(0, 80)
  const day1 = E.missionFor(E.CHALLENGE_START)
  const finalBoss = E.getDayInfo(E.CHALLENGE_END)
  return (
    <div className="space-y-6">
      <SectionTitle icon="📜">The rules</SectionTitle>

      <div className="grid gap-3 sm:grid-cols-2">
        <RuleCard emoji="💪" title="Strength days (odd days)" tone="bg-sky-wash">
          <div className="flex items-center gap-1">
            <ExerciseIcon kind="pushups" className="size-10" />
            <ExerciseIcon kind="pullups" className="size-10" />
            <ExerciseIcon kind="squats" className="size-10" />
          </div>
          <p className="font-display text-lg">1 pull-up = 4 push-ups = 12 squats</p>
          <p>Push-up = 1 pt · pull-up = 4 pts · squat = 0.33 pt (3 squats = 1 pt)</p>
          <p>
            Day 1: {E.targetText(day1.family, day1.target)} → Dec 31: {E.formatCount(finalBoss.targetPushups)} push-ups
          </p>
        </RuleCard>
        <RuleCard emoji="🏃" title="Cardio / Core days (even days)" tone="bg-mint-wash">
          <div className="flex items-center gap-1">
            <ExerciseIcon kind="distanceTenths" className="size-10" />
            <ExerciseIcon kind="plankSeconds" className="size-10" />
            <ExerciseIcon kind="jumps" className="size-10" />
          </div>
          <p className="font-display text-lg">0.1 km = 9 sec plank = 20 jumps</p>
          <p>Run or walk in 0.1 km steps · plank in M:SS · skip rope or jumping jacks</p>
          <p>Day 2: 0.1 km → Dec 30: {E.formatKm(E.regularTarget('2027-12-30'))}</p>
        </RuleCard>

        <RuleCard emoji="📈" title="Harder every day" tone="bg-cream-deep" className="sm:col-span-2">
          <p>
            Normal days climb +1 push-up / +0.1 km a day. Strength = <b>month × 10 + day</b> push-ups; Cardio = <b>month × 10 + (day − 1)</b>{' '}
            tenths of a km (Jan = 0 … Dec = 11).
          </p>
          <p>The odd/even calendar never shifts — skips don&apos;t move it. Mix &amp; match and split sets across the day.</p>
          <table className="mt-2 w-full text-center text-xs font-extrabold tabular-nums">
            <thead className="text-ink-soft">
              <tr>
                <th className="py-1 text-left font-extrabold">Month</th>
                <th className="font-extrabold">💪 starts</th>
                <th className="font-extrabold">🏃 starts</th>
                <th className="font-extrabold">🔒 Boss Days</th>
              </tr>
            </thead>
            <tbody className="divide-y-2 divide-dashed divide-line">
              {E.MONTH_SHORT.map((m, i) => {
                const r = monthRow(i)
                return (
                  <tr key={m}>
                    <td className="py-1 text-left font-display text-sm">{m}</td>
                    <td>{E.formatCount(r.pushups)}</td>
                    <td>{E.formatKm(r.tenths)}</td>
                    <td className="text-amber-ink">
                      {E.formatCount(r.boss)} · {E.formatKm(r.boss)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </RuleCard>

        <RuleCard emoji="🔒" title="Month-End Boss Days" tone="bg-amber-wash">
          <p>The last 2 days of every month keep the odd/even calendar, but the target jumps to the month&apos;s final day number.</p>
          <p>
            Jan 30 = {E.formatKm(E.regularTarget('2027-01-30'))} · Jan 31 = {E.regularTarget('2027-01-31')} push-ups … Dec 30 ={' '}
            {E.formatKm(E.regularTarget('2027-12-30'))} · Dec 31 = {finalBoss.targetPushups} push-ups (or{' '}
            {E.missionEquivalents(E.missionFor(E.CHALLENGE_END)).slice(1).join(' / ')}).
          </p>
          <p className="font-extrabold">
            Resting on a Boss Day costs {E.BOSS_SKIP_COST} skips ({E.BOSS_SKIP_COST * 2} for both).
          </p>
        </RuleCard>

        <RuleCard emoji="⭐" title="Special Event Days 100 · 200 · 300" tone="bg-gradient-to-br from-violet-100 to-sun/60">
          <p>Pick one — your pick locks when the day is done:</p>
          <p>
            🏃 the regular cardio (earns nothing extra, split it any way) · 😴 rest for 1 skip · ⭐ the Special Event = the day number in
            push-ups for a flat +{E.SPECIAL_EVENT_BONUS} reserved skips. Push-ups only: it can&apos;t be split into pull-ups or squats.
          </p>
          <SpecialEventDays />
          <p className="pt-1 text-xs">A friend saved on one of these days never earns the +{E.SPECIAL_EVENT_BONUS}.</p>
        </RuleCard>

        <RuleCard emoji="🎟️" title="Skip economy" tone="bg-amber-wash">
          <p>
            Every month: {E.EXPIRING_SKIPS_PER_MONTH} ⏳ expiring (gone at month-end, back-to-back OK) + {E.BANKED_SKIPS_PER_MONTH} 🪙 reserved
            (stacks forever).
          </p>
          <p>Expiring skips always burn first; reserved covers the rest (mixing allowed on {E.BOSS_SKIP_COST}-skip Boss Days). Scheduled rest days set theirs aside in the same order.</p>
          <p className="font-extrabold">
            The only ways to earn more: +{E.SPECIAL_EVENT_BONUS} reserved per Special Event, +{E.RESCUE_BONUS} per friend you save.
          </p>
        </RuleCard>

        <RuleCard emoji="🔓" title="May 1 unlock: Save a Friend" tone="bg-sky-soft/60">
          <p>
            🤝 Save a Friend who can&apos;t afford a skip (0 skips, or fewer than {E.BOSS_SKIP_COST} on a Boss Day): <b>Solo</b> = your 1× + their 1× → you get +1.{' '}
            <b>Co-op</b> = 2 saviors each do their 1× and split the friend&apos;s 1× → +1 total, the friend picks who gets it.
          </p>
          <p>Rescues pay strictly +{E.RESCUE_BONUS}, even on Boss Days.</p>
        </RuleCard>

        {E.ENABLE_SEPT_GIFT && (
          <RuleCard emoji="🎁" title="Sept 1 midway gift" tone="bg-mint-wash">
            <p>+{E.SEPT_GIFT_SKIPS} reserved skips for every member still in the game.</p>
          </RuleCard>
        )}

        <RuleCard emoji="👥" title="Two groups, two games" tone="bg-violet-50">
          <p>
            Each group keeps its own workouts, skips, rescues and eliminations. You can be in up to {MAX_GROUPS} groups.
          </p>
          <p>Work out once: when you finish, “Also count this for…” marks your other group done too. Skips are never shared, and each group chat needs its own video.</p>
          <p>Joining a group starts a fresh game there. Leaving and coming back continues the old one.</p>
        </RuleCard>

        <RuleCard emoji="📹" title="Accountability" tone="bg-rose-50">
          <p>Toggle “Sent video to Group Chat!” before midnight (Asia/Manila) — workouts, skips and rescues alike.</p>
          <p>Forgot? Add a reason by the end of the next day.</p>
          <p>Saved friends pay the thank-you tax: a public Story on Facebook and Instagram.</p>
          <p className="font-extrabold">No video + no reason, or out of skips and not saved → ELIMINATED. Libre food for the group 🍕</p>
        </RuleCard>

        <RuleCard emoji="🏁" title="The whole year" tone="bg-violet-50">
          <p>
            Regular path: {regular.strengthDays} strength days = <b>{E.formatCount(regular.pushups)} push-ups</b> · {regular.cardioDays} cardio days ={' '}
            <b>{E.formatKm(regular.cardioTenths)}</b>
          </p>
          <p>
            All 3 Special Events as push-ups: {withSpecials.strengthDays} days = <b>{E.formatCount(withSpecials.pushups)} push-ups</b> ·{' '}
            {withSpecials.cardioDays} days = <b>{E.formatKm(withSpecials.cardioTenths)}</b>
          </p>
          <p>Videos stay in your group chat — this app stores 0 MB of media.</p>
          <details className="pt-1">
            <summary className="cursor-pointer font-extrabold text-violet-700">Nerdy math (how the app scores)</summary>
            <p className="pt-1 text-xs">
              Strength: pull-ups×12 + push-ups×3 + squats ≥ target×3. Cardio: tenths×180 + plank sec×20 + jumps×9 ≥ target×180. Whole numbers
              only, so nobody is ever short by a rounding error.
            </p>
          </details>
        </RuleCard>
      </div>

      {groups.length > 1 && <GroupSwitcher />}

      <section id="skip-ledger" className="card scroll-mt-4 p-4">
        <SectionTitle icon="🧾" className="mb-3">
          My skip ledger{activeGroup ? ` · ${activeGroup.name}` : ''}
        </SectionTitle>
        {ledger.length === 0 ? (
          <p className="text-sm font-bold text-ink-soft">No skip activity yet — wallets fill up on the 1st of each 2027 month.</p>
        ) : (
          <ul className="max-h-80 divide-y-2 divide-dashed divide-line overflow-y-auto pr-1">
            {ledger.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2 text-sm font-bold">
                <span className="w-14 shrink-0 text-xs text-ink-soft">{t.log_date ? E.formatShortDate(t.log_date) : '—'}</span>
                <span className="min-w-0 flex-1 truncate">
                  {t.bucket === 'BANKED' ? '🪙' : '⏳'} {REASONS[t.reason] ?? t.reason}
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
