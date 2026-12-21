import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Supabase client. Reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from
 * .env.local; falls back to keys pasted in Settings (stored on this device).
 * When neither is configured — or Demo Mode is forced — `supabase` is null and
 * the app runs fully offline in Local Demo Mode.
 */

const LS_URL = 'he.supabase.url'
const LS_ANON_KEY = 'he.supabase.anonKey'
const LS_FORCE_DEMO = 'he.forceDemo'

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
export const isDemoForced = readStored(LS_FORCE_DEMO) === '1'

export const supabase: SupabaseClient | null =
  isSupabaseConfigured && !isDemoForced
    ? createClient(supabaseConfig.url, supabaseConfig.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        realtime: { params: { eventsPerSecond: 5 } },
      })
    : null

/** Save keys pasted in Settings, then reload to connect. */
export function saveDeviceSupabaseConfig(url: string, anonKey: string) {
  writeStored(LS_URL, url.trim())
  writeStored(LS_ANON_KEY, anonKey.trim())
  writeStored(LS_FORCE_DEMO, null)
}

export function clearDeviceSupabaseConfig() {
  writeStored(LS_URL, null)
  writeStored(LS_ANON_KEY, null)
}

export function setForceDemo(on: boolean) {
  writeStored(LS_FORCE_DEMO, on ? '1' : null)
}
