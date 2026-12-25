import * as E from '../lib/harderEveryday'
import { findLogIn, rescueForTarget, walletOf } from '../lib/selectors'
import type { Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { ChunkyButton, Notice, Sheet } from './ui'

/** “SAVE <NAME>”: choose a Solo carry or a Co-op split, then claim the rescue. */
export function RescueSheet({ target, date, onClose }: { target: Profile | null; date: E.ISODate; onClose: () => void }) {
  const { snapshot, backend, run, me, setTab, setSelectedDate, activeGroup } = useApp()
  if (!target || !activeGroup) return null
  const info = E.getDayInfo(date)
  // Rescues always carry the day's Regular 1× (never the Special Event).
  const mission = E.missionFor(date)
  const req = mission.requiredUnits
  const [s1, s2] = E.coopShares(req)
  const existing = rescueForTarget(snapshot, target.id, date)
  const wallet = walletOf(snapshot, target.id, date)
  const myLog = findLogIn(snapshot, me.id, date)
  const fmt = (u: number) => E.formatUnits(mission.family, u)
  const iAmIn = existing && (existing.savior_1_id === me.id || existing.savior_2_id === me.id)
  const slotOpen = !existing || existing.status === 'OPEN'
  const canJoinCoop = existing?.status === 'OPEN' && !!existing.savior_1_id && !existing.savior_2_id && existing.savior_1_id !== me.id
  const solo = !existing?.savior_1_id || existing.savior_1_id === me.id

  const claim = (mode: E.RescueMode) =>
    run(async () => {
      const id = existing?.id ?? (await backend.requestRescue(target.id, date, activeGroup.id))
      await backend.claimRescue(id, mode)
      return true
    }, mode === 'SOLO' ? `You're carrying ${target.display_name}! Log your 2× load on Today 💪` : `Co-op claimed! Log your share for ${target.display_name} 🤝`).then((ok) => {
      if (!ok) return
      onClose()
      setSelectedDate(date)
      setTab('today')
    })

  return (
    <Sheet open onClose={onClose} title={<>🆘 Save {target.display_name}</>}>
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-2xl border-2 border-sos/40 bg-sos-wash/60 p-3">
          <Avatar profile={target} />
          <p className="text-sm font-bold text-ink">
            {target.display_name} has {wallet.expiringLeft} expiring + {wallet.banked} reserved skip{wallet.banked === 1 ? '' : 's'}
            {info.isBoss ? ` — a Month-End Boss Day costs ${E.BOSS_SKIP_COST}.` : ' — not enough to rest today.'} Without a rescue they&apos;re out (libre food 🍕).
          </p>
        </div>
        {myLog && (myLog.status === 'SKIPPED' || myLog.status === 'SAVED') && (
          <Notice tone="sos" title="You can't carry today">You need to do your own workout today to carry a friend.</Notice>
        )}
        {myLog?.mode === 'SPECIAL_EVENT' && (
          <Notice tone="violet" title="You're on the Special Event today">
            Rescues ride on the Regular workout ({E.targetText(mission.family, mission.target)}), so a Special Event log can&apos;t carry a
            friend. Switch back to Regular before you finish to help.
          </Notice>
        )}
        {iAmIn && <Notice tone="mint" title="You're already on this rescue">Head to Today to log your load, or switch modes below.</Notice>}

        {slotOpen && solo && (
          <button
            type="button"
            onClick={() => void claim('SOLO')}
            className="btn-press block w-full rounded-3xl border-[3px] border-white bg-gradient-to-b from-coral to-tangerine p-4 text-left text-white shadow-[0_5px_0_0_#e05a4a]"
          >
            <div className="font-display text-xl font-semibold">🦸 Solo carry</div>
            <div className="mt-1 text-sm font-bold text-white/95">
              Do your own {fmt(req)} + {target.display_name}&apos;s {fmt(req)} = <b>{fmt(req * 2)}</b> today ({E.missionEquivalents(mission, 2)[0]}).
              <br />
              Reward: strictly <b>+1 reserved skip</b> for you (even on a Boss Day).
            </div>
          </button>
        )}
        {slotOpen && (solo || canJoinCoop) && (
          <button
            type="button"
            onClick={() => void claim('COOP')}
            className="btn-press block w-full rounded-3xl border-[3px] border-white bg-gradient-to-b from-sky-pop to-blue-500 p-4 text-left text-white shadow-[0_5px_0_0_#1d4ed8]"
          >
            <div className="font-display text-xl font-semibold">🤝 {canJoinCoop ? 'Join the co-op' : 'Co-op rescue (2 saviors)'}</div>
            <div className="mt-1 text-sm font-bold text-white/95">
              Each savior does their own {fmt(req)} and splits {target.display_name}&apos;s load: {fmt(s1)} + {fmt(s2)}.
              <br />
              Reward: strictly <b>+1 reserved skip total</b> — {target.display_name} picks who gets it.
            </div>
          </button>
        )}
        {existing && !slotOpen && <Notice tone="slate" title="Rescue closed">This rescue is already {existing.status.toLowerCase()}.</Notice>}
        {existing?.status === 'OPEN' && existing.savior_1_id && existing.savior_2_id && !iAmIn && (
          <Notice tone="amber" title="Already two saviors">This rescue is fully claimed — cheer them on in the GC!</Notice>
        )}
        <p className="text-xs font-semibold text-ink-soft">
          Saved friends still owe their GC video, plus a public thank-you Story on both Facebook and Instagram. A saved day never earns the
          +3 Special Event bonus. Rescues must be completed before midnight (Asia/Manila).
        </p>
        <ChunkyButton tone="white" size="sm" onClick={onClose} className="w-full">
          Not now
        </ChunkyButton>
      </div>
    </Sheet>
  )
}
