import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Supabase client. Reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from
 * .env.local; falls back to keys pasted in Settings (stored on this device).
 * When neither is configured `supabase` is null, and the sign-in screen only
 * takes the demo login (below), which runs fully offline on sample data.
 */

const LS_URL = 'he.supabase.url'
const LS_ANON_KEY = 'he.supabase.anonKey'
/** Kept per tab (sessionStorage), so the demo survives a refresh and ends when the tab closes. */
const SS_DEMO = 'he.demoSession'
/** What earlier versions saved on the device: the demo, which is memory-only now, and the Preview Date, which only the demo has. Dropped on load. */
const OLD_KEYS = [
  'he.forceDemo',
  'he.demoSession',
  'he.previewDate',
  'he.previewDate.demo',
  'he.activeGroup.demo',
  ...[1, 2, 3, 4, 5, 6].map((v) => `he.demo.v${v}`),
]
/** A request without an answer by then has failed: on a connection that dropped, some browsers wait for minutes. */
const TIMEOUT_MS = 30_000
/** A login that couldn't be renewed is left alone for this long. */
const RENEWAL_PAUSE_MS = 10_000

/** Not a secret: it only opens sample data that is never saved. */
const DEMO_USERNAME = 'demo'
const DEMO_PASSWORD = 'demopassword'

function readStored(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function writeStored(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage unavailable (private mode) — ignore */
  }
}

function readDemoSession(): boolean {
  try {
    return sessionStorage.getItem(SS_DEMO) === '1'
  } catch {
    return false
  }
}

function writeDemoSession(on: boolean) {
  try {
    if (on) sessionStorage.setItem(SS_DEMO, '1')
    else sessionStorage.removeItem(SS_DEMO)
  } catch {
    /* storage unavailable (private mode) — ignore */
  }
}

export function looksLikeSupabaseConfig(url: string, anonKey: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(url) && !/your-project|example/i.test(url) && anonKey.trim().length > 30
}

export type SupabaseConfigSource = 'env' | 'device' | 'none'

function resolveConfig(): { url: string; anonKey: string; source: SupabaseConfigSource } {
  const envUrl = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim()
  const envKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  if (looksLikeSupabaseConfig(envUrl, envKey)) return { url: envUrl, anonKey: envKey, source: 'env' }
  const url = readStored(LS_URL).trim()
  const anonKey = readStored(LS_ANON_KEY).trim()
  if (looksLikeSupabaseConfig(url, anonKey)) return { url, anonKey, source: 'device' }
  return { url: '', anonKey: '', source: 'none' }
}

export const supabaseConfig = resolveConfig()
export const isSupabaseConfigured = supabaseConfig.source !== 'none'
export const isDemoSignedIn = readDemoSession()
for (const key of OLD_KEYS) writeStored(key, null)

/**
 * A login has to be renewed every hour. When the network is too late for that, the library gives up for a whole minute and
 * sends everything without a login meanwhile. The database refuses that, even to someone who is back online by then. So
 * here such a request counts as not getting through, and the login gets its next try much sooner.
 */
function request(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const login = new Headers(init?.headers).get('Authorization')
  if (String(input).includes('/rest/v1/') && (!login || login === `Bearer ${supabaseConfig.anonKey}`)) {
    pause ??= setTimeout(renewLoginAgain, RENEWAL_PAUSE_MS)
    return Promise.reject(new TypeError('Failed to fetch'))
  }
  return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout?.(TIMEOUT_MS) })
}

let pause: ReturnType<typeof setTimeout> | undefined
/** Lets the login be renewed right away. The library offers no way to ask for that, so this clears its note of the failure. */
export function renewLoginAgain() {
  clearTimeout(pause)
  pause = undefined
  if (supabase) Reflect.set(supabase.auth, 'lastRefreshFailure', null)
}

export const supabase: SupabaseClient | null =
  isSupabaseConfigured && !isDemoSignedIn
    ? createClient(supabaseConfig.url, supabaseConfig.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        realtime: { params: { eventsPerSecond: 5 } },
        global: { fetch: request },
      })
    : null
// Before anything else hears that the network is back (App and AppProvider ask for what's new then).
if (supabase) window.addEventListener('online', renewLoginAgain)

/** Save keys pasted in Settings, then reload to connect. */
export function saveDeviceSupabaseConfig(url: string, anonKey: string) {
  writeStored(LS_URL, url.trim())
  writeStored(LS_ANON_KEY, anonKey.trim())
  writeDemoSession(false)
}

export function clearDeviceSupabaseConfig() {
  writeStored(LS_URL, null)
  writeStored(LS_ANON_KEY, null)
}

export function isDemoUsername(username: string): boolean {
  return username.trim().toLowerCase() === DEMO_USERNAME
}

/** Opens Demo Mode (after a reload) and returns true, or returns false when the password is wrong. */
export function signInDemo(username: string, password: string): boolean {
  if (!isDemoUsername(username) || password !== DEMO_PASSWORD) return false
  writeDemoSession(true)
  window.location.reload()
  return true
}

/** Back to the sign-in screen. Whatever was changed in the demo is gone. */
export function signOutDemo() {
  writeDemoSession(false)
  window.history.replaceState(null, '', window.location.pathname)
  window.location.reload()
}
