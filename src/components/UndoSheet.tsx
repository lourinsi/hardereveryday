import { Undo2 } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { findLogIn, perfectMonth, skipsUsedText, summaryOfLog, undoPlan } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { ChunkyButton, Notice, Sheet } from './ui'

/** Take back the FINISHED of a day, after saying what it costs: nothing while the day is open, the skips of a rest day once it is over. */
export function UndoSheet({ date, onClose }: { date: E.ISODate; onClose: () => void }) {
  const { snapshot, me, today, isLive, backend, run, busy, groups } = useApp()
  const plan = undoPlan(snapshot, date, today)
  const day = E.formatShortDate(date)
  const open = isLive(date)
  const skips = plan.cost > 1 ? `${plan.cost} skips` : 'a skip'
  const month = E.MONTH_NAMES[E.parseISODate(date).monthIndex]
  const undo = () =>
    void run(
      () => backend.undoWorkout(snapshot.groupId, date),
      (r) => (r.expiring + r.reserved > 0 ? `${day} is a rest day now (${skipsUsedText(r.expiring, r.reserved)})` : `${day} is undone${open ? '. Tap FINISHED again once it is right' : ''}`),
    ).then((r) => r && onClose())
  return (
    <Sheet open onClose={onClose} title={`↩️ Undo ${day}?`}>
      <div className="space-y-4">
        <p className="font-semibold">
          You finished {E.formatWeekdayDate(date)} with {summaryOfLog(findLogIn(snapshot, me.id, date))}.
        </p>
        {plan.why ? (
          <Notice tone="amber" icon={<span className="text-xl">🚫</span>} title="This one can't be undone">
            {plan.why} You can still change what you did with Edit.
          </Notice>
        ) : plan.cost > 0 ? (
          <Notice tone="sos" icon={<span className="text-xl">⚠️</span>} title={`Undoing it uses ${skips}`}>
            {day} is over, so without a workout it becomes a rest day: {skipsUsedText(plan.expiring, plan.reserved)}.{' '}
            {plan.late
              ? `Did it after all? Log it late by ${E.formatCutoff(E.lateUntil(date))} and ${plan.cost > 1 ? 'they come' : 'it comes'} back.`
              : "It's too late to log it again after that."}
          </Notice>
        ) : (
          <p className="text-sm font-bold text-ink-soft">
            {open ? `The day is open again then, and costs nothing. Tap FINISHED again before ${E.formatCutoff(E.addDays(date, 1))} for it to count.` : 'This day was optional, so it costs nothing.'}
          </p>
        )}
        {!plan.why && (
          <ul className="space-y-1 text-sm font-bold empty:hidden">
            {plan.takenBack > 0 && (
              <li>
                🪙 The +{plan.takenBack} reserved skip{plan.takenBack > 1 && 's'} it earned you {plan.takenBack > 1 ? 'go' : 'goes'} back.
              </li>
            )}
            {plan.cost > 0 && perfectMonth(snapshot, me.id, date, today) === 'ON_TRACK' && (
              <li>
                🏅 It ends your perfect {month} (+{E.PERFECT_MONTH_BONUS} reserved skip).
              </li>
            )}
            {groups.length > 1 && <li>👥 It changes in all your groups.</li>}
          </ul>
        )}
        <div className="flex gap-2">
          <ChunkyButton tone="white" className="flex-1" onClick={onClose}>
            {plan.why ? 'Close' : 'Keep it'}
          </ChunkyButton>
          {!plan.why && (
            <ChunkyButton tone={plan.cost > 0 ? 'sos' : 'sky'} className="flex-1" disabled={busy} onClick={undo}>
              <Undo2 className="size-4" strokeWidth={3} /> {plan.cost > 0 ? `Undo (${plan.cost} skip${plan.cost > 1 ? 's' : ''})` : 'Undo it'}
            </ChunkyButton>
          )}
        </div>
      </div>
    </Sheet>
  )
}
