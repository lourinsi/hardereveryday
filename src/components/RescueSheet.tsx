import { HeartHandshake } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { dayPhrase, namesOf } from '../lib/notifications'
import { badgeFor, dayTypeIn, findLogIn, friendsOf, helpersOf, isWaiting, rescueForTarget, whyNotHelp } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar, PersonPill } from './Avatar'
import { DayBar } from './DayBar'
import { DayLoading } from './DayLoading'
import { ChunkyButton, Notice, Sheet } from './ui'

export function ModeButton({
  tone,
  title,
  children,
  onClick,
  disabled = false,
}: {
  tone: 'coral' | 'sky'
  title: ReactNode
  children: ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  const { busy } = useApp()
  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={onClick}
      className={cx(
        'btn-press block w-full rounded-3xl border-[3px] border-white bg-gradient-to-b p-4 text-left text-white disabled:opacity-50',
        tone === 'coral' ? 'from-coral to-tangerine shadow-[0_5px_0_0_#e05a4a]' : 'from-sky-pop to-blue-500 shadow-[0_5px_0_0_#1d4ed8]',
      )}
    >
      <div className="font-display text-xl font-semibold">{title}</div>
      <div className="mt-1 text-sm font-bold text-white/95">{children}</div>
    </button>
  )
}

/** Solo or co-op for one friend on one day, or why it can't be that day. */
function HelpOptions({ friend, date, onClose }: { friend: Profile; date: E.ISODate; onClose: () => void }) {
  const { snapshot, backend, run, me, today, isLive, setTab, setSelectedDate, practice } = useApp()
  const name = friend.display_name
  const day = dayPhrase(date, today)
  const info = E.getDayInfo(date)
  // Help always covers the day's Regular 1× (never the Special Event), done the way my own day is: strength or cardio.
  const mission = E.missionFor(date, dayTypeIn(snapshot, me.id, date))
  const theirType = dayTypeIn(snapshot, friend.id, date)
  const load = E.loadFor(date)
  const [share1, share2] = E.coopShares(load)
  const fmt = (part: number) => E.formatLoad(mission.family, part)

  const why = whyNotHelp(snapshot, friend, date, today)
  if (why) return <Notice tone="amber" icon={<span className="text-xl">🙅</span>} title={`You can't help ${name} ${day}`}>{why}</Notice>

  const r = rescueForTarget(snapshot, friend.id, date)
  const helping = !!r && helpersOf(r).includes(me.id)
  const partner = r && !helping ? r.savior_1_id : null
  const open = !r?.savior_2_id
  const saidYes = !!r?.accepted_at
  const saidNo = !r && snapshot.rescues.some((x) => x.declined_at && x.target_user_id === friend.id && x.request_date === date && helpersOf(x).includes(me.id))
  const resting = findLogIn(snapshot, friend.id, date)?.skip_planned
  const short = badgeFor(snapshot, friend, date, today) === 'SOS'

  const offer = (mode: E.RescueMode) =>
    void run(
      () => backend.offerHelp(friend.id, date, snapshot.groupId, mode),
      (x) =>
        practice
          ? `That's how you offer help! This was practice, so ${name} won't hear about it.`
          : x.accepted_at
            ? `You're helping ${name} ${day} 💪`
            : `Offer sent! ${name} can accept it in their 🔔`,
    ).then((x) => {
      if (!x) return
      onClose()
      if (!x.accepted_at || !isLive(date)) return
      setSelectedDate(date)
      setTab('today')
    })

  return (
    <>
      <div className={cx('flex items-center gap-3 rounded-2xl border-2 p-3', short ? 'border-sos/40 bg-sos-wash/60' : 'border-sky-pop/40 bg-sky-wash')}>
        <Avatar profile={friend} />
        <p className="text-sm font-bold text-ink">
          {saidYes && !r.savior_1_id && `${name} still needs a helper ${day}. `}
          {saidNo && `${name} said no thanks to your offer. They can still change their mind, or you can offer again. `}
          {partner && `${namesOf(snapshot, [partner])} ${saidYes ? 'is already helping' : 'has already offered'}. `}
          {short
            ? `${name} doesn't have the skips to rest today${info.isBoss ? ` (a Boss Day costs ${E.BOSS_SKIP_COST})` : ''}. Without a workout or your help it becomes a missed day at ${E.CUTOFF}.`
            : resting
              ? `${name} ${isLive(date) ? 'is resting' : 'has a rest day scheduled'} ${day}. With your help they keep ${info.skipCost === 1 ? 'that skip' : `those ${info.skipCost} skips`}.`
              : `With your help ${name}'s day counts as done, and they keep their skips.`}
        </p>
      </div>

      {helping && (
        <Notice tone="mint" title={isWaiting(r) ? `Waiting for ${name}'s answer` : "You're already helping"}>
          {open ? 'You can still switch how you do it:' : 'You both do your own workout and half of theirs.'}
        </Notice>
      )}
      {open && !partner && !(helping && r.mode === 'SOLO') && (
        <ModeButton tone="coral" title="🦸 Solo carry" onClick={() => offer('SOLO')}>
          Do your own {fmt(load)} + {name}&apos;s {fmt(load)} = <b>{fmt(load * 2)}</b> {day} ({E.missionEquivalents(mission, 2)[0]}).
          <br />
          Reward: strictly <b>{E.rescueRewardText(date)}</b> for you{info.isBoss && ', double for a Boss Day 🔒'}.
        </ModeButton>
      )}
      {open && !(helping && r.mode === 'COOP') && (
        <ModeButton tone="sky" title={partner ? '🤝 Join as the second helper' : '🤝 Co-op (2 helpers)'} onClick={() => offer('COOP')}>
          Each helper does their own {fmt(load)} and splits {name}&apos;s load: {fmt(share1)} + {fmt(share2)}.
          <br />
          Reward: strictly <b>{E.rescueRewardText(date)} total</b>{info.isBoss && ', double for a Boss Day 🔒'} — {name} picks who gets it.
        </ModeButton>
      )}
      {theirType !== mission.family && (
        <p className="text-sm font-bold text-ink">
          {name}&apos;s day is {E.targetText(theirType, mission.target)}. For you that is {E.targetText(mission.family, mission.target)}, in any mix.
        </p>
      )}
      <p className="text-xs font-semibold text-ink-soft">
        {!saidYes && <b className="text-ink">🔔 {name} gets a notification and has to accept first. </b>}
        Then log your load and tap FINISHED before that day closes at {E.CUTOFF} (Asia/Manila), and your help counts by itself. If it isn&apos;t all finished by then, it doesn&apos;t count. Until then you can both
        change your mind. They owe a public thank-you Story on both Facebook and Instagram. A helped day never earns the +3 Special Event bonus.
      </p>
    </>
  )
}

const Question = ({ children }: { children: ReactNode }) => <h4 className="mb-1.5 font-display text-base font-semibold">{children}</h4>

/** Help a friend: who, the day you pick, and solo or co-op. They have to accept it, unless they asked for help themselves. */
export function RescueSheet({ friend: preset, date: startDate, onClose }: { friend?: Profile; date: E.ISODate; onClose: () => void }) {
  const { snapshot, today, isLoaded, setPopupMonth } = useApp()
  const friends = friendsOf(snapshot).filter((p) => !E.isOut(p.status))
  const [friendId, setFriendId] = useState(preset?.id ?? (friends.length === 1 ? friends[0].id : null))
  const pickFrom = E.clampToChallenge(today)
  const [date, setDate] = useState(E.maxDate(startDate, pickFrom))
  const friend = snapshot.profiles.find((p) => p.id === friendId)
  const month = E.parseISODate(date).monthIndex
  useEffect(() => {
    setPopupMonth(month)
    return () => setPopupMonth(null)
  }, [month, setPopupMonth])
  return (
    <Sheet open onClose={onClose} title={`🤝 Help ${friend?.display_name ?? 'a friend'}`}>
      <div className="space-y-4">
        {!preset && friends.length > 1 && (
          <div role="group" aria-label="Who do you want to help?">
            <Question>Who?</Question>
            <div className="flex flex-wrap gap-2">
              {friends.map((p) => (
                <PersonPill key={p.id} person={p} active={p.id === friendId} onClick={() => setFriendId(p.id)} />
              ))}
            </div>
          </div>
        )}
        {friend && (
          <>
            <div role="group" aria-label="Which day do you want to help?">
              <Question>Which day?</Question>
              <DayBar date={date} person={friend} onChange={setDate} pickFrom={pickFrom}>
                {E.formatWeekdayDate(date)} ·
              </DayBar>
            </div>
            {isLoaded(date) ? <HelpOptions friend={friend} date={date} onClose={onClose} /> : <DayLoading />}
          </>
        )}
        <ChunkyButton tone="white" size="sm" onClick={onClose} className="w-full">
          Not now
        </ChunkyButton>
      </div>
    </Sheet>
  )
}

/** Help a friend, on Today and Friends. Starts on the day on screen, or today when that one is over. */
export function HelpFriendButton({ date }: { date: E.ISODate }) {
  const { snapshot, today, canPlan } = useApp()
  const [open, setOpen] = useState(false)
  if (!canPlan(E.maxDate(date, E.clampToChallenge(today))) || !friendsOf(snapshot).some((p) => !E.isOut(p.status))) return null
  return (
    <>
      <ChunkyButton tone="sky" className="w-full" onClick={() => setOpen(true)}>
        <HeartHandshake className="size-5" /> Help a friend
      </ChunkyButton>
      {open && <RescueSheet date={date} onClose={() => setOpen(false)} />}
    </>
  )
}
