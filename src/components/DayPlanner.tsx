import * as E from '../lib/harderEveryday'
import { findLogIn, firstDayOf, helpingOn, isBeforeStart, missionIn, myOpenClaims, nameOf, reservedLoadOf } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { DayBanner, PulledSkipNotice, SkipCard } from './DayStatus'
import { WorkoutLogger } from './WorkoutLogger'

/**
 * One person's day as the Today tab shows it: the mission + exercise logger (plan mode before the day, finishing on
 * the day, one card with Edit and Undo after) with the ways to rest under it, or the card of a rest day in their place. A friend's day
 * (`userId` not mine) renders the same cards strictly read-only, so their boxes can never be changed.
 * Whoever is out of the game can go on logging today's workout, for fun. Days from before I joined can be finished at any time.
 */
export function DayPlanner({ date, userId }: { date: E.ISODate; userId?: string }) {
  const { snapshot, me, today, isLive, canPlan, practice } = useApp()
  const person = userId === me.id ? me : (snapshot.profiles.find((p) => p.id === userId) ?? me)
  const isMe = person.id === me.id
  const log = findLogIn(snapshot, person.id, date)
  const early = isMe && E.canCatchUp(firstDayOf(me), date, today)
  // The tour lets them try it before Day 1 as well.
  const canFinish = isMe && (isLive(date) || early || (!!practice && canPlan(date) && date === E.clampToChallenge(today)))
  const pending = !log || log.status === 'PENDING'
  const finished = E.isWorkoutDone(log?.status)
  // A finished workout can be changed or undone on any day. One from a time outside my groups only counts here, so it stays as it is.
  const editable = finished ? isMe && log?.resolved_via !== 'elsewhere' : canFinish || (isMe && canPlan(date))
  /** Nothing to do on a day they rest, or to see on one from before a friend joined. */
  const resting = pending && !!log?.skip_planned && !E.isOut(person.status)
  const showLogger = finished || (pending && !resting && (early || !(isBeforeStart(person, date) && date < today)))

  const mission = missionIn(snapshot, person.id, date)

  return (
    <>
      <DayBanner date={date} log={log} person={person} />
      {log && pending && <PulledSkipNotice log={log} person={person} />}

      {showLogger && (
        <WorkoutLogger
          key={`${snapshot.groupId}|${person.id}|${date}|${editable}|${canFinish}`}
          info={E.getDayInfo(date)}
          log={log}
          // One they had begun as the Special Event while it was open: that is over.
          savedMission={early && !finished && mission.mode === 'SPECIAL_EVENT' ? E.missionFor(date, 'STRENGTH') : mission}
          reservedLoad={reservedLoadOf(snapshot, person.id, date)}
          carryNames={myOpenClaims(snapshot, person.id, date).map((r) => nameOf(snapshot, r.target_user_id))}
          helping={helpingOn(snapshot, person.id, date).length > 0}
          editable={editable}
          canFinish={canFinish}
          early={early}
          // PICTURE/VIDEO OFF: canPostVideo={canFinish || (isMe && date < today && E.isSettledStatus(log?.status))}
          forFun={isMe && E.isOut(person.status)}
          ownerName={isMe ? undefined : person.display_name}
        />
      )}

      {isMe && pending && canPlan(date) && !isBeforeStart(me, date) && <SkipCard date={date} />}
    </>
  )
}
