/**
 * Sends the phone notifications that are due: event days in the morning, and in the evening what isn't done yet. A cron job
 * calls it (npm run push:keys prints that and the key it needs). claim_pushes in supabase/schema.sql decides what is due
 * and hands out everything only once, so it does no harm when anybody else calls this: that's why it needs no sign-in.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'
import { ApplicationServer, exportApplicationServerKey, importVapidKeys, PushMessageError, Urgency } from 'jsr:@negrel/webpush@0.5.0'

/** One notification for one phone. */
interface Push {
  user_id: string
  key: string
  title: string
  body: string
  url: string
  tag: string
  endpoint: string
  p256dh: string
  auth: string
  ttl: number
}

const SEND_TIMEOUT_MS = 15_000

function env(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
// Projects without the new API keys only have the old one.
const db = createClient(env('SUPABASE_URL'), secretKeys.default ?? env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

const privateKey = JSON.parse(env('VAPID_PRIVATE_KEY')) as JsonWebKey
const { kty, crv, x, y } = privateKey
const vapidKeys = await importVapidKeys({ privateKey, publicKey: { kty, crv, x, y } })
// Push services want to know who is sending: the project's own address, not anybody's email.
const server = await ApplicationServer.new({ contactInformation: env('SUPABASE_URL'), vapidKeys })
const publicKey = await exportApplicationServerKey(vapidKeys)

type Result = 'SENT' | 'GONE' | 'FAILED'

async function attempt({ endpoint, p256dh, auth, ttl, title, body, url, tag }: Push): Promise<Result> {
  try {
    const phone = server.subscribe({ endpoint, keys: { p256dh, auth } })
    await phone.pushTextMessage(JSON.stringify({ title, body, url, tag }), { ttl, urgency: Urgency.High })
    return 'SENT'
  } catch (err) {
    if (!(err instanceof PushMessageError)) throw err
    const { response } = err
    // Notifications were turned off there, or the app was removed.
    if (response.status === 404 || response.status === 410) return 'GONE'
    throw new Error(`${response.status} ${await response.text()}`)
  }
}

/** One phone that can't be reached never holds up the others. */
async function send(push: Push): Promise<Result> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), SEND_TIMEOUT_MS)
  })
  try {
    return await Promise.race([attempt(push), timeout])
  } catch (err) {
    console.error(`${new URL(push.endpoint).host}: ${err}`)
    return 'FAILED'
  } finally {
    clearTimeout(timer)
  }
}

Deno.serve(async () => {
  const { data, error } = await db.rpc('claim_pushes', { p_public_key: publicKey })
  if (error) {
    console.error('claim_pushes:', error.message)
    return Response.json({ error: 'claim_pushes failed, see the logs' }, { status: 500 })
  }
  const pushes = data as Push[]
  const results = await Promise.all(pushes.map(async (push) => ({ push, result: await send(push) })))

  const gone = results.filter((r) => r.result === 'GONE').map((r) => r.push.endpoint)
  // Whoever got it on one phone doesn't need it again because another one failed.
  const idOf = (p: Push) => `${p.user_id} ${p.key}`
  const reached = new Set(results.filter((r) => r.result === 'SENT').map((r) => idOf(r.push)))
  const failed = results.filter((r) => r.result === 'FAILED')
  const retry = failed.filter((r) => !reached.has(idOf(r.push))).map(({ push: { user_id, key } }) => ({ user_id, key }))
  if (gone.length > 0 || retry.length > 0) {
    const settled = await db.rpc('settle_pushes', { p_gone: gone, p_retry: retry })
    if (settled.error) console.error('settle_pushes:', settled.error.message)
  }
  return Response.json({ sent: results.length - gone.length - failed.length, gone: gone.length, failed: failed.length })
})
