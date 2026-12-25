/**
 * Invite codes and the /?join=CODE link. The code is stashed on this device the moment the link is
 * opened, because signing in (Google redirect, email confirmation) comes back without the ?join=.
 */
const PENDING_KEY = 'he.pendingInvite'

/** 32 characters that can't be mistaken for each other (no 0/O/1/I). Same set as he_new_invite_code. */
export const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const INVITE_LENGTH = 8

export function newInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(INVITE_LENGTH))
  return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('')
}

/** Forgives lowercase, spaces and hyphens, like join_group_by_code. */
export const normalizeInviteCode = (raw: string) => raw.replace(/[\s-]/g, '').toUpperCase()

/** What someone pastes: a bare code, or the whole invite link. */
export function parseInvite(raw: string): string {
  const fromLink = /[?&]join=([^&#\s]+)/i.exec(raw)?.[1]
  return normalizeInviteCode(fromLink ?? raw)
}

/** ABCD2345 → ABCD-2345, easier to read out loud. */
export const formatInviteCode = (code: string) => (code.length === INVITE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code)

export const inviteLink = (code: string) => `${window.location.origin}/?join=${code}`

/** Call once at startup, before anything can redirect. */
export function stashInviteFromUrl() {
  const code = normalizeInviteCode(new URLSearchParams(window.location.search).get('join') ?? '')
  if (!/^[A-Z0-9]{4,16}$/.test(code)) return
  try {
    localStorage.setItem(PENDING_KEY, code)
  } catch {
    /* storage unavailable: pendingInvite still reads the URL */
  }
}

export function pendingInvite(): string | null {
  try {
    const stored = localStorage.getItem(PENDING_KEY)
    if (stored) return stored
  } catch {
    /* fall through */
  }
  return normalizeInviteCode(new URLSearchParams(window.location.search).get('join') ?? '') || null
}

export function clearPendingInvite() {
  try {
    localStorage.removeItem(PENDING_KEY)
  } catch {
    /* ignore */
  }
}

/** Drop ?join= from the address bar, keeping everything else (other params, the #route, history state). */
export function stripInviteFromUrl() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('join')) return
  url.searchParams.delete('join')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}
