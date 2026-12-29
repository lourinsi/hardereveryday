/**
 * Sends everything new in people's bells to their email address, through a Gmail account. A cron job calls it when there can be
 * something new (npm run email:setup prints that and the secrets it needs). email_batch in supabase/schema.sql says so again
 * here, and claim_emails hands out everything only once, so it does no harm when anybody else calls this: that's why it needs
 * no sign-in.
 *
 * What the emails say comes from src/lib/emails.ts and the app's own bell. After changing any of that, or the rules it goes by,
 * run `npm run email:build` and deploy this again.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@11.4.1'
import { composeEmail, draftEmails, NOTIFICATIONS_HASH } from './bell.js'

const TIMEOUT_MS = 20_000

function env(name: string): string {
  const value = Deno.env.get(name)?.trim()
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
// Projects without the new API keys only have the old one.
const db = createClient(env('SUPABASE_URL'), secretKeys.default ?? env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

const from = env('GMAIL_USER')
// Google shows it in four groups of four.
const password = env('GMAIL_APP_PASSWORD').replace(/\s/g, '')
const appUrl = env('APP_URL').replace(/\/+$/, '')

/** What claim_emails and release_emails know an item by. */
interface Key {
  user_id: string
  key: string
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data as T
}

async function run() {
  const batch = await rpc<Parameters<typeof draftEmails>[0] | null>('email_batch')
  if (!batch) return { idle: true }
  const now = Date.now()
  const drafts = draftEmails(batch, now)

  // 465 is the one mail port that Edge Functions can use. A few at a time: Gmail refuses more connections than that.
  const gmail = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: from, pass: password },
    pool: true,
    maxConnections: 3,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  })
  try {
    // The first time, or with another account: only when it can sign in does the app offer emails.
    if (batch.email_from !== from) await gmail.verify()

    const keysOf = ({ userId, items }: (typeof drafts)[number]): Key[] => items.flatMap((x) => x.keys.map((key) => ({ user_id: userId, key })))
    const claimed = await rpc<Key[]>('claim_emails', { p_from: from, p_items: drafts.flatMap(keysOf) })
    const idOf = (k: Key) => `${k.user_id} ${k.key}`
    const isNew = new Set(claimed.map(idOf))

    const results = await Promise.all(
      drafts.map(async (draft) => {
        const { userId, to, sections } = draft
        const items = draft.items.filter((x) => sections.includes(x.section) && x.keys.some((key) => isNew.has(idOf({ user_id: userId, key }))))
        if (items.length === 0) return null
        try {
          await gmail.sendMail({
            from: { name: 'Harder Everyday', address: from },
            to,
            ...composeEmail(items, draft, appUrl, now),
            list: { unsubscribe: `${appUrl}/${NOTIFICATIONS_HASH}` },
          })
          return { failed: [] }
        } catch (err) {
          console.error(`${userId}: ${err}`)
          return { failed: keysOf(draft).filter((k) => isNew.has(idOf(k))) }
        }
      }),
    )
    const tried = results.filter((r) => r !== null)
    const failed = tried.filter((r) => r.failed.length > 0)
    // The next look, within the hour, tries them again.
    if (failed.length > 0) await rpc('release_emails', { p_items: failed.flatMap((r) => r.failed) })
    return { sent: tried.length - failed.length, failed: failed.length }
  } finally {
    gmail.close()
  }
}

Deno.serve(async () => {
  try {
    return Response.json(await run())
  } catch (err) {
    console.error(err)
    return Response.json({ error: 'It failed, see the logs' }, { status: 500 })
  }
})
