import * as E from '../lib/harderEveryday'
import { findLogIn, myOpenClaims, nameOf, reservedUnitsOf } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { MyDayBanner, SkipCard, VideoReasonCard } from './DayStatus'
import { WorkoutLogger } from './WorkoutLogger'

/**
 * Your own day as the Today tab shows it: status banner, the mission + exercise logger (plan
 * mode before the day, finishing on the day, read-only after) and the rest-day card. Shared by
 * the Today tab and the calendar's double-tap preview, so both always behave the same.
 */
export function DayPlanner({ date }: { date: E.ISODate }) {
  const { snapshot, me, today, canLog, canPlan } = useApp()
  const log = findLogIn(snapshot, me.id, date)
  const editable = canPlan(date)
  const canFinish = canLog(date)
  const showLogger = !log || log.status === 'PENDING' || E.isWorkoutDone(log.status)
  const pastNoVideo = !!log && date < today && E.isSettledStatus(log.status) && !log.video_posted

  return (
    <>
      <MyDayBanner date={date} log={log} />
      {pastNoVideo && log && <VideoReasonCard log={log} />}

      {showLogger && (
        <WorkoutLogger
          key={`${date}|${editable}|${canFinish}`}
          info={E.getDayInfo(date)}
          log={log}
          reservedUnits={reservedUnitsOf(snapshot, me.id, date)}
          carryNames={myOpenClaims(snapshot, me.id, date).map((r) => nameOf(snapshot, r.target_user_id))}
          editable={editable}
          canFinish={canFinish}
        />
      )}

      {editable && (!log || log.status === 'PENDING') && <SkipCard date={date} />}
    </>
  )
}
