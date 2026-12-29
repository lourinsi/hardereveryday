/** `npm run email:setup` — prints how to turn on email notifications, with your own project filled in. It changes nothing. */
import { existsSync } from 'node:fs'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const url = (process.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/$/, '') || 'https://YOUR-PROJECT-REF.supabase.co'

console.log(`
Do this once, after running supabase/schema.sql.

1. Pick the Gmail account that sends the emails. Everyone sees its address, so a new one just for the app is best. Turn on
   2-Step Verification for it, then make an app password: https://myaccount.google.com/apppasswords

2. Supabase → Edge Functions → Secrets → add these three. Keep the password to yourself.

   GMAIL_USER           the address of that account
   GMAIL_APP_PASSWORD   the 16 letters Google showed you
   APP_URL              where the app is, for example https://your-app.example

3. Build and deploy the function:

   npx supabase login
   npm run email:build
   npx supabase functions deploy send-email --use-api --remote=${new URL(url).hostname.split('.')[0]}

4. Supabase → SQL Editor → run this. It looks for something new every 5 minutes, and calls the function only if there can be:

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('send-email', '*/5 * * * *',
  $$ select net.http_post(url := '${url}/functions/v1/send-email', timeout_milliseconds := 60000) where public.he_emails_due() $$);
select net.http_post(url := '${url}/functions/v1/send-email', timeout_milliseconds := 60000); -- turns it on in the app

   That last line also sends the first emails, to everyone with something in their bell.
`)
