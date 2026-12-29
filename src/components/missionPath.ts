import * as E from '../lib/harderEveryday'

/**
 * Which of the day's options the logger is on: the Regular workout as strength or as cardio, or the Special Event.
 * SPECIAL_CARDIO only exists with SPECIAL_EVENT_ALLOW_CARDIO_ALT.
 */
export type MissionPath = E.DayType | 'SPECIAL' | 'SPECIAL_CARDIO'

export function pathOfMission({ mode, family }: E.Mission): MissionPath {
  if (mode === 'REGULAR') return family
  return family === 'CARDIO_CORE' ? 'SPECIAL_CARDIO' : 'SPECIAL'
}

export function missionOfPath(date: E.ISODate, p: MissionPath): E.Mission {
  if (p === 'STRENGTH' || p === 'CARDIO_CORE') return E.missionFor(date, p)
  return E.missionFor(date, p === 'SPECIAL_CARDIO' ? 'CARDIO_CORE' : 'STRENGTH', 'SPECIAL_EVENT')
}
