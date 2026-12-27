import { useEffect, useState } from 'react'
import { pushState, turnOffPush, turnOnPush, type PushState } from '../lib/push'
import { useApp } from '../state/appContext'
import { Toggle } from './ui'

const HELP: Record<PushState, string> = {
  ON: 'You get them from 9 PM if your day isn’t done, and for event days, even while the app is closed.',
  OFF: 'Get them from 9 PM if your day isn’t done, and for event days, even while the app is closed.',
  BLOCKED: 'They are blocked. Allow notifications for this app in your phone’s or browser’s settings, then come back here.',
  NEEDS_INSTALL: 'On an iPhone, open the app in Safari, tap Share, then Add to Home Screen. Open it from there and turn them on here.',
  UNAVAILABLE: 'This browser can’t show them. Open the app in Chrome or Safari instead.',
}

/** At the bottom of the bell: get the most important ones on this device too. */
export function PhoneNotifications({ publicKey }: { publicKey: string }) {
  const { backend, notify } = useApp()
  const [state, setState] = useState<PushState | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    void pushState().then(setState)
  }, [])
  if (!state) return null
  // Not through run(): that can wait for other saves first, and browsers only ask for permission right after a tap.
  const change = async (on: boolean) => {
    setSaving(true)
    try {
      setState(on ? await turnOnPush(backend, publicKey) : await turnOffPush(backend))
    } catch (err) {
      notify(`That didn't work: ${err instanceof Error ? err.message : String(err)}`, 'error')
    } finally {
      setSaving(false)
    }
  }
  return (
    <section aria-label="Phone notifications" className="mt-3 space-y-1.5 border-t-2 border-line px-2 pt-3 pb-1.5">
      {state === 'ON' || state === 'OFF' ? (
        <Toggle checked={state === 'ON'} disabled={saving} onChange={(on) => void change(on)} label="📱 Phone notifications" />
      ) : (
        <div className="font-display text-[15px] leading-tight font-semibold">📱 Phone notifications</div>
      )}
      <p className="text-xs font-bold text-ink-soft">{HELP[state]}</p>
    </section>
  )
}
