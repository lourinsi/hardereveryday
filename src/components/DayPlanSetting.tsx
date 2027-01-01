import { Settings2 } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { useApp } from '../state/appContext'
import { SectionTitle, Sheet } from './ui'

const PLANS: { id: E.DayPlan; icon: string; title: string; days: string }[] = [
  { id: 'STRENGTH', icon: '💪', title: 'Push-ups every day', days: '💪 💪 💪 💪' },
  { id: 'ALTERNATE', icon: '🔁', title: 'Push-ups, then a run', days: '💪 🏃 💪 🏃' },
]
const planOf = (plan: E.DayPlan | undefined) => PLANS.find((p) => p.id === plan) ?? PLANS[0]

/** What my days are until I switch one: push-ups every day, or strength and cardio every other day. */
function DayPlanPicker() {
  const { me, backend, run, busy } = useApp()
  const current = planOf(me.day_plan)
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Workout plan" className="grid gap-3 sm:grid-cols-2">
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
                  p.id === 'ALTERNATE' ? 'Push-ups one day, a run the next 🔁' : 'Push-ups every day 💪',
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
              <div className="mt-1 text-lg leading-none" aria-hidden="true">
                {p.days} …
              </div>
            </button>
          )
        })}
      </div>
      <p className="text-sm font-semibold text-ink-soft">You can still swap any single day. Days you changed yourself stay as they are.</p>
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
        {plan.icon} {plan.title} <Settings2 className="size-4 text-ink-soft" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="🗓️ Workout plan">
        <DayPlanPicker />
      </Sheet>
    </>
  )
}
