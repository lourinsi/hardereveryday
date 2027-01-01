import { Bot, Check, HeartHandshake, LogOut } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { dayPhrase, namesOf } from '../lib/notifications'
import {
  dayTypeIn,
  declinedOffers,
  findLogIn,
  helpWillCount,
  isInvolved,
  isWaiting,
  nameOf,
  personIn,
  reservedLoadOf,
  rescuesOn,
  unitsOfLog,
  upcomingHelp,
  workedOut,
} from '../lib/selectors'
import type { RescueRequest } from '../lib/types'
import { useApp } from '../state/appContext'
import { AnswerOffer } from './AnswerOffer'
import { Avatar } from './Avatar'
import { RescueSheet } from './RescueSheet'
import { Checkbox, ChunkyButton, Pill } from './ui'

/**
 * The helper's load always rides on their Regular workout of the day (never the Special Event), so it is shown as strength
 * or cardio, whichever theirs is. A missed day is done on the day after it, and shown as what it was for the friend.
 */
function HelperRow({ r }: { r: RescueRequest }) {
  const { snapshot, isLive } = useApp()
  const helperId = r.savior_1_id
  const share = helperId ? r.savior_1_share_units : E.loadFor(r.request_date)
  const mission = E.missionFor(r.request_date, dayTypeIn(snapshot, r.late ? r.target_user_id : (helperId ?? r.target_user_id), r.request_date))
  const fmt = (u: number) => E.formatUnits(mission.family, u)
  const load = E.loadUnits(share)
  if (!helperId) {
    return (
      <li className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-line-strong px-3 py-2 text-sm font-bold text-ink-soft">
        <span className="grid size-9 place-items-center rounded-full bg-cream-deep">?</span>
        Needs a helper · {fmt(load)} to carry
      </li>
    )
  }
  const p = personIn(snapshot, helperId)
  const log = findLogIn(snapshot, helperId, r.request_date)
  const onSpecial = log?.mode === 'SPECIAL_EVENT'
  /** Once it's agreed, and the day is here. */
  const underway = r.status === 'OPEN' && !r.late && !!r.accepted_at && isLive(r.request_date)
  const otherLoads = (log?.rescue_carry_units ?? 0) + reservedLoadOf(snapshot, helperId, r.request_date) - share
  const missing = load - E.carryCapacity(mission, log && !onSpecial ? unitsOfLog(log) : 0, otherLoads)
  const carried = missing <= 0
  const ready = carried && workedOut(log)
  return (
    <li className="flex items-center gap-2.5 rounded-2xl border-2 border-line bg-white px-3 py-2">
      {p && <Avatar profile={p} size="sm" />}
      <div className="min-w-0 flex-1">
        <div className="truncate font-display font-semibold">{nameOf(snapshot, helperId)}</div>
        <div className="text-xs font-bold text-ink-soft">
          {r.late ? `Did ${fmt(load)} on top of their own workout` : `Own ${fmt(mission.requiredUnits)} + carry ${fmt(load)}`}
        </div>
      </div>
      {underway && (
        <span className={cx('rounded-xl px-2 py-1 text-xs font-extrabold', ready ? 'bg-mint-wash text-mint-deep' : 'bg-amber-wash text-amber-ink')}>
          {onSpecial ? 'On the Special Event' : ready ? 'Load ready ✓' : carried ? 'Not finished yet' : `${fmt(missing)} to go`}
        </span>
      )}
      {r.status === 'COMPLETED' && <Pill tone="amber">+{E.rescueBonusOf(r.request_date)} skip{E.rescueBonusOf(r.request_date) > 1 && 's'}</Pill>}
    </li>
  )
}

/** Where a request stands, in a word or two. */
function stateOf(r: RescueRequest, today: E.ISODate) {
  if (r.status !== 'OPEN') return r.late ? 'saved' : r.status.toLowerCase()
  if (isWaiting(r)) return 'waiting for a yes'
  if (!r.savior_1_id) return 'needs a helper'
  return r.request_date > today ? 'planned' : 'in progress'
}

function RescueItem({ r, onJoin }: { r: RescueRequest; onJoin: (r: RescueRequest) => void }) {
  const { snapshot, me, today, isLive, backend, demo, run, busy, canLog, canPlan, celebrate } = useApp()
  const target = personIn(snapshot, r.target_user_id)
  if (!target) return null
  const isTarget = r.target_user_id === me.id
  const reward = E.rescueRewardText(r.request_date)
  const isHelper = r.savior_1_id === me.id
  const simulatedTarget = !!demo && !isTarget
  const whose = isTarget ? 'your' : `${target.display_name}'s`
  const taken = !!r.savior_1_id
  const waiting = isWaiting(r)
  const tone = r.status === 'COMPLETED' ? 'mint' : r.status === 'OPEN' ? 'amber' : 'slate'
  // Agreed on, and today is the day.
  const underway = r.status === 'OPEN' && taken && !waiting && isLive(r.request_date)
  const done = underway && helpWillCount(snapshot, r)

  const complete = () =>
    run(
      () => backend.completeRescueSolo(r.id),
      () => {
        celebrate()
        return isTarget ? `${nameOf(snapshot, r.savior_1_id)} helped you and gets ${reward}` : `You helped ${target.display_name}! ${reward}`
      },
    )

  return (
    <article className={cx('card space-y-3 p-4', r.status === 'OPEN' && 'border-amber-pop/60')}>
      <header className="flex items-center gap-3">
        <Avatar profile={target} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-lg font-semibold">
            {r.late ? `🛟 Saving ${whose} missed day` : isTarget ? 'Help for you' : `Help for ${target.display_name}`}
          </div>
          <div className="text-xs font-extrabold text-ink-soft">
            {r.request_date === today && 'Today · '}
            {E.formatWeekdayDate(r.request_date)}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <Pill tone={tone}>{stateOf(r, today)}</Pill>
          </div>
        </div>
      </header>

      <ul>
        <HelperRow r={r} />
      </ul>
      {underway && (
        <p className="text-sm font-bold text-ink-soft">
          {done
            ? `✅ It's done. It counts by itself at ${E.CUTOFF}, or right away with “Mark as helped”.`
            : `⏳ It counts by itself at ${E.CUTOFF}, once it is logged and finished. If it isn't by then, it doesn't count.`}
        </p>
      )}

      {waiting && isTarget && canPlan(r.request_date) && <AnswerOffer r={r} />}
      {r.status === 'OPEN' && !(waiting && isTarget) && canPlan(r.request_date) && (
        <div className="flex flex-wrap gap-2">
          {(isHelper || isTarget) && taken && !waiting && canLog(r.request_date) && (
            <ChunkyButton tone="mint" size="md" disabled={busy} onClick={() => void complete()}>
              <Check className="size-5" /> Mark as helped
            </ChunkyButton>
          )}
          {!isTarget && !taken && (
            <ChunkyButton tone="coral" size="md" onClick={() => onJoin(r)}>
              <HeartHandshake className="size-5" /> Help {target.display_name}
            </ChunkyButton>
          )}
          {demo && waiting && simulatedTarget && (
            <>
              <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => void run(() => demo.answerFor(r.id, true), `${target.display_name} accepted 🎉 (demo)`)}>
                <Bot className="size-4" /> {target.display_name} accepts
              </ChunkyButton>
              <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => void run(() => demo.answerFor(r.id, false), `${target.display_name} said no thanks (demo)`)}>
                <Bot className="size-4" /> {target.display_name} says no
              </ChunkyButton>
            </>
          )}
          {demo && isTarget && !taken && (
            <ChunkyButton tone="white" size="sm" disabled={busy} onClick={() => void run(() => demo.simulateHelper(r.id), 'A friend is helping you (demo)')}>
              <Bot className="size-4" /> A friend helps
            </ChunkyButton>
          )}
          {isTarget && taken && <AnswerOffer r={r} />}
          {(isHelper || (isTarget && !taken)) && (
            <ChunkyButton
              tone="white"
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  () => backend.cancelRescue(r.id),
                  isTarget ? 'Help cancelled' : waiting ? 'Offer taken back. You can offer again any time' : `You stepped out. You can still come back to help ${target.display_name}`,
                )
              }
            >
              <LogOut className="size-4" /> {isTarget ? 'Cancel' : waiting ? 'Take it back' : 'Step out'}
            </ChunkyButton>
          )}
        </div>
      )}

      {r.status === 'COMPLETED' && (
        <div className="space-y-2 rounded-2xl border-2 border-violet-200 bg-violet-50 p-3">
          <div className="font-display font-semibold text-violet-800">
            Thank-you tax {isTarget ? '(required)' : `· ${target.display_name}`}
          </div>
          {(['fb', 'ig'] as const).map((k) => {
            const on = k === 'fb' ? r.fb_story_posted : r.ig_story_posted
            const label = k === 'fb' ? 'Posted a public thank-you Story on Facebook' : 'Posted a public thank-you Story on Instagram'
            return (
              <div key={k} className="flex items-center gap-2.5 text-sm font-bold">
                <Checkbox
                  checked={on}
                  label={label}
                  // Each tick sends both, so the next one waits until this one is in.
                  disabled={!isTarget || busy}
                  onChange={(next) =>
                    void run(() =>
                      backend.confirmThankYou(r.id, k === 'fb' ? next : r.fb_story_posted, k === 'ig' ? next : r.ig_story_posted),
                    )
                  }
                />
                <span className={cx(!on && 'text-ink-soft')}>{label}</span>
              </div>
            )
          })}
        </div>
      )}
    </article>
  )
}

/** An offer I said no to, for as long as I can still change my mind. */
function DeclinedOffer({ r }: { r: RescueRequest }) {
  const { snapshot, today } = useApp()
  return (
    <article className="card flex flex-wrap items-center justify-between gap-3 p-4">
      <p className="text-sm font-bold">
        🙅 You said no thanks to {namesOf(snapshot, [r.savior_1_id])}&apos;s help {dayPhrase(r.request_date, today)}.
      </p>
      <AnswerOffer r={r} />
    </article>
  )
}

function RescueList({ items }: { items: RescueRequest[] }) {
  const { snapshot } = useApp()
  const [joining, setJoining] = useState<RescueRequest | null>(null)
  return (
    <div className="space-y-3">
      {items.map((r) => (r.declined_at ? <DeclinedOffer key={r.id} r={r} /> : <RescueItem key={r.id} r={r} onJoin={setJoining} />))}
      {joining && (
        <RescueSheet friend={personIn(snapshot, joining.target_user_id)} date={joining.request_date} onClose={() => setJoining(null)} />
      )}
    </div>
  )
}

/**
 * Who is getting help in the group that day; with `involving`, only where that person is helped or helping,
 * and for me also what I said no to.
 */
export function RescueBoard({ date, involving, emptyText }: { date: E.ISODate; involving?: string; emptyText?: string }) {
  const { snapshot, me, today } = useApp()
  const items = rescuesOn(snapshot, date).filter((r) => !involving || isInvolved(r, involving))
  if (involving === me.id) items.push(...declinedOffers(snapshot, me.id, today).filter((r) => r.request_date === date))
  if (items.length === 0) {
    return emptyText ? <p className="rounded-2xl border-2 border-dashed border-line-strong p-4 text-center text-sm font-bold text-ink-soft">{emptyText}</p> : null
  }
  return <RescueList items={items} />
}

/**
 * Help still to come on other days than the one on screen: the whole group's, or only where that person is
 * helped or helping, and for me also friends who still need a helper, and what I said no to.
 */
export function UpcomingHelp({ date, involving }: { date: E.ISODate; involving?: string }) {
  const { snapshot, me, today } = useApp()
  const items = upcomingHelp(snapshot, today, date, involving)
  const declined = involving === me.id ? declinedOffers(snapshot, me.id, today).filter((r) => r.request_date !== date) : []
  if (items.length + declined.length === 0) return null
  return (
    <section className="space-y-3">
      {items.length > 0 && <h3 className="font-display text-base font-semibold">🗓️ Help coming up</h3>}
      <RescueList items={[...items, ...declined]} />
    </section>
  )
}
