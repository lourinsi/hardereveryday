import { HardDrive, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { clearPendingInvite, formatInviteCode, pendingInvite, stripInviteFromUrl } from '../lib/invite'
import { isSupabaseConfigured } from '../lib/supabase'
import { useApp } from '../state/appContext'
import { ChunkyButton } from './ui'

/** Optional account access, in the space normally used by the group switcher. */
export function GuestBar() {
  const { guest } = useApp()
  const [invite, setInvite] = useState(pendingInvite)
  if (!guest) return null
  const dismiss = () => {
    clearPendingInvite()
    stripInviteFromUrl()
    setInvite(null)
  }
  return (
    <div className="mx-auto mb-5 max-w-2xl space-y-3 px-4">
      <div className="flex items-center justify-between gap-2">
        <div role="status" className="flex min-w-0 items-center gap-2">
          {guest.temporary ? (
            <TriangleAlert className="hidden size-5 text-sos-ink min-[360px]:block" />
          ) : (
            <HardDrive className="hidden size-5 text-sky-ink min-[360px]:block" />
          )}
          <div>
            <p className="font-display text-base leading-tight font-semibold">Guest</p>
            {guest.temporary ? (
              <p className="text-xs font-extrabold text-sos-ink">New edits won’t save</p>
            ) : (
              <p className="text-xs font-bold text-ink-soft">Saved in this browser</p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => guest.openAuth('signin')}
            className="min-h-10 px-1.5 font-display text-sm font-semibold text-sky-ink underline-offset-4 hover:underline sm:text-base"
          >
            Sign in
          </button>
          {isSupabaseConfigured && (
            <ChunkyButton size="sm" tone="white" aria-haspopup="dialog" onClick={() => guest.openAuth('signup')}>
              Sign up
            </ChunkyButton>
          )}
        </div>
      </div>
      {invite && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-violet-100 px-3 py-2 text-sm font-bold text-violet-900">
          <button type="button" aria-haspopup="dialog" onClick={() => guest.openAuth('signin')} className="min-w-0 text-left">
            💌 <span className="underline underline-offset-2">Sign in to join</span> with code{' '}
            <span className="inline-block w-max max-w-full wrap-anywhere">{formatInviteCode(invite)}</span>
          </button>
          <button type="button" onClick={dismiss} className="shrink-0 px-1 py-2 text-xs font-extrabold">
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
