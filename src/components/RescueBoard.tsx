import { Bot, Check, HeartHandshake, LogOut } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { dayPhrase, namesOf } from '../lib/notifications'
import {
  dayTypeIn,
  declinedOffers,
  findLogIn,
  groupNames,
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
import type { Profile, RescueRequest, Snapshot } from '../lib/types'
import { useApp } from '../state/appContext'
import { AnswerOffer } from './AnswerOffer'
import { Avatar } from './Avatar'
import { RescueSheet } from './RescueSheet'
import { Checkbox, ChunkyButton, Pill } from './ui'

/** Who helps whom, as two faces. */
function Pair({ helper, target }: { helper?: Profile; target: Profile }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center">
      {helper ? (
        <Avatar profile={helper} className="z-1" />
      ) : (
        <span className="z-1 grid size-12 place-items-center rounded-full border-2 border-dashed border-line-strong bg-cream font-display text-xl font-semibold text-ink-soft">?</span>
      )}
      <Avatar profile={target} className="-ml-3.5" />
    </span>
  )
}

/** The same in words. */
function sentenceOf(s: Snapshot, r: RescueRequest): string {
  const iHelp = r.savior_1_id === s.meId
  const who = nameOf(s, r.savior_1_id)
  const whom = nameOf(s, r.target_user_id, 'you')
  if (!r.savior_1_id) return r.target_user_id === s.meId ? 'You asked for help' : `${whom} needs a helper`
  if (r.status === 'COMPLETED') return `${who} ${r.late ? 'saved' : 'helped'} ${whom}`
  return isWaiting(r) ? `${who} offered to help ${whom}` : `${who} ${iHelp ? 'help' : 'helps'} ${whom}`
}

/**
 * How far the helper is, once it's agreed and the day is here. Their load always rides on their Regular workout of the day (never the Special Event), so it is
 * shown as strength or cardio, whichever theirs is.
 */
function Progress({ r, helperId }: { r: RescueRequest; helperId: string }) {
  const { snapshot } = useApp()
  const share = r.savior_1_share_units
  const mission = E.missionFor(r.request_date, dayTypeIn(snapshot, helperId, r.request_date))
  const log = findLogIn(snapshot, helperId, r.request_date)
  const onSpecial = log?.mode === 'SPECIAL_EVENT'
  const otherLoads = (log?.rescue_carry_units ?? 0) + reservedLoadOf(snapshot, helperId, r.request_date) - share
  const missing = E.loadUnits(share) - E.carryCapacity(mission, log && !onSpecial ? unitsOfLog(log) : 0, otherLoads)
  const ready = missing <= 0 && workedOut(log)
  return (
    <Pill tone={ready ? 'mint' : 'amber'}>
      {onSpecial ? 'On the Special Event' : ready ? 'Load ready ✓' : missing <= 0 ? 'Not finished yet' : `${E.formatUnits(mission.family, missing)} to go`}
    </Pill>
  )
}

function RescueItem({ r, onJoin }: { r: RescueRequest; onJoin: (r: RescueRequest) => void }) {
  const { snapshot, me, today, groups, isLive, backend, demo, run, busy, canLog, canPlan, celebrate } = useApp()
  const target = personIn(snapshot, r.target_user_id)
  if (!target) return null
  const isTarget = r.target_user_id === me.id
  const reward = E.rescueRewardText(r.request_date)
  const isHelper = r.savior_1_id === me.id
  const simulatedTarget = !!demo && !isTarget
  const taken = !!r.savior_1_id
  const waiting = isWaiting(r)
  // Agreed on, and today is the day.
  const underway = r.status === 'OPEN' && taken && !waiting && isLive(r.request_date)
  const done = underway && helpWillCount(snapshot, r)
  const details = [
    r.request_date === today ? 'Today' : E.formatWeekdayDate(r.request_date),
    // What it takes, for whoever wants to.
    !taken && E.targetText(dayTypeIn(snapshot, r.target_user_id, r.request_date), E.dayNumber(r.request_date)),
    // Where it counts: a friend's help only does in the groups the two share.
    groups.length > 1 && groupNames(snapshot, r.group_ids) && `👥 ${groupNames(snapshot, r.group_ids)}`,
  ]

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
        <Pair helper={personIn(snapshot, r.savior_1_id)} target={target} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <h4 className="font-display text-lg leading-tight font-semibold wrap-anywhere">{sentenceOf(snapshot, r)}</h4>
          <p className="text-xs font-extrabold text-ink-soft">{details.filter(Boolean).join(' · ')}</p>
          <div className="flex flex-wrap gap-1.5 pt-0.5 empty:hidden">
            {waiting && !isTarget && <Pill tone="amber">Waiting for a yes</Pill>}
            {underway && r.savior_1_id && !r.late && <Progress r={r} helperId={r.savior_1_id} />}
            {r.status === 'COMPLETED' && <Pill tone="amber">+{E.rescueBonusOf(r.request_date)} 🪙</Pill>}
          </div>
        </div>
      </header>

      {underway && (
        <p className="text-sm font-bold text-ink-soft">
          {done ? `✅ It counts at ${E.CUTOFF}${isHelper || isTarget ? ', or tap “Mark as helped” now' : ''}.` : `⏰ It only counts if it's finished by ${E.CUTOFF}.`}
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
                  isTarget ? 'Help cancelled' : waiting ? 'Offer taken back' : `You stepped out. ${target.display_name} needs a helper again`,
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
            💌 Thank-you tax {isTarget ? '(required)' : `· ${target.display_name}`}
          </div>
          {(['fb', 'ig'] as const).map((k) => {
            const on = k === 'fb' ? r.fb_story_posted : r.ig_story_posted
            const label = k === 'fb' ? 'Public Story on Facebook' : 'Public Story on Instagram'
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
        🙅 You said no to {namesOf(snapshot, [r.savior_1_id])}&apos;s help {dayPhrase(r.request_date, today)}.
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
