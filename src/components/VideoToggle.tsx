// PICTURE/VIDEO OFF: the switch in the workout. Nothing uses this file while it is off.
//
// import * as E from '../lib/harderEveryday'
// import { firstDayOf } from '../lib/selectors'
// import type { DailyLog } from '../lib/types'
// import { useApp } from '../state/appContext'
// import { Toggle } from './ui'
//
// /** "Sent picture/video to Group Chat!" for a day. It's optional, and says so, with what a whole month of them earns. */
// export function VideoToggle({ date, log, disabled }: { date: E.ISODate; log: DailyLog | undefined; disabled: boolean }) {
//   const { snapshot, me, backend, run } = useApp()
//   const person = snapshot.profiles.find((p) => p.id === log?.user_id) ?? me
//   const month = E.MONTH_NAMES[E.parseISODate(date).monthIndex]
//   return (
//     <Toggle
//       checked={!!log?.video_posted}
//       disabled={disabled}
//       onChange={(next) => void run(() => backend.setVideoPosted(snapshot.groupId, date, next), next ? 'Picture/video check-in ✓' : undefined)}
//       label={
//         <>
//           Sent picture/video to Group&nbsp;Chat!
//           <span className="block font-sans text-xs font-bold text-ink-soft">
//             Optional{E.isFullMonth(firstDayOf(person), date) && ` · every day of ${month} = +${E.VIDEO_MONTH_BONUS} reserved skip`}
//           </span>
//         </>
//       }
//     />
//   )
// }

export {}
