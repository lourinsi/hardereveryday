import { Bot, Check } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { dayList, namesOf } from '../lib/notifications'
import { cutoffPlan, dayTypeIn, helpersOf, owedDays, plannedRests, rescueForTarget, rescuesReceived } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { Checkbox, ChunkyButton } from './ui'

/** One missed day, and in a grace period the way to clear it. Just confirming isn't enough: it takes a note, or the proof. */
function OwedDay({ date, clearable }: { date: E.ISODate; clearable: boolean }) {
  const { snapshot, me, activeGroup, backend, run, busy, celebrate } = useApp()
  const [note, setNote] = useState('')
  const [proof, setProof] = useState(false)
  const mission = E.missionFor(date, dayTypeIn(snapshot, me.id, date))
  const day = E.formatShortDate(date)
  const ready = proof || note.trim().length >= E.GRACE_NOTE_MIN
  const what = (
    <div>
      <div className="font-display text-base font-semibold">
        {mission.family === 'STRENGTH' ? '💪' : '🏃'} {E.formatWeekdayDate(date)} · {E.targetText(mission.family, mission.target)}
      </div>
      <div className="text-xs font-bold text-ink-soft">or {E.alternativesText(mission)}</div>
    </div>
  )
  if (!clearable) return <li className="rounded-2xl bg-white p-3">{what}</li>
  return (
    <li className="rounded-2xl bg-white p-3">
      <form
        className="space-y-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          void run(
            () => backend.selfClearGraceDay(snapshot.groupId, date, note, proof),
            () => {
              celebrate()
              return `${day} is cleared ✅`
            },
          )
        }}
      >
        {what}
        <input
          value={note}
          maxLength={280}
          aria-label={`Note about ${day}`}
          placeholder="Short note, e.g. did all of it last night"
          onChange={(e) => setNote(e.target.value)}
          className="block w-full min-w-0 rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-base font-semibold"
        />
        <div className="flex items-center gap-2.5 text-sm font-bold">
          <span className="text-ink-soft">or</span>
          <Checkbox checked={proof} onChange={setProof} label={`Proof of ${day} posted`} />
          <span>{activeGroup ? 'Proof posted in the group chat' : 'Proof posted'}</span>
        </div>
        <ChunkyButton type="submit" tone="mint" size="sm" disabled={busy || !ready}>
          <Check className="size-4" strokeWidth={3} /> I did it, clear {day}
        </ChunkyButton>
      </form>
    </li>
  )
}

/** My missed days that still have to be sorted out: a grace period to clear them in, or a last day on which a friend can save it. */
export function OwedDays() {
  const { snapshot, me, today, demo, run, busy } = useApp()
  const owed = owedDays(snapshot, me.id)
  if (owed.length === 0 || !me.grace_start_date || !me.grace_deadline_date) return null
  const grace = me.status === 'GRACE'
  const cutoff = E.formatCutoff(me.grace_deadline_date)
  const them = owed.length > 1 ? 'them' : 'it'

  const plan = cutoffPlan(snapshot, me, today)
  const pulled = E.pulledDays(plan ?? [])
  const s = (n: number) => (n === 1 ? '' : 's')
  const otherwise = !plan
    ? `you're out (libre food 🍕).${plannedRests(snapshot.logs, me.id).length > 0 ? " Your scheduled skips aren't enough to cover it, so they stay untouched." : ''}`
    : pulled.length > 0
      ? `your closest scheduled skip${s(pulled.length)} (${dayList(pulled)}) will be used automatically.`
      : `${plan.length} skip${s(plan.length)} will be used automatically.`

  // A friend can still save yesterday, today.
  const yesterday = E.addDays(today, -1)
  const half = rescueForTarget(snapshot, me.id, yesterday)
  const full = rescuesReceived(snapshot, me.id, yesterday) >= E.MAX_RESCUES_PER_MONTH
  const day = E.formatShortDate(yesterday)
  const friends = !owed.includes(yesterday)
    ? null
    : full
      ? `${E.MAX_RESCUES_PER_MONTH}/${E.MAX_RESCUES_PER_MONTH} monthly rescues used, so friends can't save ${day}.`
      : half
        ? `${namesOf(snapshot, helpersOf(half))} did half of ${day}. A second friend has to do the rest before ${E.CUTOFF}.`
        : `A friend can ${grace ? 'also ' : ''}save ${day} for you, today only. They see it in their 🔔.`
  const save = (mode: E.RescueMode) => void run(() => demo!.saveMe(snapshot.groupId, mode), `${day} is saved (demo) 🛟`)

  return (
    <section
      aria-label={grace ? 'Grace period' : 'Last chance'}
      className={cx('space-y-3 rounded-[1.75rem] border-[3px] p-4', grace ? 'border-amber-pop/70 bg-amber-wash' : 'border-sos/60 bg-sos-wash')}
    >
      <div>
        <h3 className={cx('font-display text-lg font-semibold', grace ? 'text-amber-ink' : 'text-sos-ink')}>
          {grace ? `⏳ Grace Day ${E.graceDay(today, me.grace_start_date)}/${E.GRACE_DAYS}` : '🚨 Last Chance'} · Deadline: {E.formatShortDate(me.grace_deadline_date)}, {E.CUTOFF}
        </h3>
        <p className="text-sm font-bold">
          {grace
            ? `You missed ${dayList(owed)}. Do ${them} now, on top of today's workout, then say so here.`
            : `You missed ${dayList(owed)}, and that month's grace period is used up. Only a friend can still save ${them}.`}
        </p>
      </div>
      <ul className="space-y-2">
        {owed.map((d) => (
          <OwedDay key={d} date={d} clearable={grace} />
        ))}
      </ul>
      {friends && <p className="text-sm font-bold">🛟 {friends}</p>}
      <p className="text-sm font-extrabold">
        If unresolved by {cutoff}, {otherwise}
      </p>
      {demo && friends && !full && (
        <div className="flex flex-wrap gap-2">
          <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => save('SOLO')}>
            <Bot className="size-4" /> A friend saves {day}
          </ChunkyButton>
          {!half && (
            <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => save('COOP')}>
              <Bot className="size-4" /> Two friends (co-op)
            </ChunkyButton>
          )}
        </div>
      )}
    </section>
  )
}
