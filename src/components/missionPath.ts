import * as E from '../lib/harderEveryday'

/** Which of the day's options the logger is on. SPECIAL_CARDIO only exists with SPECIAL_EVENT_ALLOW_CARDIO_ALT. */
export type MissionPath = 'REGULAR' | 'SPECIAL' | 'SPECIAL_CARDIO'

export const pathMode = (p: MissionPath): E.DayMode => (p === 'REGULAR' ? 'REGULAR' : 'SPECIAL_EVENT')

/** Family override for the mission (only the cardio alternative needs one). */
export const pathFamily = (p: MissionPath): E.DayType | undefined => (p === 'SPECIAL_CARDIO' ? 'CARDIO_CORE' : undefined)

export function pathOfLog(mode: E.DayMode | undefined, values: E.WorkoutValues): MissionPath {
  if (mode !== 'SPECIAL_EVENT') return 'REGULAR'
  return E.specialFamilyOf(values) === 'CARDIO_CORE' ? 'SPECIAL_CARDIO' : 'SPECIAL'
}

export const missionOfPath = (date: E.ISODate, p: MissionPath) => E.missionFor(date, pathMode(p), pathFamily(p))
