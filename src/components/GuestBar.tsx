import { useState } from 'react'
import { clearPendingInvite, formatInviteCode, pendingInvite, stripInviteFromUrl } from '../lib/invite'
import { useApp } from '../state/appContext'
import { Notice } from './ui'

/** Under the header for whoever isn't signed in, when there is something to say: a friend's invite, or a browser that can't save. */
export function GuestBar() {
  const { guest } = useApp()
  const [invite, setInvite] = useState(pendingInvite)
  if (!guest || !(guest.temporary || invite)) return null
  const dismiss = () => {
    clearPendingInvite()
    stripInviteFromUrl()
    setInvite(null)
  }
  return (
    <div className="mx-auto mb-5 max-w-2xl space-y-3 px-4">
      {guest.temporary && (
        <div role="status">
          <Notice tone="sos" icon={<span className="text-xl">⚠️</span>} title="This browser can’t save">
            New edits are gone when you reload. Sign in to keep them.
          </Notice>
        </div>
      )}
      {invite && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-violet-200 bg-violet-50 px-3 py-2 text-sm font-bold text-violet-900">
          <button type="button" aria-haspopup="dialog" onClick={() => guest.openAuth('signin')} className="min-w-0 text-left">
            💌 <span className="underline underline-offset-2">Sign in to join</span>{' '}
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
