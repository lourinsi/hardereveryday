import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { ExerciseIcon } from './ExerciseIcon'
import { SettingsPanel } from './SettingsPanel'
import { SectionTitle } from './ui'

function RuleCard({ emoji, title, tone, children }: { emoji: string; title: string; tone: string; children: ReactNode }) {
  return (
    <article className={cx('rounded-3xl border-[3px] border-white p-4 shadow-[0_4px_0_0_var(--color-line)]', tone)}>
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
  MONTHLY_BANKED: 'Monthly banked skip',
  SEPT_MIDWAY_GIFT: 'Sept 1 midway gift',
  FARMED_2X: '2× Double Load farmed',
  RESCUE_SOLO: 'Solo rescue reward',
  RESCUE_COOP: 'Co-op rescue reward',
  SKIP_DAY: 'Rest day',
  SKIP_LOCKED_DAY: 'Rest day (month-end lock)',
  SKIP_DAY_AUTO: 'Auto-skip at midnight',
  SKIP_LOCKED_DAY_AUTO: 'Auto-skip at midnight (locked)',
  DEMO_DRAIN: 'Demo: drained',
}

export function RulesTab() {
  const { snapshot } = useApp()
  const totals = E.yearTotals()
  const ledger = [...snapshot.transactions].sort((a, b) => b.id - a.id).slice(0, 80)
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
          <p className="font-display text-lg">1 pull-up = 4 push-ups = 8 squats</p>
          <p>1 pull-up = 4 pts · 1 push-up = 1 pt · 1 squat = 0.5 pt</p>
          <p>Jan 1: 15 → Dec 31: 100 push-ups</p>
        </RuleCard>
        <RuleCard emoji="🏃" title="Cardio / Core days (even days)" tone="bg-mint-wash">
          <div className="flex items-center gap-1">
            <ExerciseIcon kind="distanceTenths" className="size-10" />
            <ExerciseIcon kind="plankSeconds" className="size-10" />
          </div>
          <p className="font-display text-lg">1 km run/walk = 1 min plank</p>
          <p>0.1 km = 6 sec · walking counts too</p>
          <p>Jan 2: 1.5 km → Dec 30: 10.0 km</p>
        </RuleCard>
        <RuleCard emoji="📈" title="Harder every day" tone="bg-cream-deep">
          <p>Each month restarts 5 higher, then +1 every day.</p>
          <div className="mt-2 grid grid-cols-6 gap-1 text-center text-xs font-extrabold">
            {E.MONTH_SHORT.map((m, i) => (
              <div key={m} className="rounded-lg bg-white py-1">
                <div className="text-ink-soft">{m}</div>
                <div className="font-display text-sm">{15 + i * 5}</div>
              </div>
            ))}
          </div>
          <p className="pt-1">
            Mix &amp; match, split sets across the day. Alternating calendar never shifts — skips don&apos;t move it.
          </p>
        </RuleCard>
        <RuleCard emoji="🎟️" title="Skip economy" tone="bg-amber-wash">
          <p>Every month: 4 ⏳ expiring (gone at month-end, back-to-back OK) + 1 🪙 banked (stacks forever).</p>
          <p>Expiring skips always burn first; banked covers the rest.</p>
          <p className="flex items-center gap-1">🔒 Last 2 days of each month are locked: resting costs 2 skips (4 for both).</p>
        </RuleCard>
        <RuleCard emoji="🔓" title="May 1 unlocks" tone="bg-sky-soft/60">
          <p>⭐ Double Load: finish ≥ 2× today → +1 banked skip (max 1/day).</p>
          <p>🤝 Save a Friend when they can&apos;t afford a skip: Solo = your 1× + theirs (+1 skip). Co-op = 2 saviors split their 1×, +1 skip total (they pick).</p>
          <p>No double-dipping one load for farming and a rescue.</p>
        </RuleCard>
        <RuleCard emoji="🎁" title="Sept 1 midway gift" tone="bg-mint-wash">
          <p>+3 banked skips for every member still in the game.</p>
        </RuleCard>
        <RuleCard emoji="📹" title="Accountability" tone="bg-rose-50">
          <p>Toggle “Sent video to Group Chat!” before midnight (Asia/Manila) — workouts, skips and rescues alike.</p>
          <p>Forgot? Add a reason by the end of the next day.</p>
          <p>Saved friends post a public thank-you Story on Facebook and Instagram.</p>
          <p className="font-extrabold">No video + no reason, or out of skips and not saved → ELIMINATED. Libre food for the group 🍕</p>
        </RuleCard>
        <RuleCard emoji="🏁" title="The whole year" tone="bg-violet-50">
          <p>
            {totals.strengthDays} strength days = <b>{totals.pushups.toLocaleString()} push-ups</b>
          </p>
          <p>
            {totals.cardioDays} cardio days = <b>{(totals.cardioTenths / 10).toFixed(1)} km</b>
          </p>
          <p>Videos stay in your group chat — this app stores 0 MB of media.</p>
        </RuleCard>
      </div>

      <section className="card p-4">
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
