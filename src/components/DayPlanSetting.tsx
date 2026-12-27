import { Settings2 } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { SectionTitle, Sheet } from './ui'

const firstDays = (plan: E.DayPlan) =>
  ['2027-01-01', '2027-01-02', '2027-01-03'].map((d) => `${E.formatShortDate(d)} = ${E.targetText(E.planDayType(plan, d), E.dayNumber(d))}`).join(', ')

const PLANS: { id: E.DayPlan; icon: string; title: string }[] = [
  { id: 'STRENGTH', icon: '💪', title: 'Push-ups every day' },
  { id: 'ALTERNATE', icon: '🔁', title: 'Every other day' },
]
const planOf = (plan: E.DayPlan | undefined) => PLANS.find((p) => p.id === plan) ?? PLANS[0]

/** What my days are until I switch one: push-ups every day, or strength and cardio every other day. */
function DayPlanPicker() {
  const { me, backend, run, busy } = useApp()
  const current = planOf(me.day_plan)
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Workout plan" className="grid gap-2 sm:grid-cols-2">
        {PLANS.map((p) => {
          const active = p === current
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={busy}
              onClick={() =>
                !active &&
                void run(
                  () => backend.setDayPlan(p.id).then(() => true),
                  p.id === 'ALTERNATE' ? 'Your calendar now goes strength, cardio, strength, cardio 🔁' : 'Your calendar is push-ups every day now 💪',
                )
              }
              className={cx(
                'btn-press rounded-2xl border-[3px] px-3 py-2.5 text-left transition-colors',
                active ? 'border-white bg-gradient-to-br from-sky-pop to-blue-500 text-white shadow-[0_5px_0_0_#1d4ed8]' : 'border-line bg-white text-ink shadow-[0_4px_0_0_var(--color-line)]',
              )}
            >
              <div className="font-display text-base leading-tight font-semibold">
                <span aria-hidden="true">{p.icon}</span> {p.title}
                {active && ' ✓'}
              </div>
              <div className={cx('mt-0.5 text-xs font-bold', active ? 'text-white/90' : 'text-ink-soft')}>
                {p.id === 'ALTERNATE' && 'Strength, cardio, strength, cardio. '}
                {firstDays(p.id)} …
              </div>
            </button>
          )
        })}
      </div>
      <p className="text-sm font-semibold text-ink-soft">
        Either way you can switch any single day: open it in the Calendar and tap 💪 Strength or 🏃 Cardio. It weighs the same both ways, 10 push-ups = 1 km, and you can mix both in one workout. Changing the plan
        leaves the days you switched yourself, or already logged something on, as they are.
      </p>
    </div>
  )
}

/** The card in the settings. */
export function DayPlanSetting() {
  return (
    <section id="workout-plan" className="card space-y-3 p-4">
      <SectionTitle icon="🗓️">Workout plan</SectionTitle>
      <DayPlanPicker />
    </section>
  )
}

/** On my own calendar: which plan it follows, and the same setting one tap away. */
export function DayPlanButton() {
  const { me } = useApp()
  const [open, setOpen] = useState(false)
  const plan = planOf(me.day_plan)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="btn-press inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-white px-3 py-1.5 text-sm font-extrabold text-ink shadow-[0_3px_0_0_var(--color-line)]"
      >
        <Settings2 className="size-4 text-ink-soft" /> Plan: {plan.icon} {plan.title}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="🗓️ Workout plan">
        <DayPlanPicker />
      </Sheet>
    </>
  )
}
