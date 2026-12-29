/**
 * Email notifications: what is new in someone's bell, as an email. This runs in the send-email Edge Function, which gets it
 * bundled (`npm run email:build`), so an email says exactly what the bell says.
 */
import * as E from './harderEveryday'
import { bellItems, type BellItem } from './notifications'
import { myGroups, myPlayerIn, personalSpace } from './selectors'
import type { BellSection, World } from './types'

/** Opens the app on its notification settings. */
export const NOTIFICATIONS_HASH = '#rules?notifications'

/** What email_batch in supabase/schema.sql hands out: the data of all players, and where to reach them. */
export type EmailBatch = Omit<World, 'meId' | 'transactions' | 'pushKey' | 'emails' | 'months'> & {
  months: string[]
  people: { id: string; email: string }[]
  /** The address the app says emails come from; null until the first time it works. */
  email_from: string | null
}

export interface EmailItem extends BellItem {
  /** What the server remembers it by. It is news as soon as one of them is new. */
  keys: string[]
}

/** Everything in one person's bell that can go into an email. */
export interface Draft {
  userId: string
  to: string
  /** What they want by email. The rest counts as sent all the same: turning it on later doesn't bring back old news. */
  sections: readonly BellSection[]
  items: EmailItem[]
  groups: World['groups']
}

/** News older than this stays in the bell, in case nothing could be sent for a while. */
const NEWS_MS = 24 * 3_600_000

/** The rows someone can see in the app: their groups, who is in them and what happened there. */
function worldOf(batch: EmailBatch, meId: string): World {
  const mine = new Set(batch.groupMembers.filter((m) => m.user_id === meId).map((m) => m.group_id))
  const here = <T extends { group_id: string }>(rows: T[]) => rows.filter((x) => mine.has(x.group_id))
  const groupMembers = here(batch.groupMembers)
  const mates = new Set([meId, ...groupMembers.map((m) => m.user_id)])
  return {
    meId,
    groups: batch.groups.filter((g) => mine.has(g.id)),
    groupMembers,
    players: here(batch.players),
    accounts: batch.accounts.filter((a) => mates.has(a.id)),
    wallets: here(batch.wallets),
    logs: here(batch.logs),
    rescues: here(batch.rescues),
    transactions: [],
    // Whether they have seen it in the app already makes no difference.
    notifications: here(batch.notifications)
      .filter((n) => n.user_id === meId)
      .map((n) => ({ ...n, read_at: null })),
    videos: here(batch.videos),
    pushKey: null,
    emails: null,
    months: batch.months,
  }
}

/**
 * "…:late:2027-02-08,2027-02-09" is about two days, and about one once the other is sorted out. That isn't news, so each day
 * (or person) in such a list has a key of its own.
 */
export function emailKeys(key: string): string[] {
  const at = key.lastIndexOf(':') + 1
  return key
    .slice(at)
    .split(',')
    .map((part) => key.slice(0, at) + part)
}

/** Everyone's bell right now. claim_emails then says what of it hasn't been sent yet. */
export function draftEmails(batch: EmailBatch, nowMs: number): Draft[] {
  const today = E.getEffectiveToday(nowMs)
  return batch.people.flatMap(({ id, email }) => {
    const world = worldOf(batch, id)
    const account = world.accounts.find((a) => a.id === id)
    if (!account) return []
    const groups = myGroups(world)
    // Big days are the same in every group, but what they come to depends on how that day is planned there.
    const game = groups.find((g) => myPlayerIn(world, g.id)?.status !== 'ELIMINATED') ?? groups[0] ?? personalSpace(world)
    const items = bellItems(world, today, game?.id ?? '', new Set(), E.isEvening(nowMs))
      .filter((x) => x.unread && (x.section !== 'NEWS' || (!!x.at && nowMs - Date.parse(x.at) < NEWS_MS)))
      .map((x) => ({ ...x, keys: emailKeys(x.key) }))
    return [{ userId: id, to: email, sections: account.email_sections, items, groups }]
  })
}

const HEADINGS: Record<BellSection, string> = { TODO: 'Needs you', SOON: 'Coming up', NEWS: 'Latest' }
const SUBJECT_MAX = 120

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Whole characters only: an emoji cut in half is garbage. */
const shorten = (text: string, max: number) => ([...text].length > max ? `${[...text].slice(0, max - 1).join('')}…` : text)

/** Where tapping it goes, like in the bell. */
function linkOf(x: BellItem, today: E.ISODate): string {
  if (x.tab === 'friends') return '#friends'
  if (!x.date || x.date === today || !E.isInChallenge(x.date)) return '#today'
  return `#calendar?${new URLSearchParams({ date: x.date, friend: 'you', ...(x.groupId && { group: x.groupId }) })}`
}

/** One email with everything that is new, the most urgent first. `appUrl` has no slash at the end. */
export function composeEmail(
  items: readonly BellItem[],
  { userId, groups }: Pick<Draft, 'userId' | 'groups'>,
  appUrl: string,
  nowMs: number,
): { subject: string; text: string; html: string } {
  const today = E.getEffectiveToday(nowMs)
  const settings = `${appUrl}/${NOTIFICATIONS_HASH}`
  // That I am out comes before a friend who is.
  const first = items.find((x) => x.section === items[0].section && x.actorId === userId) ?? items[0]
  const more = items.length > 1 ? ` (+${items.length - 1} more)` : ''
  const groupOf = (x: BellItem) => {
    const g = groups.length > 1 && groups.find((g) => g.id === x.groupId)
    return g ? `${g.emoji} ${g.name}` : ''
  }
  const sections = (Object.keys(HEADINGS) as BellSection[])
    .map((id) => ({ title: HEADINGS[id], rows: items.filter((x) => x.section === id) }))
    .filter((s) => s.rows.length > 0)

  const text = [
    ...sections.map(({ title, rows }) => [title.toUpperCase(), ...rows.map((x) => `${x.icon} ${x.text}${groupOf(x) && ` [${groupOf(x)}]`}`)].join('\n')),
    `Open the app: ${appUrl}/`,
    `Choose which emails you get, or turn them off: ${settings}`,
  ].join('\n\n')

  const row = (x: BellItem) => `
<tr><td style="padding:0 0 8px">
<a href="${escapeHtml(`${appUrl}/${linkOf(x, today)}`)}" style="display:block;padding:12px 14px;background:#fff9eb;border-radius:16px;color:#4a3b22;text-decoration:none;font-size:15px;line-height:1.4;font-weight:bold">
${x.icon}&nbsp; ${escapeHtml(x.text)}${groupOf(x) && `<br><span style="font-size:12px;color:#7a6a4d">${escapeHtml(groupOf(x))}</span>`}
</a></td></tr>`
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#ffd44d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffd44d;font-family:Nunito,'Trebuchet MS',Arial,sans-serif"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td align="center" style="padding:0 0 16px;font-size:26px;font-weight:bold;letter-spacing:1px;color:#4a3b22">HARDER EVERYDAY! ⭐</td></tr>
<tr><td style="background:#ffffff;border-radius:24px;padding:18px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${sections
    .map(({ title, rows }) => `
<tr><td style="padding:4px 4px 8px;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#7a6a4d">${title}</td></tr>${rows.map(row).join('')}`)
    .join('')}
<tr><td align="center" style="padding:10px 0 4px"><a href="${escapeHtml(appUrl)}/" style="display:inline-block;padding:12px 28px;background:#2563eb;border-radius:16px;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold">Open the app</a></td></tr>
</table></td></tr>
<tr><td align="center" style="padding:16px 12px 0;font-size:12px;line-height:1.5;color:#5c4a28">These are your new notifications.<br><a href="${escapeHtml(settings)}" style="color:#5c4a28">Choose which emails you get, or turn them off</a></td></tr>
</table></td></tr></table></body></html>`
  return { subject: `${shorten(`${first.icon} ${first.text}`, SUBJECT_MAX)}${more}`, text, html }
}
