import * as E from '../lib/harderEveryday'
import { findLogIn, helpingOn, isBeforeStart, missionIn, myOpenClaims, nameOf, reservedLoadOf } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { DayBanner, PulledSkipNotice, SkipCard } from './DayStatus'
import { WorkoutLogger } from './WorkoutLogger'

/**
 * One person's day as the Today tab shows it: status banner, the mission + exercise logger (plan
 * mode before the day, finishing on the day, Edit and Undo after) and the rest-day card. A friend's day
 * (`userId` not mine) renders the same cards strictly read-only, so their boxes can never be changed.
 * Whoever is out of the game can go on logging today's workout, for fun.
 */
export function DayPlanner({ date, userId }: { date: E.ISODate; userId?: string }) {
  const { snapshot, me, today, isLive, canPlan, practice } = useApp()
  const person = snapshot.profiles.find((p) => p.id === userId) ?? me
  const isMe = person.id === me.id
  const log = findLogIn(snapshot, person.id, date)
  // The tour lets them try it before Day 1 as well.
  const canFinish = isMe && (isLive(date) || (!!practice && canPlan(date) && date === E.clampToChallenge(today)))
  const pending = !log || log.status === 'PENDING'
  const finished = E.isWorkoutDone(log?.status)
  // A finished workout can be changed or undone on any day. One from a time outside my groups only counts here, so it stays as it is.
  const editable = finished ? isMe && log?.resolved_via !== 'elsewhere' : canFinish || (isMe && canPlan(date))
  const showLogger = pending || finished

  return (
    <>
      <DayBanner date={date} log={log} person={person} />
      {log && pending && <PulledSkipNotice log={log} person={person} />}

      {showLogger && (
        <WorkoutLogger
          key={`${snapshot.groupId}|${person.id}|${date}|${editable}|${canFinish}`}
          info={E.getDayInfo(date)}
          log={log}
          savedMission={missionIn(snapshot, person.id, date)}
          reservedLoad={reservedLoadOf(snapshot, person.id, date)}
          carryNames={myOpenClaims(snapshot, person.id, date).map((r) => nameOf(snapshot, r.target_user_id))}
          helping={helpingOn(snapshot, person.id, date).length > 0}
          editable={editable}
          canFinish={canFinish}
          // PICTURE/VIDEO OFF: canPostVideo={canFinish || (isMe && date < today && E.isSettledStatus(log?.status))}
          forFun={isMe && E.isOut(person.status)}
          ownerName={isMe ? undefined : person.display_name}
        />
      )}

      {isMe && pending && canPlan(date) && !isBeforeStart(me, date) && <SkipCard date={date} />}
    </>
  )
}
