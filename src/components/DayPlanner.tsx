import * as E from '../lib/harderEveryday'
import { findLogIn, myOpenClaims, nameOf, reservedUnitsOf } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { DayBanner, SkipCard, VideoReasonCard } from './DayStatus'
import { WorkoutLogger } from './WorkoutLogger'

/**
 * One person's day as the Today tab shows it: status banner, the mission + exercise logger (plan
 * mode before the day, finishing on the day, read-only after) and the rest-day card. A friend's day
 * (`userId` not mine) renders the same cards strictly read-only, so their boxes can never be changed.
 */
export function DayPlanner({ date, userId }: { date: E.ISODate; userId?: string }) {
  const { snapshot, me, today, canLog, canPlan, activeGroup } = useApp()
  const person = snapshot.profiles.find((p) => p.id === userId) ?? me
  const isMe = person.id === me.id
  const log = findLogIn(snapshot, person.id, date)
  const editable = isMe && canPlan(date)
  const canFinish = isMe && canLog(date)
  const showLogger = !log || log.status === 'PENDING' || E.isWorkoutDone(log.status)
  const pastNoVideo = !!activeGroup && isMe && !!log && date < today && E.isSettledStatus(log.status) && !log.video_posted

  return (
    <>
      <DayBanner date={date} log={log} person={person} />
      {pastNoVideo && log && <VideoReasonCard log={log} />}

      {showLogger && (
        <WorkoutLogger
          key={`${snapshot.groupId}|${person.id}|${date}|${editable}|${canFinish}`}
          info={E.getDayInfo(date)}
          log={log}
          reservedUnits={reservedUnitsOf(snapshot, person.id, date)}
          carryNames={myOpenClaims(snapshot, person.id, date).map((r) => nameOf(snapshot, r.target_user_id))}
          editable={editable}
          canFinish={canFinish}
          ownerName={isMe ? undefined : person.display_name}
        />
      )}

      {editable && (!log || log.status === 'PENDING') && <SkipCard date={date} />}
    </>
  )
}
