import { useEffect, useState } from 'react'
import { PUSH_WHEN, pushState, turnOffPush, turnOnPush, type PushState } from '../lib/push'
import { useApp } from '../state/appContext'
import { Toggle } from './ui'

const HELP: Record<PushState, string> = {
  ON: `You get them ${PUSH_WHEN}, even while the app is closed.`,
  OFF: `Get them ${PUSH_WHEN}, even while the app is closed.`,
  BLOCKED: 'They are blocked. Allow notifications for this app in your phone’s or browser’s settings, then come back here.',
  NEEDS_INSTALL: 'On an iPhone, open the app in Safari, tap Share (behind ••• on newer ones), then Add to Home Screen. Open it from there and turn them on here.',
  UNAVAILABLE: 'This browser can’t show them. Open the app in Chrome or Safari instead.',
}

const CHANGED = 'he:push'

/** At the bottom of the bell and in the settings: get the most important ones on this device too. */
export function PhoneNotifications({ publicKey }: { publicKey: string }) {
  const { backend, notify } = useApp()
  const [state, setState] = useState<PushState | null>(null)
  const [saving, setSaving] = useState(false)
  // It is in the bell and in the settings, and both can be on screen.
  useEffect(() => {
    const read = () => void pushState().then(setState, () => setState('UNAVAILABLE'))
    read()
    window.addEventListener(CHANGED, read)
    return () => window.removeEventListener(CHANGED, read)
  }, [])
  if (!state) return null
  // Not through run(): that can wait for other saves first, and browsers only ask for permission right after a tap.
  const change = async (on: boolean) => {
    setSaving(true)
    try {
      setState(on ? await turnOnPush(backend, publicKey) : await turnOffPush(backend))
      window.dispatchEvent(new Event(CHANGED))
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
