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
/** What the demo saved on the device before it became memory-only. Dropped on load. */
const OLD_DEMO_KEYS = ['he.demoSession', 'he.previewDate.demo', 'he.activeGroup.demo', ...[1, 2, 3, 4, 5, 6].map((v) => `he.demo.v${v}`)]
/** The demo switch of earlier versions. The app now opens live, so it is dropped on first load. */
const LS_OLD_DEMO = 'he.forceDemo'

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
for (const key of OLD_DEMO_KEYS) writeStored(key, null)
if (readStored(LS_OLD_DEMO)) {
  writeStored(LS_OLD_DEMO, null)
  writeStored('he.previewDate', null) // picked in the demo, not in the real account
}

export const supabase: SupabaseClient | null =
  isSupabaseConfigured && !isDemoSignedIn
    ? createClient(supabaseConfig.url, supabaseConfig.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        realtime: { params: { eventsPerSecond: 5 } },
      })
    : null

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
