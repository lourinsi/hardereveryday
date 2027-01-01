import * as E from '../lib/harderEveryday'
import { badgeFor, findLogIn, firstDayOf, missionOfLog, nameOf, rescuesFor, valuesOfLog } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { dayMeta, dayWords } from './badgeMeta'
import { ExerciseEmoji } from './ExerciseEmoji'
import { SkipAmount } from './SkipBadges'
import { Hint } from './ui'

/**
 * What someone did on a day so far, or what became of it, next to the pill with their status. Nothing while there is nothing to add to that. In `words`, or as
 * on the calendar: an emoji and a number.
 */
export function DayResult({ person, date, words = false }: { person: Profile; date: E.ISODate; words?: boolean }) {
  const { snapshot, today } = useApp()
  const log = findLogIn(snapshot, person.id, date)
  const badge = badgeFor(snapshot, person, date, today)
  const help = rescuesFor(snapshot, person.id, date)
  // For me there can be another one in each group.
  const helper = (help.find((r) => r.group_ids.includes(snapshot.groupId)) ?? help[0])?.savior_1_id
  if (badge === 'BEFORE') return <>Starts {E.formatShortDate(firstDayOf(person))}</>
  if (badge === 'SAVED') return helper ? <>🤝 {nameOf(snapshot, helper)} did it</> : null
  if (log?.status === 'SKIPPED') {
    const used = log.expiring_skips_used + log.banked_skips_used
    // "Resting" says it already, unless it came about some other way.
    const how = (words || (log.resolved_via ?? 'skip') !== 'skip') && `${dayMeta(log)?.icon} ${dayWords(log)}`
    return (
      <>
        {how}
        {how && used > 0 && ' · '}
        {used > 0 && <SkipAmount expiring={log.expiring_skips_used} reserved={log.banked_skips_used} />}
      </>
    )
  }
  const values = valuesOfLog(log)
  const done = log && badge !== 'MISSED' && badge !== 'ELIMINATED' ? missionOfLog(log).exercises.filter((d) => values[d.key] > 0) : []
  if (done.length > 0) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {done.map((def) => (
          <Hint key={def.key} text={E.exerciseText(def, values[def.key])} className="inline-flex items-center gap-1 whitespace-nowrap">
            <ExerciseEmoji kind={def.key} />
            {words ? E.exerciseText(def, values[def.key]) : E.formatExerciseValue(def.key, values[def.key]) + (def.key === 'distanceTenths' ? ' km' : '')}
          </Hint>
        ))}
      </span>
    )
  }
  return badge === 'HELP' ? <>{helper ? `🤝 ${nameOf(snapshot, helper)} is on it` : '🙋 Needs a helper'}</> : null
}
