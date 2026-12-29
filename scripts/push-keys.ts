/** `npm run push:keys` — makes the key that signs phone notifications, and prints how to set them up. It saves nothing. */
import { existsSync } from 'node:fs'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const url = (process.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/$/, '') || 'https://YOUR-PROJECT-REF.supabase.co'
const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey)

console.log(`
Do this once, after running supabase/schema.sql. With a new key later on, phones sign up again by themselves the next
time the app is opened.

1. Supabase → Edge Functions → Secrets → add this one. Keep it to yourself.

   Name:   VAPID_PRIVATE_KEY
   Value:  ${JSON.stringify({ kty, crv, x, y, d })}

2. Deploy the function:

   npx supabase login
   npx supabase functions deploy send-push --use-api --remote=${new URL(url).hostname.split('.')[0]}

3. Supabase → SQL Editor → run this (8:00 AM, 9:00 PM and 11:00 PM in Manila, each with two more tries):

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('send-push', '0,10,20 0,13,15 * * *',
  $$ select net.http_post(url := '${url}/functions/v1/send-push', timeout_milliseconds := 60000) $$);
select net.http_post(url := '${url}/functions/v1/send-push', timeout_milliseconds := 60000); -- turns it on in the app
`)
