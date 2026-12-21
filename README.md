# Harder Everyday 🐶

A mobile-first PWA checklist for a small friend group (3–5 people) doing a 365-day workout challenge in 2027, where every day is a little harder than the last. Log your sets, see who's done, spend skips, and save a friend who has run out. Proof videos stay in your group chat: the app stores no media.

## Quick start (Local Demo Mode)

```bash
npm install
npm run dev
```

With an empty `.env.local` the app runs in **Local Demo Mode**. Everything is saved in this browser (localStorage), with four sample friends: Leo, Mark, Dave and Sam.

### Testing the rules in Demo Mode

Tap **Preview date** (top right) to make the app act as any 2027 date:

| Preset | What to check |
|---|---|
| Jan 1 · Day 1 | 15 points. Tick Push-ups + Pull-ups: auto-split gives 11 push-ups + 1 pull-up |
| Jan 2 · 1.5 km | First cardio/core day: run/walk km + plank (6 s = 0.1 km) |
| Jan 30 · Locked | Month-end lock: a rest day costs 2 skips |
| May 1 · Unlocks | Double Load (2× farms +1 banked skip) and Save a Friend |
| Sep 1 · +3 Gift | One-time +3 banked skips |
| Dec 30 / Dec 31 | 10 km finale and 100 push-ups |

- Days you jump over are filled in for you. A day you leave PENDING closes at "midnight" when you jump past it: auto-skip if you can afford it, otherwise eliminated.
- In Calendar, plan future workouts by checking exercises and saving progress, or schedule a skip for an upcoming day. A scheduled skip is charged when the day closes unless you untick it first. Planned workouts cannot be finished and video check-ins cannot be marked until the day itself.
- The same sheet has **Demo test controls**: *Drain Dave's skips* (from May 1 he posts an SOS you can answer on the Friends tab), *Drain my skips* and *Reset demo*.
- The **Rules** tab holds the cheat sheet, your skip ledger, your profile, admin tools and *Export JSON backup*.

## Go live with Supabase

1. Create a Supabase project (the free tier is plenty).
2. **Authentication → Sign In / Providers**: enable Email (with password). For a private group you can turn off "Confirm email". Google sign-in is optional; the steps are in the header of `supabase/schema.sql`.
3. **Authentication → URL Configuration**: set Site URL to your app's URL, and add every URL you use (for example `http://localhost:5173` and your deployed URL) to Redirect URLs.
4. **SQL Editor → New query**: paste all of `supabase/schema.sql` and run it. It is safe to re-run, for example after pulling updates.
5. Copy `.env.example` to `.env.local`, fill in the Project URL and the anon (publishable) key from Project Settings → API, then restart `npm run dev`. As an alternative, *Rules → Data & mode → Connect Supabase later…* saves them on one device only.
6. Everyone signs up once, and the **first** account becomes admin. Then turn off "Allow new users to sign up".

### Testing live before launch

- Until Jan 1, 2027 00:00 (Asia/Manila) the server accepts any 2027 date, so the group can use Preview date with real accounts. Open two browsers to watch realtime sync.
- **Before launch, wipe the test data** with the RESET snippet at the bottom of `schema.sql`.
- After launch only today's Manila date can be logged, unless an admin runs `update public.app_config set preview_mode = true;` (turn it off again afterwards).

### How days close

There is no server cron. Whenever any member opens the app, it calls `close_overdue_days()`, which settles every past day that is not closed yet: enough logged → CLEARED, otherwise an auto-skip if affordable, otherwise MISSED and eliminated. Missing group-chat videos are checked once the next-day grace window ends. An admin can reinstate anyone eliminated by mistake (Rules → Group admin).

## Deploying

`npm run build` writes a static site to `dist/`, which any static host can serve. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the host's build settings, add the deployed URL to Supabase's Redirect URLs, and serve over HTTPS so phones can "Add to Home Screen".

## Project map

| Path | What it is |
|---|---|
| `src/lib/harderEveryday.ts` | Pure 2027 rule engine and auto-balancer (no React or Supabase) |
| `src/lib/demoBackend.ts`, `src/lib/demoRules.ts` | Local Demo Mode, mirroring the SQL functions |
| `src/lib/supabaseBackend.ts`, `src/lib/supabase.ts` | Live mode: RPC calls, realtime, connection config |
| `src/state/` | App state: clock, Preview date, tabs, toasts |
| `src/components/` | UI for the Today, Calendar, Friends and Rules tabs |
| `supabase/schema.sql` | Tables, row-level security, realtime, server functions |
| `public/` | PWA manifest, icons, service worker |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run oxlint |
