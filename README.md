# Harder Everyday 🐶

A mobile-first PWA checklist for a small friend group (3–5 people) doing a 365-day workout challenge in 2027, where every day is a little harder than the last: **1 push-up on Jan 1 → 365 on Dec 31**. Play with one friend group or several. Log your sets, see who's done, spend skips, and save a friend who has run out. Proof videos stay in your group chat: the app stores no media.

## The rules at a glance

| | |
|---|---|
| Calendar | Odd day-of-year = 💪 Strength, even = 🏃 Cardio / Core. Skips never shift it. Every date is Asia/Manila time. |
| Normal days | Strength = month × 10 + day push-ups. Cardio = month × 10 + (day − 1) tenths of a km (Jan = 0 … Dec = 11). |
| Strength mix | 1 pull-up = 4 push-ups = 12 squats (push-up 1 pt, pull-up 4 pts, squat ⅓ pt — shown as 0.33; 3 squats = 1 pt). |
| Cardio mix | 0.1 km run/walk = 9 s plank = 20 jumps (skip rope or jumping jacks). |
| 🔒 Month-End Boss Days | The last 2 days of each month: target = the month's final day number (Jan 30 = 3.1 km, Jan 31 = 31 push-ups … Dec 30 = 36.5 km, Dec 31 = 365 push-ups). Resting costs 3 skips. |
| ⭐ Special Event Days | Day 100 (Sat, Apr 10), Day 200 (Mon, Jul 19), Day 300 (Wed, Oct 27): do the regular cardio (split any way you like), rest for 1 skip, or do the day number in push-ups for a flat **+3 reserved skips**. The Special Event is push-ups only: it can't be split into pull-ups or squats. |
| Skips | Every month: 4 ⏳ expiring + 1 🪙 reserved (stacks). Expiring burn first, and the two can be mixed. Doing more than the target earns nothing: the only extra skips are a Special Event (+3 reserved) and Save a Friend (+1 reserved). |
| 🔓 From May 1 | Save a Friend who can't afford a skip (fewer than 3 on a Boss Day): Solo or Co-op, strictly +1 reserved skip. |
| Accountability | Toggle "Sent video to Group Chat!" before midnight. Forgot? Give a reason by the end of the next day. Out of skips and not saved, or no video and no reason → eliminated (libre food 🍕). |

Year totals at 1×: 14,337 push-ups over 183 strength days and 1,408.9 km over 182 cardio days (14,937 push-ups and 1,385.6 km if all three Special Events are done as push-ups).

## Friend groups

- **Each group is its own game**: its own workouts, skips (expiring, reserved and scheduled), rescues, eliminations and calendar. A skip scheduled in one group never shows up in another.
- **Work out once, count it twice**: when you finish a day, "Also count this for…" (on by default) marks your other group done too. Turn it off to count it in one group only, or use "Count it here too" later that day. Skips never carry over, and each group chat needs its own video.
- You can be in **up to 2 groups** (`MAX_GROUPS` in `src/lib/types.ts` and `he_max_groups()` in `supabase/schema.sql`; change both).
- In no group, you play in a private **Just me** space: no video check and no eliminations. It rests while you're in a group.
- The switcher on Today, Calendar and Friends picks the group on screen, and shows what each one still needs from you today.
- Invite friends with an 8-character code or a link (`https://your-app/?join=CODE`). The code is remembered through sign-in, then the app asks before joining.
- The owner can rename the group, make a new invite code and remove members. If the owner leaves, the longest-standing member takes over; when the last member leaves, the group is deleted with its whole history. Anyone else who leaves keeps their game: rejoining brings back the same skips and status, so leaving can't be used as a reset.
- An SOS belongs to the group it was posted in: only that group can answer it, and it only saves your day there. The group's owner can eliminate or reinstate someone in Rules → Group admin.

## Quick start (Demo Mode)

```bash
npm install
npm run dev
```

The app opens on the live sign-in screen. To try it on sample data instead, sign in with username `demo` and password `demopassword` (this also works with no Supabase keys at all; it isn't a secret, it only opens sample data). In **Demo Mode** everything is saved in this browser (localStorage), with two sample groups: **Barkada** (You, Leo, Mark; you own it, code `BARKADA2`) and **Gym Bros** (You, Mark, Dave, Sam; Mark owns it, code `GYMBUDS7`). Mark is in both. *Sign out* in *My profile* or the Demo Mode pill goes back to the sign-in screen; your demo data stays for next time.

### Testing the rules in Demo Mode

Tap **Preview date** (top right) to make the app act as any 2027 date. The presets:

| Preset | What to check |
|---|---|
| Jan 1 · Day 1 | 1 push-up (or 1 pull-up, or 3 squats) |
| Jan 2 · Day 2 | 0.1 km = 0:09 plank = 20 jumps. Tick all three boxes and the split still adds up to 100% |
| Jan 30 / Jan 31 · Jan Boss 🔒 | 3.1 km, then 31 push-ups (Push-ups + Pull-ups splits into 19 + 3). Resting costs 3 skips |
| Feb 1 / Feb 2 · Parity flip | Day 32 is cardio (1.0 km), Day 33 strength (12 push-ups) |
| Apr 10 · Day 100 ⭐ | Mode switch at the top of the mission card: Regular Cardio (3.9 km) or 100 push-ups for +3 reserved skips |
| May 1 · Unlocks 🔓 | 41 push-ups. Save a Friend opens (*Drain Dave's skips* to see an SOS) |
| Jul 19 · Day 200 ⭐ / Oct 27 · Day 300 ⭐ | 7.8 km or 200 push-ups; 11.6 km or 300 push-ups |
| Dec 30 / Dec 31 · Final Boss 🔒 | 36.5 km (54:45 plank, 7,300 jumps), then 365 push-ups (92 pull-ups, 1,095 squats) |

- Days you jump over are filled in for you. A day you leave PENDING closes at "midnight" when you jump past it: finished if you already saved enough, otherwise an auto-skip if you can afford it, otherwise eliminated.
- In Calendar, tap any day to open it full page (the same layout as Today; a friend's day opens read-only). Plan future workouts by saving progress, or schedule a skip for an upcoming day. A scheduled skip sets aside that month's expiring skips first, then reserved ones: the badges drop right away, the wallet is charged when the day closes, and unticking it gives them back. With no skips left for a day, *Schedule skip* is disabled. Each calendar day shows its target (`10` push-ups, `1km`) or *Skip*. The URL follows along (`#calendar?date=2027-01-13&friend=you&group=barkada`), so Back returns to the month, friend and group you were on.
- The Preview sheet has **Demo test controls**: *Drain Dave's skips* (from May 1 he posts an SOS in Gym Bros you can answer on the Friends tab), *Drain my skips* and *Reset Demo Data*.
- The group you're viewing is a dropdown at the top of Today, Calendar and Friends.
- Reserved skips sit in the header on every tab, next to *Scheduled*, which lists your scheduled rest days, what each will use, and any you're short for; expiring skips sit with their month (the Calendar's month card, the date bar, each member row).
- Your avatar (top right on every tab) opens *My profile*: name, avatar, color and *Sign out*.
- The **Rules** tab holds the cheat sheet, your skip ledger, admin tools, *Reset Demo Data* and *Export JSON backup*.

## Go live with Supabase

1. Create a Supabase project (the free tier is plenty; Southeast Asia (Singapore) is the closest region to Manila).
2. **Authentication → Sign In / Providers**: enable Email (with password). For a private group you can turn off "Confirm email". Google sign-in is optional; the steps are in the header of `supabase/schema.sql`.
3. **Authentication → URL Configuration**: set Site URL to your app's URL, and add every URL you use (for example `http://localhost:5173` and your deployed URL) to Redirect URLs.
4. **SQL Editor → New query**: paste all of `supabase/schema.sql` and run it. It is safe to re-run, and it upgrades a database created by an earlier rule set in place (the 15 → 100 push-up version, or the 2× Double Load version: its FARMED_2X days become CLEARED, and skips it already granted are kept).
5. Put the Project URL and the anon (publishable) key from **Project Settings → API Keys** into `.env.local`, then restart `npm run dev`:
   ```
   VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-or-publishable-key
   ```
   As an alternative, the Connect Supabase steps (on the sign-in screen while no project is connected) can save them on one device only.
6. Sign in, open **Friends → Create a Group** and share the invite link. Everyone signs up once, and the **first** account becomes admin. When they are all in, turn off "Allow new users to sign up" (while it is off, invite links only work for people who already have an account).

**Upgrading an existing database:** re-run `schema.sql` right before deploying the new build; the two only work together, and people with the old page open need to refresh. Up to now, workouts and skips were shared by all of a person's groups. Re-running moves them into the group that person joined first (or "Just me" if they have none), and their other group starts fresh. Nobody is removed from a group, even if they're in more than 2.

**Staying small on the free tier:** the app downloads logs one month at a time, keeps them while it's open, and then only asks for rows that changed.

### Testing live before launch

- Until Jan 1, 2027 00:00 (Asia/Manila) the server accepts any 2027 date, so the group can use Preview date with real accounts. Open two browsers to watch realtime sync.
- **Before launch, wipe the test data** with the RESET snippet at the bottom of `schema.sql`.
- After launch only today's Manila date can be logged, unless an admin runs `update public.app_config set preview_mode = true;` (turn it off again afterwards).

### How days close

There is no server cron. Whenever any member opens the app, it calls `close_overdue_days()`, which settles every past day that is not closed yet: enough logged → finished with the same award as tapping FINISHED (the Special Event +3), otherwise an auto-skip if affordable, otherwise MISSED and eliminated. Missing group-chat videos are checked once the next-day grace window ends. The group's owner can reinstate anyone eliminated by mistake (Rules → Group admin).

### Policy flags

Two switches sit at the top of `src/lib/harderEveryday.ts`, each with a twin function at the top of `supabase/schema.sql`. Flip both, then re-run the SQL:

| Flag | Default | Effect |
|---|---|---|
| `ENABLE_SEPT_GIFT` / `he_policy_sept_gift()` | off | One-time +3 reserved skips on Sept 1 |
| `SPECIAL_EVENT_ALLOW_CARDIO_ALT` / `he_policy_special_cardio_alt()` | off | Special Events also accept the day number in tenths of a km (Day 100 = 10.0 km) |

## Deploying

`npm run build` writes a static site to `dist/`, which any static host can serve. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the host's build settings, add the deployed URL to Supabase's Redirect URLs, and serve over HTTPS so phones can "Add to Home Screen".

## Project map

| Path | What it is |
|---|---|
| `src/lib/harderEveryday.ts` | Pure 2027 rule engine and 3-checkbox auto-balancer (no React or Supabase) |
| `src/lib/ruleSelfTest.ts`, `scripts/check-rules.ts` | Rule self-test: spec anchors, year totals, scoring, skips, Manila clock, every balancer split |
| `src/lib/demoBackend.ts`, `src/lib/demoRules.ts` | Local Demo Mode, mirroring the SQL functions |
| `src/lib/supabaseBackend.ts`, `src/lib/supabase.ts` | Live mode: RPC calls, realtime, connection config |
| `src/lib/invite.ts` | Invite codes and the `?join=` link |
| `src/state/` | App state: clock, Preview date, active group, tabs, toasts |
| `src/components/` | UI for the Today, Calendar, Friends and Rules tabs |
| `supabase/schema.sql` | Tables, row-level security, realtime, server functions |
| `public/` | PWA manifest, icons, service worker |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server (also runs the rule self-test in the browser console) |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run oxlint |
| `npm run test:rules` | Check the rule engine against the spec in Node |
| `npm run test:schema` | Scan `supabase/schema.sql` for unpaired `$$` or stray single `$` |
