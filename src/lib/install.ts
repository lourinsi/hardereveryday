/**
 * The app on a phone's Home Screen. There is no app store version: the site itself is what gets installed.
 */
import { inviteLink, pendingInvite } from './invite'

/** Chrome's own event, which TypeScript doesn't know. It can be used for one question only. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/**
 * INSTALLED: this is the installed app. ADDED: it was installed just now, from this page. IN_APP: a browser inside another app,
 * such as Messenger's, which can't install anything. PROMPT: the browser can ask by itself. IPHONE, ANDROID: by hand, from the
 * browser's menu. UNAVAILABLE: a computer whose browser doesn't offer it.
 */
export type InstallState = 'INSTALLED' | 'ADDED' | 'IN_APP' | 'PROMPT' | 'IPHONE' | 'ANDROID' | 'UNAVAILABLE'

// An iPad says it is a Mac.
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
export const isAndroid = () => /Android/.test(navigator.userAgent)
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches

/** Google also refuses to sign people in there. */
export function isInAppBrowser(): boolean {
  if (isInstalled()) return false
  const ua = navigator.userAgent
  if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|\bLine\/|Viber|Snapchat|TikTok|musical_ly|Bytedance/i.test(ua)) return true
  // Any other app: Android marks its web views, and on an iPhone only real browsers say Safari.
  return isAndroid() ? /; wv\)/.test(ua) : isIOS() && !/Safari\//.test(ua)
}

let promptEvent: InstallPromptEvent | null = null
let added = false
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

// Added when this file loads: the browser says it once, and possibly before anything is on screen.
window.addEventListener('beforeinstallprompt', (event) => {
  // The app has a button for it, so Chrome's own bar can stay away.
  event.preventDefault()
  promptEvent = event as InstallPromptEvent
  // Only comes while it isn't installed, so it has been removed again.
  added = false
  changed()
})
window.addEventListener('appinstalled', () => {
  promptEvent = null
  added = true
  changed()
})

export function onInstallChange(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function installState(): InstallState {
  if (isInstalled()) return 'INSTALLED'
  if (added) return 'ADDED'
  if (isInAppBrowser()) return 'IN_APP'
  if (promptEvent) return 'PROMPT'
  return isIOS() ? 'IPHONE' : isAndroid() ? 'ANDROID' : 'UNAVAILABLE'
}

/** Only works right after a tap. Turned down, the steps by hand are what is left. */
export async function askToInstall() {
  const event = promptEvent
  promptEvent = null
  try {
    await event?.prompt()
  } finally {
    changed()
  }
}

/** This page in Chrome, from a browser inside another Android app. An invite comes along: Chrome knows nothing of what was saved here. */
export function chromeLink(): string {
  const code = pendingInvite()
  const url = new URL(code ? inviteLink(code) : window.location.origin)
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;end`
}

const HIDDEN_KEY = 'he.installHidden'

/** The card on the Today tab was closed on this device. The settings keep the steps. */
export function readInstallHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) !== null
  } catch {
    // Without storage it would come back on every visit.
    return true
  }
}

export function storeInstallHidden() {
  try {
    localStorage.setItem(HIDDEN_KEY, '1')
  } catch {
    /* ignore */
  }
}
