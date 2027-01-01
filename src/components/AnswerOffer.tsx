import { Check, X } from 'lucide-react'
import * as E from '../lib/harderEveryday'
import { dayPhrase, namesOf } from '../lib/notifications'
import { isWaiting, perfectMonth } from '../lib/selectors'
import type { RescueRequest } from '../lib/types'
import { useApp } from '../state/appContext'
import { ChunkyButton } from './ui'

/** "Will you accept?" My yes or no to a friend's offer, in the bell and on the day itself. Once I've answered, one button to change my mind. */
export function AnswerOffer({ r }: { r: RescueRequest }) {
  const { snapshot, me, today, backend, run, busy } = useApp()
  const saidNo = r.status !== 'OPEN'
  const helper = namesOf(snapshot, [r.savior_1_id])
  const answer = (accept: boolean) =>
    void run(
      () => backend.answerHelp(r.id, accept),
      accept
        ? `Accepted! ${helper} is helping you ${dayPhrase(r.request_date, today)} 🤝`
        : `You said no thanks to ${helper}. You can still change your mind`,
    )
  if (!isWaiting(r)) {
    const Icon = saidNo ? Check : X
    return (
      <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => answer(saidNo)}>
        <Icon className="size-4" strokeWidth={3} /> {saidNo ? 'Accept after all' : 'No thanks after all'}
      </ChunkyButton>
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <ChunkyButton tone="mint" size="sm" className="flex-1" disabled={busy} onClick={() => answer(true)}>
          <Check className="size-4" strokeWidth={3} /> Accept
        </ChunkyButton>
        <ChunkyButton tone="white" size="sm" className="flex-1" disabled={busy} onClick={() => answer(false)}>
          <X className="size-4" strokeWidth={3} /> No thanks
        </ChunkyButton>
      </div>
      <p className="text-xs font-bold text-ink-soft">
        If you accept, you keep your skips, and owe a thank-you Story on Facebook and Instagram. You can change your mind
        until it&apos;s done.
        {perfectMonth(snapshot, me.id, r.request_date, today) === 'ON_TRACK' &&
          ` It does end your perfect ${E.MONTH_NAMES[E.parseISODate(r.request_date).monthIndex]} (+${E.PERFECT_MONTH_BONUS} reserved skip).`}
      </p>
    </div>
  )
}
