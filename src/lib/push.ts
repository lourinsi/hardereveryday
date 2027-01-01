/**
 * Phone notifications on this device. The service worker (public/sw.js) shows them, and supabase/functions/send-push
 * sends them, also while the app is closed.
 */
import { isInstalled, isIOS } from './install'
import type { Backend } from './types'

/**
 * NEEDS_INSTALL: an iPhone only allows them once the app is on the Home Screen. BLOCKED: turned down before, and only the
 * browser's settings can undo that. UNAVAILABLE: this browser can't (or `npm run dev`, which has no service worker).
 */
export type PushState = 'UNAVAILABLE' | 'NEEDS_INSTALL' | 'BLOCKED' | 'OFF' | 'ON'

/** What they are for, after "you get them". Twin of the cron times and claim_pushes. */
export const PUSH_WHEN = 'from 9 PM if your day isn’t done, the next morning if you missed it, and for event days'

/** Turned on by me on this device, so it stays on when the browser drops the subscription. */
const WANTED_KEY = 'he.push'

/** Reads or changes that. Where the browser refuses storage it isn't remembered, and nothing else goes wrong. */
function wanted(to?: boolean): boolean {
  try {
    if (to) localStorage.setItem(WANTED_KEY, '1')
    else if (to === false) localStorage.removeItem(WANTED_KEY)
    return localStorage.getItem(WANTED_KEY) !== null
  } catch {
    return false
  }
}

const registration = async () => ('serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined)
const subscription = async () => (await registration())?.pushManager?.getSubscription() ?? null

export async function pushState(): Promise<PushState> {
  if (!('PushManager' in window) || !('Notification' in window)) return isIOS() && !isInstalled() ? 'NEEDS_INSTALL' : 'UNAVAILABLE'
  if (!(await registration())) return 'UNAVAILABLE'
  if (Notification.permission === 'denied') return 'BLOCKED'
  return Notification.permission === 'granted' && (await subscription()) ? 'ON' : 'OFF'
}

const toBase64Url = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function subscribe(backend: Backend, publicKey: string) {
  const { pushManager } = await navigator.serviceWorker.ready
  const old = await pushManager.getSubscription()
  const oldKey = old?.options.applicationServerKey
  // Signed up with a key that has been replaced since.
  const stale = old && (!oldKey || toBase64Url(oldKey) !== publicKey)
  if (stale) await old.unsubscribe()
  const current = old && !stale ? old : await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
  await backend.savePushSubscription(current.toJSON())
}

/** Ask for permission (only works right after a tap), sign this device up, and show a first one as proof. */
export async function turnOnPush(backend: Backend, publicKey: string): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState()
  try {
    await subscribe(backend, publicKey)
  } catch (err) {
    // Not saved on the server, so it isn't on.
    await (await subscription())?.unsubscribe()
    throw err
  }
  wanted(true)
  const worker = await navigator.serviceWorker.ready
  await worker.showNotification('Notifications are on 🔔', {
    body: `You get them ${PUSH_WHEN}.`,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: 'he',
  })
  return 'ON'
}

export async function turnOffPush(backend: Backend): Promise<PushState> {
  wanted(false)
  const current = await subscription()
  if (current) {
    // This alone already stops them. If the server can't be reached now, it finds out the next time it sends one.
    await current.unsubscribe()
    await backend.removePushSubscription(current.endpoint).catch((err: unknown) => console.warn('Removing this phone failed', err))
  }
  return pushState()
}

/** When the app opens: browsers sometimes drop or renew a subscription, and the server's key can change. */
export async function refreshPush(backend: Backend, publicKey: string) {
  if (!wanted() || !('Notification' in window) || Notification.permission !== 'granted') return
  await subscribe(backend, publicKey)
}
