import { Bot, Check, HeartHandshake, LogOut } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { findLogIn, isInvolved, nameOf, reservedUnitsOf, rescuesOn, unitsOfLog } from '../lib/selectors'
import type { Profile, RescueRequest } from '../lib/types'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { RescueSheet } from './RescueSheet'
import { Checkbox, ChunkyButton, Pill } from './ui'

/** Rescue loads always ride on the day's Regular mission (never the Special Event). */
function SaviorRow({ r, saviorId, share }: { r: RescueRequest; saviorId: string | null; share: number }) {
  const { allSnapshot: snapshot } = useApp()
  const mission = E.missionFor(r.request_date)
  const fmt = (u: number) => E.formatUnits(mission.family, u)
  if (!saviorId) {
    return (
      <li className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-line-strong px-3 py-2 text-sm font-bold text-ink-soft">
        <span className="grid size-9 place-items-center rounded-full bg-cream-deep">?</span>
        Open slot · {fmt(share)} to carry
      </li>
    )
  }
  const p = snapshot.profiles.find((x) => x.id === saviorId)
  const log = findLogIn(snapshot, saviorId, r.request_date)
  const onSpecial = log?.mode === 'SPECIAL_EVENT'
  const units = log && !onSpecial ? unitsOfLog(log) : 0
  const capacity =
    r.status === 'OPEN'
      ? E.carryCapacity({
          units,
          requiredUnits: mission.requiredUnits,
          carryUnits: log?.rescue_carry_units ?? 0,
          reservedUnits: reservedUnitsOf(snapshot, saviorId, r.request_date) - share,
        })
      : share
  const ready = capacity >= share
  return (
    <li className="flex items-center gap-2.5 rounded-2xl border-2 border-line bg-white px-3 py-2">
      {p && <Avatar profile={p} size="sm" />}
      <div className="min-w-0 flex-1">
        <div className="truncate font-display font-semibold">{nameOf(snapshot, saviorId)}</div>
        <div className="text-xs font-bold text-ink-soft">
          Own {fmt(mission.requiredUnits)} + carry {fmt(share)}
        </div>
      </div>
      {r.status === 'OPEN' && (
        <span className={cx('rounded-xl px-2 py-1 text-xs font-extrabold', ready ? 'bg-mint-wash text-mint-deep' : 'bg-amber-wash text-amber-ink')}>
          {onSpecial ? 'On the Special Event' : ready ? 'Load ready ✓' : `${fmt(share - capacity)} to go`}
        </span>
      )}
      {r.skip_recipient_id === saviorId && <Pill tone="amber">+1 skip</Pill>}
    </li>
  )
}

function RescueItem({ r, onJoin }: { r: RescueRequest; onJoin: (p: Profile) => void }) {
  // My own rescue may be in another group than the one on screen, so look its people up everywhere.
  const { allSnapshot: snapshot, me, groups, backend, demo, run, canLog, celebrate } = useApp()
  const group = groups.find((g) => g.id === r.group_id)
  const target = snapshot.profiles.find((p) => p.id === r.target_user_id)
  if (!target) return null
  const live = canLog(r.request_date)
  const isTarget = r.target_user_id === me.id
  const isSavior = r.savior_1_id === me.id || r.savior_2_id === me.id
  const simulatedTarget = !!demo && !isTarget
  const full = r.mode === 'SOLO' ? !!r.savior_1_id : !!r.savior_1_id && !!r.savior_2_id
  const tone = r.status === 'COMPLETED' ? 'mint' : r.status === 'OPEN' ? 'sos' : 'slate'

  const complete = () =>
    run(
      () => (r.mode === 'SOLO' ? backend.completeRescueSolo(r.id) : backend.completeRescueCoop(r.id)),
      (res) => {
        celebrate()
        return res.message
      },
    )

  return (
    <article className={cx('card space-y-3 p-4', r.status === 'OPEN' && 'border-sos/50')}>
      <header className="flex items-center gap-3">
        <Avatar profile={target} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-lg font-semibold">
            {isTarget ? 'Your rescue' : `Rescue for ${target.display_name}`} · {E.formatShortDate(r.request_date)}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <Pill tone={tone}>{r.status === 'OPEN' ? 'SOS open' : r.status.toLowerCase()}</Pill>
            <Pill tone="sky">{r.mode === 'SOLO' ? 'Solo carry' : 'Co-op'}</Pill>
            {group && groups.length > 1 && (
              <Pill tone="violet" className="max-w-40">
                <span className="truncate">
                  {group.emoji} {group.name}
                </span>
              </Pill>
            )}
          </div>
        </div>
      </header>

      <ul className="space-y-2">
        <SaviorRow r={r} saviorId={r.savior_1_id} share={r.savior_1_id ? r.savior_1_share_units : E.requiredUnitsFor(r.request_date)} />
        {r.mode === 'COOP' && <SaviorRow r={r} saviorId={r.savior_2_id} share={r.savior_2_share_units} />}
      </ul>

      {live && r.status === 'OPEN' && (
        <div className="flex flex-wrap gap-2">
          {(isSavior || isTarget) && full && (
            <ChunkyButton tone="mint" size="md" onClick={() => void complete()}>
              <Check className="size-5" /> Complete rescue
            </ChunkyButton>
          )}
          {!isTarget && !isSavior && !full && (
            <ChunkyButton tone="coral" size="md" onClick={() => onJoin(target)}>
              <HeartHandshake className="size-5" /> {r.savior_1_id ? 'Join co-op' : `Save ${target.display_name}`}
            </ChunkyButton>
          )}
          {demo && (isTarget || (isSavior && !full)) && (
            <>
              {!r.savior_1_id && (
                <ChunkyButton tone="white" size="sm" onClick={() => void run(() => demo.simulateSaviors(r.id, 'SOLO'), 'A friend claimed your rescue (demo)')}>
                  <Bot className="size-4" /> Ask a friend (solo)
                </ChunkyButton>
              )}
              {(!r.savior_1_id || (r.mode === 'COOP' && !r.savior_2_id)) && (
                <ChunkyButton tone="white" size="sm" onClick={() => void run(() => demo.simulateSaviors(r.id, 'COOP'), 'Co-op saviors are in (demo)')}>
                  <Bot className="size-4" /> {r.savior_1_id ? 'Ask a friend to join' : 'Ask 2 friends (co-op)'}
                </ChunkyButton>
              )}
            </>
          )}
          {(isSavior || isTarget) && (
            <ChunkyButton
              tone="white"
              size="sm"
              onClick={() => void run(() => backend.cancelRescue(r.id), isTarget ? 'SOS cancelled' : 'You left the rescue')}
            >
              <LogOut className="size-4" /> {isTarget ? 'Cancel SOS' : 'Leave'}
            </ChunkyButton>
          )}
        </div>
      )}

      {r.status === 'COMPLETED' && r.mode === 'COOP' && !r.skip_recipient_id && (isTarget || simulatedTarget) && (
        <div className="rounded-2xl border-2 border-amber-pop/60 bg-amber-wash p-3">
          <div className="mb-2 font-display font-semibold text-amber-ink">
            {isTarget ? 'Pick who gets the +1 reserved skip' : `Pick for ${target.display_name} (demo)`}
          </div>
          <div className="flex flex-wrap gap-2">
            {[r.savior_1_id, r.savior_2_id].map(
              (id) =>
                id && (
                  <ChunkyButton key={id} tone="amber" size="sm" onClick={() => void run(() => backend.awardCoopSkip(r.id, id), `+1 reserved skip → ${nameOf(snapshot, id)}`)}>
                    🪙 {nameOf(snapshot, id)}
                  </ChunkyButton>
                ),
            )}
          </div>
        </div>
      )}

      {r.status === 'COMPLETED' && (
        <div className="space-y-2 rounded-2xl border-2 border-violet-200 bg-violet-50 p-3">
          <div className="font-display font-semibold text-violet-800">
            Thank-you tax {isTarget ? '(required)' : `· ${target.display_name}`}
          </div>
          {(['fb', 'ig'] as const).map((k) => {
            const on = k === 'fb' ? r.fb_story_posted : r.ig_story_posted
            const label = k === 'fb' ? 'Posted a public thank-you Story on Facebook' : 'Posted a public thank-you Story on Instagram'
            return (
              <div key={k} className="flex items-center gap-2.5 text-sm font-bold">
                <Checkbox
                  checked={on}
                  label={label}
                  disabled={!isTarget}
                  onChange={(next) =>
                    void run(() =>
                      backend.confirmThankYou(r.id, k === 'fb' ? next : r.fb_story_posted, k === 'ig' ? next : r.ig_story_posted),
                    )
                  }
                />
                <span className={cx(!on && 'text-ink-soft')}>{label}</span>
              </div>
            )
          })}
        </div>
      )}
    </article>
  )
}

/**
 * The active group's rescues that day; with `involving`, only those where that person is the target or
 * a savior. Mine (`involving` me) show whatever their group is: they're part of my day either way.
 */
export function RescueBoard({ date, involving, emptyText }: { date: E.ISODate; involving?: string; emptyText?: string }) {
  const { snapshot, me, activeGroup } = useApp()
  const [joining, setJoining] = useState<Profile | null>(null)
  const items = rescuesOn(snapshot, date).filter((r) =>
    involving === me.id ? isInvolved(r, me.id) : !!activeGroup && r.group_id === activeGroup.id && (!involving || isInvolved(r, involving)),
  )
  if (items.length === 0) {
    return emptyText ? <p className="rounded-2xl border-2 border-dashed border-line-strong p-4 text-center text-sm font-bold text-ink-soft">{emptyText}</p> : null
  }
  return (
    <div className="space-y-3">
      {items.map((r) => (
        <RescueItem key={r.id} r={r} onJoin={setJoining} />
      ))}
      {joining && <RescueSheet target={joining} date={date} onClose={() => setJoining(null)} />}
    </div>
  )
}
