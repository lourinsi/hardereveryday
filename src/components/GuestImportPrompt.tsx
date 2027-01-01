import { useMemo, useState } from 'react'
import { cx } from '../lib/cx'
import { guestBackend } from '../lib/guestBackend'
import { executeGuestImport, guestFingerprint, hasGuestProgress, planGuestImport } from '../lib/guestImport'
import { personalSpace } from '../lib/selectors'
import {
  clearGuestImportDismissed,
  readGuestImportDismissed,
  storeGuestImportDismissed,
  useApp,
} from '../state/appContext'
import { InvitePrompt } from './GroupSheet'
import { Mascot } from './Mascot'
import { ChunkyButton, Notice, Sheet } from './ui'

const MAX_PREVIEW = 5

/** Reusable dialog to save local guest progress into the signed-in account. */
export function GuestImportSheet({
  open,
  onClose,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  onSaved?: () => void
}) {
  const { world, me, groups, activeGroup, backend, run, busy, celebrate } = useApp()
  const [guestDb] = useState(() => guestBackend.peek())
  const personal = personalSpace(world)
  const defaultTarget = useMemo(() => {
    const candidates =
      groups.length > 0
        ? [...new Set([activeGroup?.id, ...groups.map((g) => g.id)].filter((id): id is string => !!id))]
        : [personal?.id].filter((id): id is string => !!id)
    if (!guestDb) return candidates[0] ?? ''
    return candidates.find((id) => planGuestImport(guestDb, world, id).transferableCount > 0) ?? candidates[0] ?? ''
  }, [guestDb, activeGroup, groups, personal, world])
  const [targetGroupId, setTargetGroupId] = useState(defaultTarget)
  const effectiveGroupId = groups.some((g) => g.id === targetGroupId) || targetGroupId === personal?.id ? targetGroupId : defaultTarget
  const targetGroup = groups.find((g) => g.id === effectiveGroupId) ?? null

  const plan = useMemo(
    () => (guestDb && effectiveGroupId ? planGuestImport(guestDb, world, effectiveGroupId) : null),
    [guestDb, world, effectiveGroupId],
  )

  if (!open || !guestDb || !plan) return null

  const shown = plan.preview.slice(0, MAX_PREVIEW)
  const extra = plan.preview.length - shown.length

  const save = async () => {
    const res = await run(
      () => executeGuestImport(backend, plan),
      (out) => {
        if (out.pastNeedsSchemaUpdate) {
          return out.saved > 0
            ? 'Today’s progress saved ✨ Re-run supabase/schema.sql to also import earlier guest days.'
            : 'Re-run supabase/schema.sql to import earlier guest days.'
        }
        if (out.saved === 0) return 'This account already had those days.'
        return plan.unimportablePastCount > 0
          ? 'Saved to this account ✨ Earlier guest days stayed in guest mode.'
          : 'Progress saved to this account ✨'
      },
    )
    if (!res) return
    if (plan.canClearGuestAfter && !res.pastNeedsSchemaUpdate) {
      guestBackend.clear()
      clearGuestImportDismissed(me.id)
    } else {
      storeGuestImportDismissed(me.id, guestFingerprint(guestDb))
    }
    if (plan.hasFinishedWorkout && res.saved > 0) celebrate()
    if (onSaved) onSaved()
    else onClose()
  }

  return (
    <Sheet open onClose={onClose} title="💾 Save your progress?">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Mascot mood="happy" className="size-16 shrink-0" />
          <p className="text-sm font-semibold text-ink-soft">
            You logged workouts as a guest in this browser. Want to save your progress to{' '}
            {targetGroup ? (
              <b className="text-ink">
                {targetGroup.emoji} {targetGroup.name}
              </b>
            ) : (
              <b className="text-ink">this account</b>
            )}
            ?
          </p>
        </div>

        {groups.length > 1 && (
          <div className="space-y-1.5">
            <div className="text-xs font-extrabold text-ink-soft">Save into group</div>
            <div className="grid grid-cols-2 gap-1.5">
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={effectiveGroupId === g.id}
                  onClick={() => setTargetGroupId(g.id)}
                  className={cx(
                    'truncate rounded-2xl border-2 px-3 py-2 font-display text-sm font-semibold',
                    effectiveGroupId === g.id ? 'border-sky-pop bg-sky-wash text-ink' : 'border-line bg-white text-ink-soft',
                  )}
                >
                  {g.emoji} {g.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {plan.transferableCount === 0 ? (
          <Notice tone="sky">Nothing new to save in {targetGroup ? `${targetGroup.emoji} ${targetGroup.name}` : 'this account'} — those days are already logged.</Notice>
        ) : (
          <ul className="space-y-1.5">
            {shown.map((item) => (
              <li key={item.key} className="flex items-center gap-2.5 rounded-2xl bg-cream px-3 py-2 text-sm">
                <span className="text-lg leading-none" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="font-display font-semibold">{item.label}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs font-bold text-ink-soft">{item.detail}</span>
              </li>
            ))}
            {extra > 0 && (
              <li className="text-center text-xs font-extrabold text-ink-soft">
                +{extra} more {extra === 1 ? 'item' : 'items'}
              </li>
            )}
          </ul>
        )}

        {plan.conflicts > 0 && (
          <p className="text-xs font-bold text-ink-soft">
            Days already logged on this account won’t be overwritten.
          </p>
        )}

        {plan.unimportablePastCount > 0 && (
          <Notice tone="amber">
            {plan.unimportablePastCount} earlier guest {plan.unimportablePastCount === 1 ? 'day stays' : 'days stay'} in guest mode — only today, future plans and notes can be copied into a friend group.
          </Notice>
        )}

        <div className="flex gap-2">
          <ChunkyButton tone="white" className="flex-1" disabled={busy} onClick={onClose}>
            Keep separate
          </ChunkyButton>
          <ChunkyButton tone="coral" className="flex-1" disabled={busy || plan.transferableCount === 0} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save to this account'}
          </ChunkyButton>
        </div>
      </div>
    </Sheet>
  )
}

/**
 * Prompts once after sign-in or sign-up when this browser has guest logs that can be saved to the account.
 * Sits ahead of InvitePrompt so a saved workout comes along if the user then joins a group from an invite link.
 */
export function GuestImportPrompt() {
  const { backend, world, me, groups, activeGroup } = useApp()
  const [done, setDone] = useState(false)
  const guestDb = useMemo(() => (backend.mode === 'supabase' && !done ? guestBackend.peek() : null), [backend.mode, done])
  const fingerprint = useMemo(() => (guestDb && hasGuestProgress(guestDb) ? guestFingerprint(guestDb) : null), [guestDb])

  const shouldPrompt = useMemo(() => {
    if (!guestDb || !fingerprint) return false
    if (readGuestImportDismissed(me.id) === fingerprint) return false
    const targets = groups.length > 0 ? groups.map((g) => g.id) : [activeGroup?.id ?? personalSpace(world)?.id ?? ''].filter(Boolean)
    return targets.some((id) => planGuestImport(guestDb, world, id).transferableCount > 0)
  }, [guestDb, fingerprint, me.id, groups, activeGroup, world])

  if (!shouldPrompt || !fingerprint) return <InvitePrompt />

  const dismiss = () => {
    storeGuestImportDismissed(me.id, fingerprint)
    setDone(true)
  }

  return <GuestImportSheet open onClose={dismiss} onSaved={() => setDone(true)} />
}
