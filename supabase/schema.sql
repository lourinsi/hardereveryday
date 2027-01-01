-- =============================================================================
-- Harder Everyday — Supabase schema (Postgres 15+). Idempotent: safe to re-run,
-- also on top of a database created by the earlier (15 → 100 push-ups) version.
-- =============================================================================
-- ONE-TIME SETUP
--  1. Create a Supabase project (free tier is plenty: the app stores 0 MB of
--     media — proof videos stay in your group chat, never in Storage).
--     Region tip: Southeast Asia (Singapore) is closest to Manila.
--  2. Authentication → Sign In / Providers:
--       • Email: enable Email + Password. For a private friend group you can
--         turn OFF "Confirm email" so friends can sign in right away.
--       • Google (optional): in Google Cloud Console create an OAuth client
--         (type "Web application"), add the callback URL shown in Supabase's
--         Google provider panel (https://<project-ref>.supabase.co/auth/v1/callback)
--         as an Authorized redirect URI, then paste Client ID + Secret here.
--     Authentication → URL Configuration: Site URL = your app URL
--     (http://localhost:5173 in dev) and add it to Redirect URLs.
--  3. SQL Editor → New query → paste this whole file → Run.
--  4. Project Settings → API Keys / Data API (or the "Connect" button): copy the
--     Project URL and the anon / publishable key into .env.local at the repo root:
--         VITE_SUPABASE_URL=https://<project-ref>.supabase.co
--         VITE_SUPABASE_ANON_KEY=<anon-or-publishable-key>
--     then restart `npm run dev`. (While it is empty, only the demo login works.)
--  5. Every friend signs up once; the FIRST account becomes admin. Once everyone
--     is in, turn off "Allow new users to sign up" (Authentication → Sign In /
--     Providers) — while it is off, invite links only work for existing accounts.
--  6. In the app: Friends → Create a Group, then share its invite link. Everyone
--     starts in a private "Just me" space until they create or join a group.
--
-- FRIEND GROUPS: everyone plays ONE game, and all their groups show the same workouts and skips (expiring, reserved and
-- scheduled). At most he_max_groups() groups each. The rows are kept once per group, so that the members of
-- a group can read them (section 6 RLS): whatever changes in one group is written to the others by a
-- trigger (he_mirror), and whoever joins another group brings their game along (he_enter_group).
-- What each group has for itself is who is OUT of it, because only friends from a group can save someone there. Saved by a friend from
-- one group and by nobody from the other: out of the other, and still in the first. So a day saved by a friend is SAVED in the groups
-- that friend is in too (rescue_requests.group_ids), and what it was in the rest. he_needs says whether a group still waits for
-- something, and he_lead which of someone's groups to go by.
-- "Just me" is a hidden group of one (groups.personal_of): a game of its own, only played while its owner is
-- in no real group, and it never eliminates anyone.
--
-- DAYS open at midnight and run until 4:00 AM the next morning in Manila, so between the two times two days are open
-- (he_can_log_date). he_today is the one that closes next. The first request after 4:00 AM closes what is over, for everyone (he_catch_up, called by he_me). A finished workout counts,
-- and so does a scheduled rest day. Otherwise free skips cover the day (auto-skip), and the app asks
-- which it was. Forgot to log it? Doing that within 3 full days brings the skip back (self_clear_grace_day). Rested? Then it
-- is spent (keep_auto_skip, or simply no answer). Without enough free skips the day is MISSED:
--   GRACE        once a month: 3 full days to clear it yourself, with a note or a comment on that day (self_clear_grace_day)
--   LAST_CHANCE  that month's grace is used up: you can't clear it yourself
--   Either way a friend can save the missed day on the day after it (rescue_missed_day, ask_to_save),
--   and scheduled rest days can be cancelled to pay for it (pay_missed_day).
--   At the cutoff skips pay after all if they cover every missed day, and scheduled rest days give theirs up for it
--   (he_plan_owed). Else they are ELIMINATED in the groups where no friend saved it, and owe those libre food, until the owner of
--   such a group brings them back there as Revived (reinstate_member). In their other groups they play on. When skips can pay for
--   some of their groups but not for all, they stay in as many as possible (he_end_grace).
-- A FINISHED WORKOUT can be changed at any time (log_workout) as long as it still covers its day, or undone (undo_workout). On a day
-- that is over, undoing costs the skip a rest day would have.
-- JOINING LATE is fine: everyone starts on the date they join, from 9:00 PM on the next one, with that day's number, and the
-- days before cost nothing (he_first_day). Those can still be logged, at any time and as the Regular workout: they count for the
-- winners and earn no skips (he_can_catch_up). The month they join in brings no reserved skip and no perfect month: those are
-- for whoever is in from the 1st on (he_full_month). It brings one expiring skip less for each full week of it that they
-- missed (he_expiring_skips).
-- Leaving a group stops none of this: whoever comes back is charged for the days they didn't work out anywhere.
-- PICTURE/VIDEO OFF: the app no longer asks for a picture or video in the group chat ("video" for short, everywhere below). Its reminder
-- and the +1 for one every day of a month are commented out here, each marked with these words, and so is the rest of it in src/.
-- What is left does nothing by itself: daily_logs.video_posted, set_video_posted and video_stats, for copies of the app that are
-- still open on an older version.
--
-- HELP A FRIEND: the helper picks the friend and the day, today or later (offer_help), and the friend
-- says yes or no (answer_help). Someone who asks for help (request_rescue) has already said yes. Either of
-- them can change their mind until the workout is done or the day is over. It is always one helper, who does all of it. Once they
-- have logged it, it counts by itself when the day closes, even if nobody marked it as done. If they haven't, both sides are
-- told (he_close_help). It counts in every group the two are both in. In the friend's other groups someone from there has to do it as
-- well, so a day can have a helper per group. A month has he_max_rescues() times: that often friends can do your day in each of your
-- groups (he_times_saved), and that often you can do a friend's in all (he_times_given), on the day itself or the day after.
-- THE END: once Dec 31 is over, challenge_results says who did how much, for the app's list of winners.
-- NOTIFICATIONS (the bell): the functions below write one row per person told (he_notify). Reminders
-- that only follow from the date, such as a Special Event coming up, are worked out by the app.
-- PHONE NOTIFICATIONS (optional; the setup is in the README): a cron job wakes the send-push Edge Function at 8:00 AM,
-- 9:00 PM and 11:00 PM in Manila. claim_pushes tells it what to send to which phones, and hands out everything only once:
-- in the morning a day you missed and Boss Days or Special Events ahead, in the evening what isn't done yet.
-- EMAIL NOTIFICATIONS (optional; the setup is in the README): everything in the bell also goes to the address someone signs in
-- with, unless they turn that off (profiles.email_sections). Every 5 minutes a cron job asks he_emails_due whether there can be
-- anything new, and only then wakes the send-email Edge Function. It gets the data from email_batch, works out everyone's bell
-- with the app's own code, and claim_emails hands out every item only once.
--
-- UPGRADING from the version where every group was a game of its own: re-running this file makes one game of them, once
-- (section 9). It starts from the group someone joined first and takes the better result of each day, and the rest days
-- planned in any of them. Whoever is out of one of them stays out of only that one. Help by two friends at once is over too: the
-- first of them does all of it.
--
-- UPGRADING from the version where odd days were strength and even days cardio for everyone: re-running this file makes
-- push-ups every day the default. Whoever wants the old calendar back picks "Every other day" in the app's settings. Days
-- that already have a workout on them stay what they were.
--
-- UPGRADING from the version with 2 Boss Days a month: re-running this file makes the second-to-last day of a month a normal
-- one, and open help on it shrinks along. Strength and cardio can be mixed from then on.
--
-- ONLY OPEN DAYS COUNT: workouts and videos are for a day that is open (he_can_log_date), or from before someone joined
-- (he_can_catch_up). A rest can be used on the day that
-- closes next; later ones, the one that opened at midnight too, can be planned, also before launch (he_can_plan_date). To try other dates, use the demo login: it runs in the browser, without this database.
-- Test data from before that was so: wipe it before launch with the RESET snippet at the very bottom.
--
-- RULES (mirrors src/lib/harderEveryday.ts exactly — integer math only):
--   Every day has one number: that many push-ups, or that many tenths of a km, so 10 push-ups = 1 km.
--   Strength and cardio can be mixed in one workout. Which of the two a day is shown as (STRENGTH or
--   CARDIO_CORE) is up to each player: profiles.day_plan says what their days start as (STRENGTH: push-ups every day; ALTERNATE: odd day-of-year = strength,
--   even = cardio, and skips never shift it), and daily_logs.day_type is what one day is (set_day_type).
--   Normal days   monthIndex*10 + dayOfMonth
--   Boss Day      last day of a month: its day-of-year; resting costs 3 skips.
--   Special Event Days 100 / 200 / 300 only: the day number in push-ups for a
--                 flat +3 reserved skips (once per member). Push-ups only — the event
--                 can't be split into anything else (the Regular workout still can).
--   units = pushups*180 + pullups*900 + squats*60 + round(km*10)*180 + plank_seconds*20 + jumps*9
--                 1 point = 180 units = 1 push-up = 3 squats = 0.1 km = 9 s plank = 20 jumps, and a
--                 pull-up is 5 points. Points are shown rounded to 2 decimals (a squat: 0.33).
--   Cleared at ≥ target×180. The load of a friend's day is stored in thirds of a point (target×3) and
--   can be carried with any exercises (he_load_units). No 2× farming: the only ways
--   to earn skips are a Special Event (+3), Help a Friend (+1, a Boss Day +2, twice a month) and a
--   perfect month (+1: every day of it worked out by yourself, logged late or not, no skips used; paid when the month
--   closes, or with the late log that completes it).
--   Wallets: 4 expiring (EXPIRING; fewer in the month someone joins in) + 1 reserved (stored as BANKED, not in that month) per month,
--   from its 1st on: a month's skips never count for an earlier day (he_banked_on), however soon they were handed out.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Policy flags — twins of the flags at the top of src/lib/harderEveryday.ts.
--    Flip both together (return true here AND set the TS constant), then re-run.
-- -----------------------------------------------------------------------------
-- Retired one-time +3 reserved-skip gift on Sept 1 (ENABLE_SEPT_GIFT = false).
create or replace function public.he_policy_sept_gift()
returns boolean language sql stable set search_path = ''
as $$ select false $$;

-- Special Event cardio alternative (SPECIAL_EVENT_ALLOW_CARDIO_ALT = false):
-- the day number in tenths of a km (Day 100 = 10.0 km …) would also earn the +3.
create or replace function public.he_policy_special_cardio_alt()
returns boolean language sql stable set search_path = ''
as $$ select false $$;

-- How many friend groups one person can be in ("Just me" doesn't count). Twin of MAX_GROUPS in
-- src/lib/types.ts. Lowering it never removes anyone from a group they are already in.
create or replace function public.he_max_groups()
returns int language sql immutable set search_path = ''
as $$ select 5 $$;

-- -----------------------------------------------------------------------------
-- 2. Pure rule helpers (Asia/Manila calendar, 2027 = 365 days, never stored)
-- -----------------------------------------------------------------------------
-- The challenge day it is, the one that closes next: the Manila date 4 hours ago, so until 4:00 AM it is still the day before,
-- though the next one has opened by then (he_can_log_date). Day 1 is it from launch on. Twin of getEffectiveToday.
create or replace function public.he_effective_today(p_now timestamptz default now())
returns date language sql stable set search_path = ''
as $$
  select greatest(((p_now at time zone 'Asia/Manila') - interval '4 hours')::date,
                  case when p_now >= timestamptz '2027-01-01 00:00:00+08' then date '2027-01-01' end)
$$;

-- The first day that counts for someone: the date in Manila when they joined, from 9:00 PM on the next one, or Day 1 if they
-- were there before it. Twin of firstDay in src/lib/harderEveryday.ts.
create or replace function public.he_first_day(p_joined timestamptz)
returns date language sql stable set search_path = ''
as $$ select greatest(((p_joined at time zone 'Asia/Manila') + interval '3 hours')::date, date '2027-01-01') $$;

-- In from the 1st of the month p_day is in, or already before: only then does it bring its reserved skip, and can it be a
-- perfect one. Twin of isFullMonth.
create or replace function public.he_full_month(p_joined timestamptz, p_day date)
returns boolean language sql stable set search_path = ''
as $$ select public.he_first_day(p_joined) <= date_trunc('month', p_day::timestamp)::date $$;

-- The expiring skips someone gets for the month p_day is in: 4, one less for each full week of it that was over before their
-- first day, and none for a month before that. Twin of expiringSkipsFor.
create or replace function public.he_expiring_skips(p_joined timestamptz, p_day date)
returns int language sql stable set search_path = ''
as $$
  select case
    when to_char(public.he_first_day(p_joined), 'YYYY-MM') < to_char(p_day, 'YYYY-MM') then 4
    when to_char(public.he_first_day(p_joined), 'YYYY-MM') > to_char(p_day, 'YYYY-MM') then 0
    else greatest(0, 4 - (extract(day from public.he_first_day(p_joined))::int - 1) / 7)
  end
$$;

create or replace function public.he_today()
returns date language sql stable set search_path = ''
as $$ select public.he_effective_today(now()) $$;

-- A day from before someone joined: they can still log a workout on it, however long ago it was. Nothing was due then, so leaving it
-- costs nothing either. Not for a day they were there for. Twin of canCatchUp in src/lib/harderEveryday.ts.
create or replace function public.he_can_catch_up(p_joined timestamptz, p_date date)
returns boolean language sql stable set search_path = ''
as $$ select coalesce(p_date >= date '2027-01-01' and p_date < least(public.he_first_day(p_joined), public.he_today()), false) $$;

-- What a day is on someone's plan, before they switch it: push-ups every day, or every other day by day-of-year
-- (odd = strength, even = cardio). Twin of planDayType.
create or replace function public.he_plan_type(p_plan text, p_date date)
returns text language sql immutable set search_path = ''
as $$ select case when p_plan = 'ALTERNATE' and extract(doy from p_date)::int % 2 = 0 then 'CARDIO_CORE' else 'STRENGTH' end $$;

create or replace function public.he_days_in_month(p_date date)
returns int language sql immutable set search_path = ''
as $$
  select (date_trunc('month', p_date::timestamp) + interval '1 month')::date
       - date_trunc('month', p_date::timestamp)::date
$$;

-- Month-End Boss Day: the last day of every month.
create or replace function public.he_is_boss(p_date date)
returns boolean language sql immutable set search_path = ''
as $$ select extract(day from p_date)::int = public.he_days_in_month(p_date) $$;

-- Day-of-year of the month's last day (Jan = 31 … Dec = 365).
create or replace function public.he_doy_month_end(p_date date)
returns int language sql immutable set search_path = ''
as $$ select extract(doy from date_trunc('month', p_date::timestamp) + interval '1 month' - interval '1 day')::int $$;

-- The day's number: that many push-ups, or that many tenths of a km. Twin of dayNumber.
create or replace function public.he_day_number(p_date date)
returns int language sql immutable set search_path = ''
as $$
  select case when public.he_is_boss(p_date) then public.he_doy_month_end(p_date)
              else (extract(month from p_date)::int - 1) * 10 + extract(day from p_date)::int end
$$;

-- Days 100 / 200 / 300 — the only days that can earn the +3 reserved skips.
create or replace function public.he_is_special_event(p_date date)
returns boolean language sql immutable set search_path = ''
as $$ select extract(doy from p_date)::int in (100, 200, 300) $$;

-- A Boss Day costs 3 skips; Days 100/200/300 (never month-end in 2027) and normal days cost 1.
-- Twin of BOSS_SKIP_COST in src/lib/harderEveryday.ts.
create or replace function public.he_skip_cost(p_date date)
returns int language sql immutable set search_path = ''
as $$ select case when public.he_is_special_event(p_date) then 1 when public.he_is_boss(p_date) then 3 else 1 end $$;

-- What doing a friend's workout of a day pays, in reserved skips: 1, or 2 for a Boss Day. On the day itself or the day after
-- they missed it. Twin of rescueBonusOf.
create or replace function public.he_rescue_bonus(p_date date)
returns int language sql immutable set search_path = ''
as $$ select case when public.he_is_boss(p_date) then 2 else 1 end $$;

-- How often a month friends can do someone's day, and how often someone can do a friend's. Twin of MAX_RESCUES_PER_MONTH.
create or replace function public.he_max_rescues()
returns int language sql immutable set search_path = ''
as $$ select 2 $$;

-- A day that closed unfinished can still be logged late for 3 full days: until 4:00 AM on this one. Twin of lateUntil.
create or replace function public.he_late_until(p_date date)
returns date language sql immutable set search_path = ''
as $$ select p_date + 4 $$;

-- 1× target of a mode: REGULAR = he_day_number, SPECIAL_EVENT = the day of the year.
create or replace function public.he_mission_target(p_date date, p_mode text)
returns int language sql immutable set search_path = ''
as $$
  select case when p_mode = 'SPECIAL_EVENT' then extract(doy from p_date)::int
              else public.he_day_number(p_date) end
$$;

-- What a log is shown as: REGULAR → what the day is (day_type);
-- SPECIAL_EVENT → STRENGTH (CARDIO_CORE only with the cardio-alt policy and cardio-only values).
create or replace function public.he_mission_family(p_day_type text, p_mode text, p_strength_units int, p_cardio_units int)
returns text language sql stable set search_path = ''
as $$
  select case
    when p_mode is distinct from 'SPECIAL_EVENT' then p_day_type
    when public.he_policy_special_cardio_alt() and p_strength_units = 0 and p_cardio_units > 0 then 'CARDIO_CORE'
    else 'STRENGTH'
  end
$$;

-- Units are 1/180 of a point, for all six exercises: pull-up 5 pts (900), push-up 1 pt (180), squat 1/3 pt (60).
create or replace function public.he_strength_units(p_pullups int, p_pushups int, p_squats int)
returns int language sql immutable set search_path = ''
as $$ select coalesce(p_pullups, 0) * 900 + coalesce(p_pushups, 0) * 180 + coalesce(p_squats, 0) * 60 $$;

-- 0.1 km is a point as well (180), 1 s plank = 20, 1 jump = 9.
create or replace function public.he_cardio_units(p_distance_km numeric, p_plank_seconds int, p_jumps int)
returns int language sql immutable set search_path = ''
as $$
  select round(coalesce(p_distance_km, 0) * 10)::int * 180
       + coalesce(p_plank_seconds, 0) * 20 + coalesce(p_jumps, 0) * 9
$$;

-- What a workout is worth, strength and cardio together. Twin of workoutUnits.
create or replace function public.he_units(
  p_pullups int, p_pushups int, p_squats int, p_distance_km numeric, p_plank_seconds int, p_jumps int)
returns int language sql immutable set search_path = ''
as $$ select public.he_strength_units(p_pullups, p_pushups, p_squats) + public.he_cardio_units(p_distance_km, p_plank_seconds, p_jumps) $$;

-- 1× requirement in units for a mode.
create or replace function public.he_mission_units(p_date date, p_mode text)
returns int language sql immutable set search_path = ''
as $$ select public.he_mission_target(p_date, p_mode) * 180 $$;

-- What a friend's REGULAR day weighs, in thirds of a point: that is how shares and rescue_carry_units are stored. Twin of loadFor.
create or replace function public.he_day_load(p_date date)
returns int language sql immutable set search_path = ''
as $$ select public.he_day_number(p_date) * 3 $$;

-- A stored load in the units workouts score in. Twin of loadUnits.
create or replace function public.he_load_units(p_load int)
returns int language sql immutable set search_path = ''
as $$ select p_load * 60 $$;

-- Units → "15.33 pts" / "0.25 km" (error messages).
create or replace function public.he_fmt_units(p_day_type text, p_units int)
returns text language sql immutable set search_path = ''
as $$
  select case when p_day_type = 'STRENGTH'
    then (case when p_units % 180 = 0 then (p_units / 180)::text else to_char(p_units / 180.0, 'FM9999990.00') end) || ' pts'
    else to_char(p_units / 1800.0, case when p_units % 180 = 0 then 'FM9999990.0' else 'FM9999990.00' end) || ' km'
  end
$$;

create or replace function public.he_status_word(p_status text)
returns text language sql immutable set search_path = ''
as $$
  select case p_status when 'SPECIAL_CLEARED' then 'cleared as a Special Event'
                       when 'SAVED' then 'covered by a friend'
                       else lower(p_status) end
$$;

-- "Jan 5", "Jan 5 and Jan 6", "Jan 5, Jan 6 and 3 more". Twin of dayList in src/lib/notifications.ts.
create or replace function public.he_day_list(p_days date[])
returns text language sql stable set search_path = ''
as $$
  with d as (select to_char(x, 'Mon FMDD') as day, i, cardinality(p_days) as n from unnest(p_days) with ordinality u (x, i))
  select case when max(n) > 3 then string_agg(day, ', ' order by i) filter (where i < 3) || ' and ' || (max(n) - 2) || ' more'
              when max(n) > 1 then string_agg(day, ', ' order by i) filter (where i < n) || ' and ' || max(day) filter (where i = n)
              else max(day) end from d
$$;

-- Retired helpers of the earlier rule set (15 → 100 push-ups, 1 km = 1 min plank).
drop function if exists public.he_base_target(date);
drop function if exists public.he_cardio_tenths(date);
drop function if exists public.he_is_locked(date);
drop function if exists public.he_units(text, integer, integer, integer, numeric, integer);
drop function if exists public.log_workout(date, integer, integer, integer, numeric, integer, boolean, text, boolean);
drop function if exists public.he_finish_log(uuid, date, integer); -- took the 2× farm's reserved load
-- Versions from when skips and workouts were shared by all your groups (these had no group).
drop function if exists public.he_require_active(public.profiles);
drop function if exists public.he_eliminate(uuid, date, text);
drop function if exists public.he_reserved_units(uuid, date, uuid);
drop function if exists public.he_spend_skip(uuid, date, boolean);
drop function if exists public.he_finish_log(uuid, date);
drop function if exists public.he_commit_carry(uuid, uuid, date, integer);
drop function if exists public.he_mark_saved(uuid, date);
drop function if exists public.log_workout(date, integer, integer, integer, numeric, integer, integer, boolean, boolean, text, boolean);
drop function if exists public.use_skip(date);
drop function if exists public.set_skip_planned(date, boolean);
drop function if exists public.set_video_posted(date, boolean);
drop function if exists public.set_missed_video_reason(date, text);
drop function if exists public.admin_set_member_status(uuid, text);
-- Versions from when days closed at midnight, for everyone at once, and a missing video could eliminate.
drop function if exists public.close_day(date);
drop function if exists public.close_overdue_days(); -- returned a number
drop function if exists public.he_award_perfect_month(date);
drop function if exists public.he_spend_skip(uuid, uuid, date, boolean);
drop function if exists public.he_eliminate(uuid, uuid, date, text);
drop function if exists public.he_notify(text, uuid, uuid, uuid[], date, uuid);
drop function if exists public.set_missed_video_reason(uuid, date, text);
drop function if exists public.he_settle_player(uuid, uuid, boolean); -- closed all of one game's days before the next game's
drop function if exists public.he_award_video_month(uuid, uuid, date); -- PICTURE/VIDEO OFF
-- Versions from when real accounts could be on another date, help only counted once it was marked as done, and an evening
-- reminder worked out by itself what would happen (he_tonight).
drop function if exists public.he_preview_mode();
drop function if exists public.he_commit_carry(uuid, uuid, uuid, date, integer);
drop function if exists public.he_evening_push(uuid, date);
drop function if exists public.he_due_players();
drop function if exists public.he_catch_up();
-- From when a day also counted without FINISHED, if enough was saved.
drop function if exists public.he_counts(public.daily_logs);
drop function if exists public.he_enough_saved(public.daily_logs);
drop function if exists public.he_finish_saved(public.daily_logs);
-- From when every group was a game of its own, and two friends could share one day's workout.
drop function if exists public.he_rescues_received(uuid, text);
drop function if exists public.he_rescues_used_up(uuid, uuid, date);
drop function if exists public.he_members(uuid, uuid);
drop function if exists public.he_is_helping(uuid, uuid, date);
drop function if exists public.he_reserved_units(uuid, uuid, date, uuid);
drop function if exists public.he_close_own_request(uuid, uuid, date);
drop function if exists public.he_exit_group_rescues(uuid, uuid);
drop function if exists public.he_count_workout(uuid, uuid, date, boolean);
drop function if exists public.he_share_of(public.rescue_requests, uuid);
drop function if exists public.he_has_carried(public.rescue_requests, uuid);
drop function if exists public.copy_workout(date, uuid, uuid);
drop function if exists public.complete_rescue_coop(uuid);
drop function if exists public.award_coop_skip(uuid, uuid);

-- -----------------------------------------------------------------------------
-- 3. Tables
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  display_name      text not null default 'Friend' check (char_length(display_name) between 1 and 40),
  avatar_emoji      text not null default '🐶' check (char_length(avatar_emoji) between 1 and 16),
  avatar_color      text not null default '#FFE27A' check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  role              text not null default 'member' check (role in ('member', 'admin')),
  day_plan          text not null default 'STRENGTH',
  created_at        timestamptz not null default now()
);
-- What someone's days are until they switch one, in all their groups (he_plan_type).
alter table public.profiles add column if not exists day_plan text not null default 'STRENGTH';
alter table public.profiles drop constraint if exists profiles_day_plan_check;
alter table public.profiles add constraint profiles_day_plan_check check (day_plan in ('STRENGTH', 'ALTERNATE'));
-- Which sections of the bell they also get by email (set_email_sections); all of them until they choose, none = no emails.
-- Twin of BELL_SECTIONS in src/lib/types.ts.
alter table public.profiles add column if not exists email_sections text[] not null default array['TODO', 'SOON', 'NEWS'];
alter table public.profiles drop constraint if exists profiles_email_sections_check;
alter table public.profiles add constraint profiles_email_sections_check check (email_sections <@ array['TODO', 'SOON', 'NEWS']);
-- The Sept gift is now idempotent through the ledger (reason SEPT_MIDWAY_GIFT).
alter table public.profiles drop column if exists sept_gift_claimed;

-- Friend groups. One that everybody has left stays, out of sight: it can be where somebody's game is (he_game_home).
create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) between 1 and 40),
  emoji       text not null default '🏆' check (char_length(emoji) between 1 and 16),
  invite_code text not null unique,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
-- Set only on the private "Just me" space of that person (see he_ensure_personal).
alter table public.groups add column if not exists personal_of uuid unique references public.profiles (id) on delete cascade;

create table if not exists public.group_members (
  group_id  uuid not null references public.groups (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_by_user on public.group_members (user_id);

-- One person's game, as one of their groups shows it. Their skips are the same in all of them (he_mirror), but each group says for
-- itself whether they are in or out: that goes by who saved them there. The row outlives the membership: whoever comes back to a
-- group goes on where they left off in it, so leaving can't be used as a reset.
create table if not exists public.group_players (
  group_id            uuid not null references public.groups (id) on delete cascade,
  user_id             uuid not null references public.profiles (id) on delete cascade,
  status              text not null default 'ACTIVE',
  -- while there are missed days to sort out: the day after the first one, and the day whose 4:00 AM is the cutoff
  grace_start_date    date,
  grace_deadline_date date,
  grace_month         text, -- whose grace it uses ("2027-04"); null on a last chance
  eliminated_date     date,
  eliminated_at       timestamptz,
  eliminated_reason   text,
  revived_count       int not null default 0, -- how often the owner brought them back
  last_revived_at     timestamptz,
  banked_skips        int not null default 0 check (banked_skips >= 0), -- "Reserved" skips in the app (see he_banked_on)
  settled_through     date not null default date '2026-12-31', -- every day up to this one is closed for them
  joined_at           timestamptz not null default now(), -- when their game began: the first time they joined a group
  left_at             timestamptz, -- when they left this group, until they are back
  -- days from this one on can put them out of this group: the day they joined it, or its owner brought them back
  counts_from         date not null default date '2027-01-01',
  primary key (group_id, user_id)
);
-- Upgrade a group_players table created by an earlier version.
alter table public.group_players drop constraint if exists group_players_status_check;
alter table public.group_players add constraint group_players_status_check
  check (status in ('ACTIVE', 'GRACE', 'LAST_CHANCE', 'ELIMINATED'));
alter table public.group_players add column if not exists grace_start_date date;
alter table public.group_players add column if not exists grace_deadline_date date;
alter table public.group_players add column if not exists grace_month text;
alter table public.group_players add column if not exists eliminated_at timestamptz;
alter table public.group_players add column if not exists revived_count int not null default 0;
alter table public.group_players add column if not exists last_revived_at timestamptz;
alter table public.group_players add column if not exists left_at timestamptz;
-- Days used to be closed for everyone at once (day_closures). From here on each player has their own mark.
alter table public.group_players add column if not exists settled_through date;
do $$
declare v_closed date;
begin
  if to_regclass('public.day_closures') is not null then
    execute 'select max(log_date) from public.day_closures where statuses_closed_at is not null' into v_closed;
  end if;
  update public.group_players
     set settled_through = greatest(public.he_first_day(joined_at) - 1, v_closed)
   where settled_through is null;
end $$;
alter table public.group_players alter column settled_through set default date '2026-12-31';
alter table public.group_players alter column settled_through set not null;
-- Everything that is closed and not being sorted out is history.
alter table public.group_players add column if not exists counts_from date;
update public.group_players set counts_from = coalesce(grace_start_date - 1, settled_through + 1) where counts_from is null;
alter table public.group_players alter column counts_from set default date '2027-01-01';
alter table public.group_players alter column counts_from set not null;
create index if not exists group_players_by_user on public.group_players (user_id);
drop table if exists public.day_closures;

-- group_id on the next three tables is part of the key; section 4 fills it in on older databases.
create table if not exists public.monthly_wallets (
  group_id            uuid not null references public.groups (id) on delete cascade,
  user_id             uuid not null references public.profiles (id) on delete cascade,
  year_month          text not null check (year_month ~ '^2027-(0[1-9]|1[0-2])$'),
  expiring_skips_left int not null default 4 check (expiring_skips_left between 0 and 4),
  banked_granted      boolean not null default false,
  grace_used          boolean not null default false, -- one grace period a month
  rescues_received    int not null default 0 check (rescues_received >= 0), -- days of this month that friends saved in this group
  rescues_given       int not null default 0 check (rescues_given >= 0), -- and that they did for friends, in any group (he_count_saves)
  created_at          timestamptz not null default now(),
  primary key (group_id, user_id, year_month)
);
alter table public.monthly_wallets add column if not exists group_id uuid references public.groups (id) on delete cascade;
alter table public.monthly_wallets add column if not exists grace_used boolean not null default false;
alter table public.monthly_wallets add column if not exists rescues_received int not null default 0 check (rescues_received >= 0);
alter table public.monthly_wallets add column if not exists rescues_given int not null default 0 check (rescues_given >= 0);
create index if not exists monthly_wallets_by_user on public.monthly_wallets (user_id, year_month);

create table if not exists public.daily_logs (
  group_id             uuid not null references public.groups (id) on delete cascade,
  user_id              uuid not null references public.profiles (id) on delete cascade,
  log_date             date not null check (log_date between date '2027-01-01' and date '2027-12-31'),
  -- how the Regular workout is done: filled in from their day_plan by trigger, until they switch it (set_day_type)
  day_type             text not null check (day_type in ('STRENGTH', 'CARDIO_CORE')),
  mode                 text not null default 'REGULAR',
  -- targets of the chosen type and mode, computed by trigger from (log_date, day_type, mode)
  target_pushups       int not null default 0,
  target_tenths        int not null default 0,
  status               text not null default 'PENDING',
  skip_planned         boolean not null default false,
  pullups              int not null default 0 check (pullups between 0 and 99999),
  pushups              int not null default 0 check (pushups between 0 and 99999),
  squats               int not null default 0 check (squats between 0 and 99999),
  distance_km          numeric(5, 1) not null default 0 check (distance_km >= 0),
  plank_seconds        int not null default 0 check (plank_seconds between 0 and 99999),
  jumps                int not null default 0,
  video_posted         boolean not null default false,
  note                 text check (char_length(note) <= 280),
  -- free text the player writes about the day (note is written by the app)
  comment              text,
  expiring_skips_used  int not null default 0 check (expiring_skips_used between 0 and 4),
  banked_skips_used    int not null default 0 check (banked_skips_used >= 0),
  -- load already committed to carrying friends (Help a Friend), in thirds of a point (he_load_units)
  rescue_carry_units   int not null default 0 check (rescue_carry_units >= 0),
  -- how the day got settled (null: before this was kept)
  resolved_via         text,
  grace_note           text, -- what they wrote to clear a missed day themselves
  save_asked_at        timestamptz, -- when they asked their friends to save this missed day
  pulled_for           date, -- a rest day was scheduled here, but its skip went to that missed day
  finished_at          timestamptz,
  updated_at           timestamptz not null default now(),
  primary key (group_id, user_id, log_date)
);
-- Upgrade a daily_logs table created by an earlier version. (It also keeps its missed_video_reason column: nothing reads
-- it any more, now that a missing video needs no excuse.)
alter table public.daily_logs add column if not exists resolved_via text;
alter table public.daily_logs drop constraint if exists daily_logs_resolved_via_check;
alter table public.daily_logs add constraint daily_logs_resolved_via_check check (resolved_via in (
  'normal',                -- worked out on the day
  'skip',                  -- rested, that day or as scheduled
  'auto_skip',             -- the day closed unfinished and free skips cover it: they come back if it is logged late (he_open_late)
  'missed_skip',           -- missed, and paid for with skips since: by hand (pay_missed_day), or with free ones at the cutoff
  'pulled_scheduled_skip', -- missed, and paid for with the skip of a rest day scheduled later (its pulled_for)
  'rescue',                -- a friend did it
  'grace_self',            -- missed or covered by a skip, and cleared by themselves within 3 days
  'elsewhere'              -- worked out in "Just me", while they were in no group
));
alter table public.daily_logs add column if not exists grace_note text;
alter table public.daily_logs drop constraint if exists daily_logs_grace_note_check;
alter table public.daily_logs add constraint daily_logs_grace_note_check check (char_length(grace_note) <= 280);
alter table public.daily_logs add column if not exists save_asked_at timestamptz;
alter table public.daily_logs add column if not exists pulled_for date;
alter table public.daily_logs add column if not exists group_id uuid references public.groups (id) on delete cascade;
alter table public.daily_logs add column if not exists skip_planned boolean not null default false;
alter table public.daily_logs add column if not exists mode text not null default 'REGULAR';
alter table public.daily_logs add column if not exists target_pushups int not null default 0;
alter table public.daily_logs add column if not exists target_tenths int not null default 0;
alter table public.daily_logs add column if not exists jumps int not null default 0;
alter table public.daily_logs add column if not exists comment text;
alter table public.daily_logs drop constraint if exists daily_logs_comment_check;
alter table public.daily_logs add constraint daily_logs_comment_check check (char_length(comment) <= 2000);
alter table public.daily_logs drop column if exists base_target;
alter table public.daily_logs drop column if exists cardio_target_tenths;
-- 2× Double-Load farming is retired: days it marked FARMED_2X become plain CLEARED (skips it
-- already granted stay in the append-only ledger and in banked_skips).
alter table public.daily_logs drop constraint if exists daily_logs_status_check;
update public.daily_logs set status = 'CLEARED' where status = 'FARMED_2X';
alter table public.daily_logs drop column if exists farm_awarded;
alter table public.daily_logs add constraint daily_logs_status_check
  check (status in ('PENDING', 'CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'SAVED', 'MISSED'));
alter table public.daily_logs drop constraint if exists daily_logs_mode_check;
alter table public.daily_logs add constraint daily_logs_mode_check
  check (mode = 'REGULAR' or (mode = 'SPECIAL_EVENT' and extract(doy from log_date)::int in (100, 200, 300)));
alter table public.daily_logs drop constraint if exists daily_logs_special_status_check;
alter table public.daily_logs add constraint daily_logs_special_status_check
  check (status <> 'SPECIAL_CLEARED' or mode = 'SPECIAL_EVENT');
alter table public.daily_logs drop constraint if exists daily_logs_jumps_check;
alter table public.daily_logs add constraint daily_logs_jumps_check check (jumps between 0 and 99999);
create index if not exists daily_logs_by_date on public.daily_logs (log_date);
create index if not exists daily_logs_by_user on public.daily_logs (user_id, log_date);

create table if not exists public.rescue_requests (
  id                   uuid primary key default gen_random_uuid(),
  request_date         date not null check (request_date between date '2027-01-01' and date '2027-12-31'),
  target_user_id       uuid not null references public.profiles (id) on delete cascade,
  -- COOP, savior_2_* and skip_recipient_id are from when two friends could share it. Now savior_1 is the helper, and does all of it.
  mode                 text not null default 'SOLO' check (mode in ('SOLO', 'COOP')),
  status               text not null default 'OPEN' check (status in ('OPEN', 'COMPLETED', 'CANCELLED')),
  savior_1_id          uuid references public.profiles (id) on delete set null,
  savior_1_share_units int not null default 0 check (savior_1_share_units >= 0),
  savior_2_id          uuid references public.profiles (id) on delete set null,
  savior_2_share_units int not null default 0 check (savior_2_share_units >= 0),
  skip_recipient_id    uuid references public.profiles (id) on delete set null,
  fb_story_posted      boolean not null default false,
  ig_story_posted      boolean not null default false,
  created_at           timestamptz not null default now(),
  -- when the friend being helped said yes: at once if they asked, else when they accept the offer
  accepted_at          timestamptz,
  -- when they said no (then it is CANCELLED): they can still make it a yes, see answer_help
  declined_at          timestamptz,
  completed_at         timestamptz,
  check (savior_1_id is distinct from target_user_id),
  check (savior_2_id is distinct from target_user_id),
  check (savior_2_id is null or savior_2_id <> savior_1_id)
);
-- Rescues used to start on May 1; now they work all year.
alter table public.rescue_requests drop constraint if exists rescue_requests_request_date_check;
alter table public.rescue_requests add constraint rescue_requests_request_date_check
  check (request_date between date '2027-01-01' and date '2027-12-31');
create index if not exists rescue_requests_by_date on public.rescue_requests (request_date);
-- A group the friend and the helper are both in. Everyone who shares any group with the friend can see it.
alter table public.rescue_requests add column if not exists group_id uuid references public.groups (id) on delete cascade;
-- Where it counts: the groups the two are both still in (he_help_groups). Once it is COMPLETED, those are where the day is saved
-- (he_saved_in). Without a helper yet: where the friend needs one. Section 9 fills it in on older databases.
alter table public.rescue_requests add column if not exists group_ids uuid[];
create index if not exists rescue_requests_by_group on public.rescue_requests (group_id);
-- Help used to need no OK in the app, so everything from before counts as accepted: the default fills
-- in the rows that exist when the column is added, and goes away again.
alter table public.rescue_requests add column if not exists accepted_at timestamptz default now();
alter table public.rescue_requests alter column accepted_at drop default;
alter table public.rescue_requests add column if not exists declined_at timestamptz;
-- A missed day that a friend saves on the day after it (rescue_missed_day), not help planned for the day itself.
alter table public.rescue_requests add column if not exists late boolean not null default false;
-- One open request per helper per day, and one for the groups where nobody helps yet: see the indexes in section 9 (older databases
-- can hold more until then).
drop index if exists public.rescue_requests_one_live_per_day;
drop index if exists public.rescue_requests_one_live_per_group_day;

-- Append-only skip ledger. Reasons: MONTHLY_EXPIRING, MONTHLY_BANKED, SPECIAL_EVENT_BONUS,
-- PERFECT_MONTH (both below zero when the workout behind them is undone), RESCUE_SOLO, RESCUE_COOP (retired), SKIP_DAY[_AUTO],
-- SKIP_BOSS_DAY[_AUTO], SKIP_PULLED, SKIP_RETURNED (a day that was auto-skipped and logged late), SEPT_MIDWAY_GIFT (and FARMED_2X rows from the retired 2× farming rule, if any were ever granted).
create table if not exists public.skip_transactions (
  id          bigint generated always as identity primary key,
  group_id    uuid not null references public.groups (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  log_date    date,
  bucket      text not null check (bucket in ('EXPIRING', 'BANKED')),
  delta       int not null check (delta <> 0),
  reason      text not null,
  source_date date, -- SKIP_PULLED: the rest day the skip was scheduled for (log_date is the missed day it paid for)
  ref_id      uuid,
  created_at  timestamptz not null default now()
);
alter table public.skip_transactions add column if not exists group_id uuid references public.groups (id) on delete cascade;
alter table public.skip_transactions add column if not exists source_date date;
create index if not exists skip_transactions_by_user on public.skip_transactions (user_id, id desc);
create index if not exists skip_transactions_by_reason on public.skip_transactions (user_id, reason, log_date);
create index if not exists skip_transactions_by_group on public.skip_transactions (group_id);

-- What the bell shows: one row per person told, and only they can read it.
create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade, -- who is told
  group_id   uuid not null references public.groups (id) on delete cascade,
  kind       text not null,
  actor_id   uuid references public.profiles (id) on delete cascade,          -- who it is about
  request_id uuid references public.rescue_requests (id) on delete cascade,
  log_date   date,
  -- what the words need besides: {"expiring", "reserved"} skips used, "sources" (rest days they came from), "deadline",
  -- "name" (whoever left, or the group they were removed from: neither can be read any more)
  detail     jsonb,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
alter table public.notifications add column if not exists detail jsonb;
create index if not exists notifications_by_user on public.notifications (user_id, id desc);
-- Twin of NotificationKind in src/lib/types.ts; the wording is in src/lib/notifications.ts.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'HELP_OFFER',      -- to the friend: someone wants to do their workout that day. Yes or no?
  'HELP_ACCEPTED',   -- to the helper: the friend said yes, maybe after a no
  'HELP_DECLINED',   -- to the helper: the friend said no
  'HELP_ASKED',      -- to everyone in their groups: a friend asks for help, or (without a request) to save the day they missed yesterday
  'HELP_JOINED',     -- to the friend who asked: someone does it
  'HELP_LEFT',       -- to the friend: the helper stepped out
  'HELP_CANCELLED',  -- to the helper: a no after a yes, or the friend did the day without them
  'HELP_DONE',       -- to the friend: their workout is done
  'HELP_COUNTED',    -- retired (co-op)
  'HELP_EXPIRED',    -- to the helper: the day closed before the load was done, or before the friend answered
  'HELP_FAILED',     -- to the friend: the day closed before the helper they said yes to did the load
  'HELP_SKIP',       -- to the helper: they got the reserved skip (two for a Boss Day)
  'THANK_YOU',       -- to the helper: the friend posted both Stories
  'SPECIAL_CLEARED', -- to the others: someone did a Special Event
  'PERFECT_MONTH',   -- to everyone: someone did every workout of a month themselves
  -- PICTURE/VIDEO OFF: 'VIDEO_MONTH',     -- to everyone: someone sent a group chat video for every day of a month
  'AUTO_SKIP',       -- to the person: a day closed unfinished, and skips cover it
  'GRACE_STARTED',   -- to the person: a missed day, with 3 days to clear it
  'LAST_CHANCE',     -- to the person: a missed day with no grace left that month
  'SKIP_PULLED',     -- to the person: skips paid for a missed day at its cutoff, maybe those of scheduled rest days ("sources")
  'RESCUED',         -- to the person: a friend saved their missed day
  'ELIMINATED',      -- to everyone
  'REINSTATED',      -- to everyone: the owner brought someone back
  'MEMBER_JOINED',   -- to the others
  'MEMBER_LEFT',     -- to the others: someone left, or the owner removed them
  'REMOVED',         -- to whoever the owner removed, in their own "Just me": they can't read that group any more
  'NEW_OWNER'        -- to whoever owns the group now that the owner has left
));

-- Phones that get notifications, one row per browser. Nobody can read them: see save_push_subscription and claim_pushes.
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 2000),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  p256dh     text not null check (char_length(p256dh) <= 200), -- the browser's keys: only it can read what is sent
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_by_user on public.push_subscriptions (user_id);

-- What was sent to whom, so nothing is sent twice.
create table if not exists public.push_log (
  user_id uuid not null references public.profiles (id) on delete cascade,
  key     text not null, -- 'missed:2027-02-10', 'evening:2027-02-10', 'late:…', 'save:…', 'special:100:7', 'boss:2027-01-30:3', 'start:1'
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- The same for emails, by the bell's own keys: 'n123' for news, 'finish:2027-02-10', 'boss:2027-02-28:3', …
create table if not exists public.email_log (
  user_id uuid not null references public.profiles (id) on delete cascade,
  key     text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- When the send-email function last looked for something to send, and the newest notification it saw then (single row).
create table if not exists public.email_state (
  id        boolean primary key default true check (id),
  looked_at timestamptz,
  looked_id bigint not null default 0
);
insert into public.email_state (id) values (true) on conflict (id) do nothing;

-- single-row app config
create table if not exists public.app_config (
  id                  boolean primary key default true check (id),
  preview_mode        boolean not null default false, -- retired: nothing here goes by it, but older versions of the app read it
  -- strength units per point: 3 since squats became 1/3 pt (a database from the 0.5-pt squat era
  -- gets 2 here, and section 4 converts its stored loads once)
  strength_unit_scale int not null default 3,
  -- true since every day can be strength or cardio (a database from when the date decided gets false here, and section 4
  -- converts it once)
  switchable_days     boolean not null default true,
  -- true since all of someone's groups show one game (a database from when each was its own gets false here, and section 9
  -- converts it once)
  one_game            boolean not null default true
);
alter table public.app_config add column if not exists strength_unit_scale int not null default 2;
alter table public.app_config add column if not exists switchable_days boolean not null default false;
alter table public.app_config add column if not exists one_game boolean not null default false;
-- Set by the send-push function. While it is empty, the app doesn't offer phone notifications.
alter table public.app_config add column if not exists push_public_key text;
-- The same for emails: the address they come from, set by the send-email function once it could sign in there.
alter table public.app_config add column if not exists email_from text;
-- When the data was last wiped (RESET at the very bottom): apps that are open then forget what they had loaded.
alter table public.app_config add column if not exists reset_at timestamptz;
insert into public.app_config (id) values (true) on conflict (id) do nothing;

-- Row helpers: what a stored log is shown as, and how many units it holds.
create or replace function public.he_log_family(l public.daily_logs)
returns text language sql stable set search_path = ''
as $$
  select public.he_mission_family(l.day_type, l.mode,
           public.he_strength_units(l.pullups, l.pushups, l.squats),
           public.he_cardio_units(l.distance_km, l.plank_seconds, l.jumps))
$$;

-- A Special Event done as strength counts push-ups only (it can't be split into anything else).
create or replace function public.he_log_units(l public.daily_logs)
returns int language sql stable set search_path = ''
as $$
  select case when l.mode = 'SPECIAL_EVENT' and public.he_log_family(l) = 'STRENGTH'
              then public.he_strength_units(0, l.pushups, 0)
              else public.he_units(l.pullups, l.pushups, l.squats, l.distance_km, l.plank_seconds, l.jumps)
         end
$$;

-- Does it hold the whole workout, plus any friend's load they promised?
create or replace function public.he_load_done(l public.daily_logs)
returns boolean language sql stable set search_path = ''
as $$
  select public.he_log_units(l) >= public.he_mission_units(l.log_date, l.mode) + public.he_load_units(l.rescue_carry_units)
$$;

-- Worked out on the day itself. Only FINISHED makes it so: what is ticked and saved before that is a plan. Twin of workedOut.
create or replace function public.he_worked_out(l public.daily_logs)
returns boolean language sql stable set search_path = ''
as $$ select l.status in ('CLEARED', 'SPECIAL_CLEARED') and coalesce(l.resolved_via, 'normal') = 'normal' $$;

-- A day that closed unfinished and that free skips cover for now: logging it late brings them back. Twin of isOpenLate.
create or replace function public.he_open_late(l public.daily_logs, p_today date)
returns boolean language sql stable set search_path = ''
as $$ select coalesce(l.status = 'SKIPPED' and l.resolved_via = 'auto_skip' and p_today < public.he_late_until(l.log_date), false) $$;

-- -----------------------------------------------------------------------------
-- 4. Triggers
-- -----------------------------------------------------------------------------
-- A new day starts as what their plan says. Targets are always computed server-side from (date, type, mode): clients
-- can't spoof them.
create or replace function public.he_daily_logs_defaults()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_family text;
  v_target int;
begin
  if new.day_type is null then
    select public.he_plan_type(p.day_plan, new.log_date) into new.day_type from public.profiles p where p.id = new.user_id;
  end if;
  new.mode := coalesce(new.mode, 'REGULAR');
  v_family := public.he_log_family(new);
  v_target := public.he_mission_target(new.log_date, new.mode);
  new.target_pushups := case when v_family = 'STRENGTH' then v_target else 0 end;
  new.target_tenths := case when v_family = 'CARDIO_CORE' then v_target else 0 end;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists daily_logs_defaults on public.daily_logs;
create trigger daily_logs_defaults before insert or update on public.daily_logs
  for each row execute function public.he_daily_logs_defaults();
-- Fill in targets for rows written by the earlier rule set (no-op on a fresh install).
update public.daily_logs set mode = mode where target_pushups = 0 and target_tenths = 0;

-- One-time: strength used to score in halves of a point (squat 0.5 pt) and now scores in thirds
-- (squat 1/3 pt). Rep counts need nothing, but the loads stored for rescues on strength days do.
-- Runs once (strength_unit_scale 2 → 3); a no-op on a fresh install.
do $$
begin
  if (select c.strength_unit_scale from public.app_config c where c.id) = 2 then
    -- Solo 2T → 3T; co-op T + T → ceil(3T/2) + floor(3T/2), exactly what offer_help assigns.
    update public.rescue_requests
       set savior_1_share_units = (savior_1_share_units * 3 + 1) / 2,
           savior_2_share_units = savior_2_share_units * 3 / 2
     where public.he_plan_type('ALTERNATE', request_date) = 'STRENGTH';
    -- A savior's committed carry = their shares of the rescues they completed that day.
    update public.daily_logs l
       set rescue_carry_units = coalesce((
             select sum(case when r.savior_1_id = l.user_id then r.savior_1_share_units else 0 end
                      + case when r.savior_2_id = l.user_id then r.savior_2_share_units else 0 end)
               from public.rescue_requests r
              where r.request_date = l.log_date and r.status = 'COMPLETED'
                and (r.savior_1_id = l.user_id or r.savior_2_id = l.user_id)), 0)
     where l.day_type = 'STRENGTH' and l.rescue_carry_units > 0;
    update public.app_config set strength_unit_scale = 3 where id;
  end if;
end $$;
alter table public.app_config alter column strength_unit_scale set default 3;

-- One-time: odd days used to be strength and even days cardio, for everyone. Loads of even days were kept in cardio units,
-- and those days asked for 0.1 km less. Runs once (switchable_days false → true); a no-op on a fresh install.
do $$
begin
  if not (select c.switchable_days from public.app_config c where c.id) then
    -- Help still to come gets what offer_help assigns now. What is done keeps its size, in thirds of a point.
    update public.rescue_requests r
       set savior_1_share_units = case when r.status <> 'OPEN' then ceil(r.savior_1_share_units / 60.0)::int
                                       when r.savior_1_share_units = 0 then 0
                                       when r.mode = 'SOLO' then public.he_day_load(r.request_date)
                                       else public.he_day_load(r.request_date) - public.he_day_load(r.request_date) / 2 end,
           savior_2_share_units = case when r.status <> 'OPEN' then ceil(r.savior_2_share_units / 60.0)::int
                                       when r.savior_2_share_units = 0 then 0
                                       else public.he_day_load(r.request_date) / 2 end
     where public.he_plan_type('ALTERNATE', r.request_date) = 'CARDIO_CORE';
    update public.daily_logs set rescue_carry_units = ceil(rescue_carry_units / 60.0)::int
     where day_type = 'CARDIO_CORE' and rescue_carry_units > 0;
    -- Everyone's plan is push-ups every day now: open days with no workout on them yet follow it.
    update public.daily_logs l set day_type = public.he_plan_type(p.day_plan, l.log_date)
      from public.profiles p
     where p.id = l.user_id and l.status = 'PENDING' and l.mode = 'REGULAR'
       and public.he_strength_units(l.pullups, l.pushups, l.squats) = 0
       and public.he_cardio_units(l.distance_km, l.plank_seconds, l.jumps) = 0;
    -- Work out the targets again.
    update public.daily_logs set mode = mode;
    update public.app_config set switchable_days = true where id;
  end if;
end $$;
alter table public.app_config alter column switchable_days set default true;

-- The second-to-last day of a month used to be a Boss Day too, with the month's final day-of-year as its number. Help still to
-- come on it gets what offer_help assigns now, and targets are worked out again where they differ. (Both change nothing once done.)
update public.rescue_requests r
   set savior_1_share_units = case when r.savior_1_share_units = 0 then 0
                                   when r.mode = 'SOLO' then public.he_day_load(r.request_date)
                                   else public.he_day_load(r.request_date) - public.he_day_load(r.request_date) / 2 end,
       savior_2_share_units = case when r.savior_2_share_units = 0 then 0 else public.he_day_load(r.request_date) / 2 end
 where r.status = 'OPEN' and public.he_is_boss(r.request_date + 1) and r.request_date >= public.he_today();
update public.daily_logs set mode = mode where target_pushups + target_tenths <> public.he_mission_target(log_date, mode);

-- What the date used to decide. (Dropped only here: until its new version above, the trigger still needs them.)
drop function if exists public.he_mission_family(date, text, integer, integer);
drop function if exists public.he_required_units(date);
drop function if exists public.he_regular_target(date);
drop function if exists public.he_day_type(date);
drop function if exists public.he_target_text(date);
-- From when a workout was all strength or all cardio.
drop function if exists public.he_units(text, integer, integer, integer, numeric, integer, integer);
drop function if exists public.he_mission_units(date, text, text);
drop function if exists public.he_load_units(text, integer);
drop function if exists public.log_workout(uuid, date, integer, integer, integer, numeric, integer, integer, boolean, boolean, text, boolean, uuid[]);

create or replace function public.he_ledger_append_only()
returns trigger language plpgsql set search_path = ''
as $$
begin
  -- Deleting a whole group or account takes its ledger along (a foreign-key cascade, not a direct delete).
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  -- Coming back to a group swaps the copy it has (he_sync_game).
  if tg_op = 'DELETE' and current_setting('he.mirroring', true) = 'on' then return old; end if;
  raise exception 'skip_transactions is append-only';
end $$;
drop trigger if exists skip_transactions_append_only on public.skip_transactions;
create trigger skip_transactions_append_only before update or delete on public.skip_transactions
  for each row execute function public.he_ledger_append_only();

-- Joining a group → a game there, from that date on: the days before are closed, so nothing is owed for them. Whoever has one
-- already goes on with that (he_enter_group).
create or replace function public.he_add_player()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.group_players (group_id, user_id, joined_at, settled_through, counts_from)
  values (new.group_id, new.user_id, new.joined_at, public.he_first_day(new.joined_at) - 1, public.he_first_day(new.joined_at))
  on conflict (group_id, user_id) do nothing;
  return new;
end $$;
drop trigger if exists group_members_add_player on public.group_members;
create trigger group_members_add_player after insert on public.group_members
  for each row execute function public.he_add_player();

-- The private "Just me" space. Its code has lowercase letters and hyphens, which
-- join_group_by_code strips, so nobody can ever join it.
create or replace function public.he_ensure_personal(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.groups (name, emoji, invite_code, created_by, personal_of)
  values ('Just me', '🙂', 'me-' || p_user, p_user, p_user)
  on conflict (personal_of) do nothing;
  insert into public.group_members (group_id, user_id, role)
  select g.id, p_user, 'owner' from public.groups g where g.personal_of = p_user
  on conflict do nothing;
end $$;

-- New auth user → profile (first user becomes admin) with a "Just me" space.
create or replace function public.he_handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_emojis text[] := array['🐶','🦁','🦊','🐼','🐨','🐯','🐸','🐵','🐰','🐻','🐧','🦄'];
  v_colors text[] := array['#FFE27A','#FFD8A8','#FFC9A8','#FECACA','#E9D5FF','#E3E8FF','#BAE6FD','#BBF7D0'];
  v_n int;
begin
  select count(*) into v_n from public.profiles;
  insert into public.profiles (id, display_name, avatar_emoji, avatar_color, role)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
                  nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
                  nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
                  nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                  'Friend'), 40),
    v_emojis[1 + v_n % array_length(v_emojis, 1)],
    v_colors[1 + v_n % array_length(v_colors, 1)],
    case when exists (select 1 from public.profiles where role = 'admin') then 'member' else 'admin' end
  )
  on conflict (id) do nothing;
  perform public.he_ensure_personal(new.id);
  return new;
end $$;
-- Created once and then left alone: auth.users belongs to Supabase, and dropping a trigger on it can be refused.
do $$
begin
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_created_harder_everyday') then
    create trigger on_auth_user_created_harder_everyday after insert on auth.users
      for each row execute function public.he_handle_new_user();
  end if;
end $$;

-- Backfill profiles for accounts created before this script ran.
insert into public.profiles (id, display_name)
select u.id, left(coalesce(nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''),
                           nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Friend'), 40)
from auth.users u
on conflict (id) do nothing;
update public.profiles set role = 'admin'
where id = (select id from public.profiles order by created_at limit 1)
  and not exists (select 1 from public.profiles where role = 'admin');

-- "Just me" spaces and players for everyone who was here before this version.
do $$
begin
  perform public.he_ensure_personal(p.id) from public.profiles p;
  insert into public.group_players (group_id, user_id, joined_at, settled_through)
  select m.group_id, m.user_id, m.joined_at, public.he_first_day(m.joined_at) - 1
    from public.group_members m
  on conflict do nothing;
end $$;

-- One-time: skips, workouts and eliminations used to be shared by all your groups. Move them into
-- one home: the group you joined first, or "Just me". Runs while profiles still has the old columns.
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'profiles' and column_name = 'banked_skips') then
    create or replace function public.he_home_group(p_user uuid)
    returns uuid language sql stable set search_path = ''
    as 'select m.group_id from public.group_members m join public.groups g on g.id = m.group_id
         where m.user_id = p_user
         order by (g.personal_of is not null), m.joined_at, m.group_id limit 1';
    alter table public.skip_transactions disable trigger skip_transactions_append_only;
    -- Keeps updated_at as it was: open apps ask for "changed since", and would fetch every row again.
    alter table public.daily_logs disable trigger daily_logs_defaults;
    update public.monthly_wallets   set group_id = public.he_home_group(user_id) where group_id is null;
    update public.daily_logs        set group_id = public.he_home_group(user_id) where group_id is null;
    update public.skip_transactions set group_id = public.he_home_group(user_id) where group_id is null;
    update public.rescue_requests   set group_id = public.he_home_group(target_user_id) where group_id is null;
    alter table public.daily_logs enable trigger daily_logs_defaults;
    alter table public.skip_transactions enable trigger skip_transactions_append_only;
    update public.group_players gp
       set status = p.status, eliminated_date = p.eliminated_date, eliminated_reason = p.eliminated_reason,
           banked_skips = p.banked_skips, joined_at = least(p.created_at, gp.joined_at)
      from public.profiles p
     where p.id = gp.user_id and gp.group_id = public.he_home_group(p.id);
    drop function public.he_home_group(uuid);
    alter table public.profiles drop column status, drop column eliminated_date,
                                drop column eliminated_reason, drop column banked_skips;
  end if;
end $$;

-- From here on every row has its group (no-ops once done).
alter table public.monthly_wallets   alter column group_id set not null;
alter table public.daily_logs        alter column group_id set not null;
alter table public.skip_transactions alter column group_id set not null;
alter table public.rescue_requests   alter column group_id set not null;
do $$
begin
  if (select array_length(c.conkey, 1) from pg_constraint c
       where c.conrelid = 'public.monthly_wallets'::regclass and c.contype = 'p') = 2 then
    alter table public.monthly_wallets drop constraint monthly_wallets_pkey;
    alter table public.monthly_wallets add primary key (group_id, user_id, year_month);
  end if;
  if (select array_length(c.conkey, 1) from pg_constraint c
       where c.conrelid = 'public.daily_logs'::regclass and c.contype = 'p') = 2 then
    alter table public.daily_logs drop constraint daily_logs_pkey;
    alter table public.daily_logs add primary key (group_id, user_id, log_date);
  end if;
  -- A deleted group used to leave its rescues behind; now they go with it.
  if exists (select 1 from pg_constraint c
              where c.conrelid = 'public.rescue_requests'::regclass
                and c.conname = 'rescue_requests_group_id_fkey' and c.confdeltype <> 'c') then
    alter table public.rescue_requests drop constraint rescue_requests_group_id_fkey;
    alter table public.rescue_requests add constraint rescue_requests_group_id_fkey
      foreign key (group_id) references public.groups (id) on delete cascade;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Membership & date gates (used by RLS and RPCs)
-- -----------------------------------------------------------------------------
create or replace function public.he_is_member()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles where id = (select auth.uid())) $$;

-- Group checks for RLS. SECURITY DEFINER so they read group_members without triggering its own
-- policy again (which would recurse forever).
create or replace function public.he_is_group_member(p_group_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.group_members m
                  where m.group_id = p_group_id and m.user_id = (select auth.uid()))
$$;

-- All your groups ("Just me" included). RLS on the big tables compares against this list, which
-- is worked out once per query instead of once per row.
create or replace function public.he_my_groups()
returns setof uuid language sql stable security definer set search_path = ''
as $$ select m.group_id from public.group_members m where m.user_id = (select auth.uid()) $$;

-- True for yourself and for anyone you share at least one group with.
create or replace function public.he_shares_group(p_other_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(p_other_user_id = (select auth.uid()), false)
      or exists (select 1 from public.group_members mine
                   join public.group_members theirs on theirs.group_id = mine.group_id
                  where mine.user_id = (select auth.uid()) and theirs.user_id = p_other_user_id)
$$;

-- Everyone you share a group with, and yourself.
create or replace function public.he_my_mates()
returns setof uuid language sql stable security definer set search_path = ''
as $$
  select distinct theirs.user_id from public.group_members mine
    join public.group_members theirs on theirs.group_id = mine.group_id
   where mine.user_id = (select auth.uid())
$$;

-- Doing something about a day (finishing, helping, its video): from midnight on its date until 4:00 AM the next morning, so
-- between the two times two days are open. Twin of isOpenDay.
create or replace function public.he_can_log_date(p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_date between public.he_today() and (now() at time zone 'Asia/Manila')::date
     and p_date between date '2027-01-01' and date '2027-12-31'
$$;

-- Planning: that day or any later one, also before the challenge starts.
create or replace function public.he_can_plan_date(p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$ select p_date >= public.he_today() and p_date between date '2027-01-01' and date '2027-12-31' $$;

-- -----------------------------------------------------------------------------
-- 6. Row Level Security — you read what happened in your own groups and nothing
--    from anyone's other groups; every write goes through the SECURITY DEFINER
--    RPCs below (auth.uid() + FOR UPDATE row locks).
-- -----------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.monthly_wallets   enable row level security;
alter table public.daily_logs        enable row level security;
alter table public.rescue_requests   enable row level security;
alter table public.skip_transactions enable row level security;
alter table public.app_config        enable row level security;
alter table public.groups            enable row level security;
alter table public.group_members     enable row level security;
alter table public.group_players     enable row level security;
alter table public.notifications     enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_log           enable row level security;
alter table public.email_log          enable row level security;
alter table public.email_state        enable row level security;

-- No policies either: only the functions touch these.
revoke all on public.push_subscriptions, public.push_log, public.email_log, public.email_state from anon, authenticated;

-- Table-level revokes also drop any column grants left by earlier versions.
revoke all on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
              public.skip_transactions, public.app_config,
              public.groups, public.group_members, public.group_players, public.notifications from anon;
revoke insert, update, delete, truncate, references, trigger
  on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
     public.skip_transactions, public.app_config,
     public.groups, public.group_members, public.group_players, public.notifications from authenticated;
grant select on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
                public.skip_transactions, public.app_config,
                public.groups, public.group_members, public.group_players, public.notifications to authenticated;

-- Direct-write policies of earlier versions (replaced by update_profile / log_workout / confirm_thank_you).
drop policy if exists "update own display info" on public.profiles;
drop policy if exists "insert own draft" on public.daily_logs;
drop policy if exists "update own draft" on public.daily_logs;
drop policy if exists "saved friend confirms stories" on public.rescue_requests;

-- Read-everything policies from before groups existed. Policies are OR-ed together, so these must go.
drop policy if exists "members read profiles" on public.profiles;
drop policy if exists "members read wallets" on public.monthly_wallets;
drop policy if exists "members read logs" on public.daily_logs;
drop policy if exists "members read rescues" on public.rescue_requests;
drop policy if exists "members read ledger" on public.skip_transactions;
-- … and those that showed a friend's whole history, whichever group it came from.
drop policy if exists "group mates read wallets" on public.monthly_wallets;
drop policy if exists "group mates read logs" on public.daily_logs;
drop policy if exists "group mates read ledger" on public.skip_transactions;

-- No lookup by name or invite code: joining goes through join_group_by_code.
drop policy if exists "group members read group" on public.groups;
create policy "group members read group" on public.groups
  for select to authenticated using (public.he_is_group_member(id));

drop policy if exists "group members read members" on public.group_members;
create policy "group members read members" on public.group_members
  for select to authenticated using (public.he_is_group_member(group_id));

drop policy if exists "group mates read profiles" on public.profiles;
create policy "group mates read profiles" on public.profiles
  for select to authenticated using (public.he_shares_group(id));

drop policy if exists "group members read players" on public.group_players;
create policy "group members read players" on public.group_players
  for select to authenticated using (group_id in (select public.he_my_groups()));

drop policy if exists "group members read wallets" on public.monthly_wallets;
create policy "group members read wallets" on public.monthly_wallets
  for select to authenticated using (group_id in (select public.he_my_groups()));

drop policy if exists "group members read logs" on public.daily_logs;
create policy "group members read logs" on public.daily_logs
  for select to authenticated using (group_id in (select public.he_my_groups()));

drop policy if exists "group members read rescues" on public.rescue_requests;
create policy "group members read rescues" on public.rescue_requests
  for select to authenticated using (group_id in (select public.he_my_groups()) or target_user_id in (select public.he_my_mates()));

drop policy if exists "group members read ledger" on public.skip_transactions;
create policy "group members read ledger" on public.skip_transactions
  for select to authenticated using (group_id in (select public.he_my_groups()));

-- Nobody else's bell, and nothing more from a group you have left, except what is about yourself.
drop policy if exists "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid())
    and (group_id in (select public.he_my_groups()) or actor_id is null or actor_id = (select auth.uid())));

drop policy if exists "members read config" on public.app_config;
create policy "members read config" on public.app_config
  for select to authenticated using (public.he_is_member());

-- -----------------------------------------------------------------------------
-- 7. Internal helpers (NOT callable by clients — see grants in section 10)
-- -----------------------------------------------------------------------------
-- Who is asking. Every function below starts here, and so does closing the days that are over: whoever comes first
-- after 4:00 AM does it for everyone. They run one at a time, because one game is kept in several groups at once (he_mirror) and
-- friends change each other's: that way two of them can't get in each other's way, or both take the last save of a month.
create or replace function public.he_me()
returns public.profiles language plpgsql security definer set search_path = ''
as $$
declare v public.profiles;
begin
  select * into v from public.profiles where id = (select auth.uid());
  if not found then raise exception 'Not signed in (or profile missing)' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('harder-everyday:close-days'));
  perform public.he_catch_up();
  return v;
end $$;

create or replace function public.he_in_group(p_group_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.group_members m where m.group_id = p_group_id and m.user_id = p_user_id)
$$;

create or replace function public.he_is_personal(p_group_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.groups g where g.id = p_group_id and g.personal_of is not null) $$;

-- Real friend groups someone is in ("Just me" doesn't count).
create or replace function public.he_group_count(p_user uuid)
returns int language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.group_members m join public.groups g on g.id = m.group_id
   where m.user_id = p_user and g.personal_of is null
$$;

-- Does this game count right now? Yes for current members; "Just me" rests while its owner is in a
-- real group.
create or replace function public.he_in_play(p_group_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.he_in_group(p_group_id, p_user_id)
     and (not public.he_is_personal(p_group_id) or public.he_group_count(p_user_id) = 0)
$$;

-- ---- One game, shown in all of someone's groups -------------------------------
-- The other groups that show the same game as this one does. None for "Just me", nor for a group they have left.
create or replace function public.he_other_groups(p_group uuid, p_user uuid)
returns setof uuid language sql stable security definer set search_path = ''
as $$
  select m.group_id from public.group_members m join public.groups g on g.id = m.group_id
   where m.user_id = p_user and m.group_id <> p_group and g.personal_of is null
     and public.he_in_group(p_group, p_user) and not public.he_is_personal(p_group)
$$;

-- The groups someone is still in, the oldest one first: what they do counts in all of them. One they are out of isn't among them.
-- For "Just me", or a group they have left: only that one.
create or replace function public.he_playing(p_group uuid, p_user uuid)
returns setof uuid language sql stable security definer set search_path = ''
as $$
  select p.group_id from public.group_players p join public.groups g on g.id = p.group_id
   where p.user_id = p_user and p.status <> 'ELIMINATED'
     and (p.group_id = p_group or p.group_id in (select public.he_other_groups(p_group, p_user)))
   order by g.created_at, g.id
$$;

-- Did a friend save that day for them in this group? Only friends in the same group can, so each group has its own answer.
create or replace function public.he_saved_in(p_group uuid, p_user uuid, p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.rescue_requests r
                  where r.target_user_id = p_user and r.request_date = p_date and r.status = 'COMPLETED' and p_group = any(r.group_ids))
$$;

-- Does this group still count on a workout or a skip for that day? Not if a friend saved it there, nor for a day from before they
-- were in it.
create or replace function public.he_needs(p_group uuid, p_user uuid, p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select not public.he_saved_in(p_group, p_user, p_date)
     and exists (select 1 from public.group_players p where p.group_id = p_group and p.user_id = p_user and p.counts_from <= p_date)
$$;

-- The missed days someone still has to sort out in a group, oldest first. Null if there are none. Twin of owedIn in src/lib/selectors.ts.
create or replace function public.he_owed(p_group uuid, p_user uuid)
returns date[] language sql stable security definer set search_path = ''
as $$
  select array_agg(l.log_date order by l.log_date)
    from public.group_players p join public.daily_logs l on l.group_id = p.group_id and l.user_id = p.user_id
   where p.group_id = p_group and p.user_id = p_user and p.status in ('GRACE', 'LAST_CHANCE')
     and l.status = 'MISSED' and l.log_date >= p.counts_from
$$;

-- The group to go by for one of someone's days: one they are still in that needs something for it, p_group if that will do. What
-- changes there changes in the others (he_mirror). Null when they are out of all of them.
create or replace function public.he_lead(p_group uuid, p_user uuid, p_date date default null)
returns uuid language sql stable security definer set search_path = ''
as $$
  select x.id from (select g as id, row_number() over () as i from public.he_playing(p_group, p_user) g) x
   order by p_date is null or public.he_needs(x.id, p_user, p_date) desc, public.he_saved_in(x.id, p_user, p_date) desc,
            coalesce(p_date = any(public.he_owed(x.id, p_user)), false) desc, x.id = p_group desc, x.i
   limit 1
$$;

-- What changes in someone's game in one of their groups changes in the others too: workouts, rests, plans, comments and skips. What
-- stays apart is a day that a friend saved, which counts only in the groups of that friend, and with that whether they are in or
-- out (group_players.status). (A new group_players row doesn't come along either: that is someone joining, and he_enter_group brings
-- their game there.) So does video_posted: every group has its own chat.
create or replace function public.he_mirror()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_to    uuid[];
  x       uuid;
  v_saved boolean; -- a friend saved it in x: that stands, unless they work out after all
  v_apart boolean; -- a friend saved it here, which says nothing about x
begin
  if current_setting('he.mirroring', true) = 'on' then return null; end if; -- written by this very function
  v_to := array(select public.he_other_groups(new.group_id, new.user_id));
  if cardinality(v_to) = 0 then return null; end if;
  perform set_config('he.mirroring', 'on', true);
  if tg_table_name = 'group_players' then
    update public.group_players p set banked_skips = new.banked_skips, settled_through = new.settled_through
     where p.user_id = new.user_id and p.group_id = any(v_to);
  elsif tg_table_name = 'monthly_wallets' then
    insert into public.monthly_wallets (group_id, user_id, year_month, expiring_skips_left, banked_granted, grace_used, rescues_given)
    select g, new.user_id, new.year_month, new.expiring_skips_left, new.banked_granted, new.grace_used, new.rescues_given
      from unnest(v_to) g
    on conflict (group_id, user_id, year_month) do update
       set expiring_skips_left = excluded.expiring_skips_left, banked_granted = excluded.banked_granted, grace_used = excluded.grace_used,
           rescues_given = excluded.rescues_given;
  elsif tg_table_name = 'skip_transactions' then
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, source_date, ref_id)
    select g, new.user_id, new.log_date, new.bucket, new.delta, new.reason, new.source_date, new.ref_id from unnest(v_to) g;
  else
    foreach x in array v_to loop
      v_saved := new.status not in ('CLEARED', 'SPECIAL_CLEARED') and public.he_saved_in(x, new.user_id, new.log_date);
      v_apart := new.status = 'SAVED' and not v_saved;
      insert into public.daily_logs (group_id, user_id, log_date, day_type) values (x, new.user_id, new.log_date, new.day_type) on conflict do nothing;
      update public.daily_logs l
         set day_type = new.day_type, skip_planned = new.skip_planned, pullups = new.pullups, pushups = new.pushups, squats = new.squats,
             distance_km = new.distance_km, plank_seconds = new.plank_seconds, jumps = new.jumps, note = new.note, comment = new.comment,
             rescue_carry_units = new.rescue_carry_units, grace_note = new.grace_note, save_asked_at = new.save_asked_at, pulled_for = new.pulled_for,
             mode = case when v_saved then 'REGULAR' when v_apart then l.mode else new.mode end,
             status = case when v_saved then 'SAVED' when v_apart then l.status else new.status end,
             resolved_via = case when v_saved then 'rescue' when v_apart then l.resolved_via else new.resolved_via end,
             expiring_skips_used = case when v_saved then 0 when v_apart then l.expiring_skips_used else new.expiring_skips_used end,
             banked_skips_used = case when v_saved then 0 when v_apart then l.banked_skips_used else new.banked_skips_used end,
             finished_at = case when v_saved then coalesce(l.finished_at, now()) when v_apart then l.finished_at else new.finished_at end
       where l.group_id = x and l.user_id = new.user_id and l.log_date = new.log_date;
    end loop;
  end if;
  perform set_config('he.mirroring', 'off', true);
  return null;
end $$;

-- Where someone's game is: a group they are in, and not out of if there is one, else the one they left last. Null for whoever was
-- never in one.
create or replace function public.he_game_home(p_user uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select p.group_id from public.group_players p join public.groups g on g.id = p.group_id
   where p.user_id = p_user and g.personal_of is null
   order by public.he_in_group(p.group_id, p_user) desc, case when public.he_in_group(p.group_id, p_user) then p.status = 'ELIMINATED' end,
            p.left_at desc nulls last, p.settled_through desc, p.joined_at, p.group_id limit 1
$$;

-- Make someone's workouts and skips in p_to those they have in p_from (and the groups that go with it). Whether they are in or out
-- of p_to stays as it is. A day that only friends from elsewhere saved isn't saved here: it is a missed one, if it counts here.
create or replace function public.he_sync_game(p_from uuid, p_to uuid, p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform set_config('he.mirroring', 'on', true);
  update public.group_players t
     set banked_skips = s.banked_skips, settled_through = s.settled_through, joined_at = s.joined_at
    from public.group_players s
   where t.group_id = p_to and t.user_id = p_user and s.group_id = p_from and s.user_id = p_user;
  delete from public.monthly_wallets t where t.group_id = p_to and t.user_id = p_user;
  insert into public.monthly_wallets (group_id, user_id, year_month, expiring_skips_left, banked_granted, grace_used, rescues_received, rescues_given)
  select p_to, p_user, s.year_month, s.expiring_skips_left, s.banked_granted, s.grace_used,
         (select count(distinct r.request_date) from public.rescue_requests r
           where r.target_user_id = p_user and r.status = 'COMPLETED' and p_to = any(r.group_ids) and to_char(r.request_date, 'YYYY-MM') = s.year_month),
         s.rescues_given
    from public.monthly_wallets s where s.group_id = p_from and s.user_id = p_user;
  delete from public.daily_logs t where t.group_id = p_to and t.user_id = p_user;
  insert into public.daily_logs (group_id, user_id, log_date, day_type, mode, status, skip_planned, pullups, pushups, squats, distance_km,
    plank_seconds, jumps, note, comment, expiring_skips_used, banked_skips_used, rescue_carry_units, resolved_via, grace_note, save_asked_at,
    pulled_for, finished_at)
  select p_to, p_user, s.log_date, s.day_type, case when s.now_is = 'SAVED' then 'REGULAR' else s.mode end, s.now_is, s.skip_planned, s.pullups,
         s.pushups, s.squats, s.distance_km, s.plank_seconds, s.jumps, s.note, s.comment,
         case when s.now_is = s.status then s.expiring_skips_used else 0 end, case when s.now_is = s.status then s.banked_skips_used else 0 end,
         s.rescue_carry_units, case when s.now_is = s.status then s.resolved_via when s.now_is = 'SAVED' then 'rescue' end,
         s.grace_note, s.save_asked_at, s.pulled_for, case when s.now_is in (s.status, 'SAVED') then coalesce(s.finished_at, now()) end
    from (
      select distinct on (x.log_date) x.*,
             case when x.status in ('CLEARED', 'SPECIAL_CLEARED') then x.status
                  when public.he_saved_in(p_to, p_user, x.log_date) then 'SAVED'
                  when x.status not in ('SAVED', 'PENDING') or x.log_date < t.counts_from then x.status
                  when x.log_date < least(public.he_today(), t.settled_through + 1) then 'MISSED' else 'PENDING' end as now_is
        from public.daily_logs x
        join public.group_players p on p.group_id = x.group_id and p.user_id = p_user
        join public.group_players t on t.group_id = p_to and t.user_id = p_user
       where x.user_id = p_user and x.group_id <> p_to
         and (x.group_id = p_from or x.group_id in (select public.he_other_groups(p_from, p_user)))
       order by x.log_date, p.status = 'ELIMINATED', x.status = 'SAVED', x.group_id = p_from desc, x.group_id) s;
  update public.daily_logs set finished_at = null where group_id = p_to and user_id = p_user and status in ('PENDING', 'MISSED') and finished_at is not null;
  -- The ledger only ever grows. What p_to has of it is from when it was one of their groups, so p_from has all of that too. Unless they left p_to
  -- when each group still was a game of its own: then that one is replaced.
  if exists (
    select s.log_date, s.bucket, s.delta, s.reason, s.source_date, s.ref_id from public.skip_transactions s where s.group_id = p_to and s.user_id = p_user
    except all
    select s.log_date, s.bucket, s.delta, s.reason, s.source_date, s.ref_id from public.skip_transactions s where s.group_id = p_from and s.user_id = p_user
  ) then
    delete from public.skip_transactions s where s.group_id = p_to and s.user_id = p_user;
  end if;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, source_date, ref_id)
  select p_to, p_user, x.* from (
    select s.log_date, s.bucket, s.delta, s.reason, s.source_date, s.ref_id from public.skip_transactions s where s.group_id = p_from and s.user_id = p_user
    except all
    select s.log_date, s.bucket, s.delta, s.reason, s.source_date, s.ref_id from public.skip_transactions s where s.group_id = p_to and s.user_id = p_user) x;
  perform set_config('he.mirroring', 'off', true);
end $$;

-- They are back in a group they were in before, with their days as they are now. What they still owed when they left, or missed since
-- with nobody of this group to save it, isn't forgiven: it goes by the cutoff they have elsewhere, else the one they had here, else
-- the usual 3 full days. If that is over, they are out of it.
create or replace function public.he_come_back(p_group uuid, p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  p      public.group_players;
  o      public.group_players; -- the same person in another group, with days to sort out
  v_owed date[];
begin
  select * into p from public.group_players where group_id = p_group and user_id = p_user for update;
  if p.status = 'ELIMINATED' then return; end if;
  select array_agg(l.log_date order by l.log_date) into v_owed from public.daily_logs l
   where l.group_id = p_group and l.user_id = p_user and l.status = 'MISSED' and l.log_date >= p.counts_from;
  if v_owed is null then
    update public.group_players set status = 'ACTIVE', grace_start_date = null, grace_deadline_date = null, grace_month = null
     where group_id = p_group and user_id = p_user and status <> 'ACTIVE';
    return;
  end if;
  select q.* into o from public.group_players q
   where q.user_id = p_user and q.group_id <> p_group and q.group_id in (select public.he_playing(p_group, p_user)) and q.status in ('GRACE', 'LAST_CHANCE')
   order by q.grace_deadline_date limit 1;
  if o.group_id is null and p.status in ('GRACE', 'LAST_CHANCE') then o := p; end if;
  if o.group_id is null then
    o.status := 'GRACE';
    o.grace_deadline_date := public.he_late_until(v_owed[1]);
    o.grace_month := to_char(v_owed[1], 'YYYY-MM');
  end if;
  if o.grace_deadline_date <= public.he_today() then
    perform public.he_eliminate(p_group, p_user, public.he_today(), now(),
      format('Missed %s while away, and nobody here saved it — owes libre food 🍕', public.he_day_list(v_owed)));
    perform public.he_tell_out(p_user, array[p_group], public.he_today());
    return;
  end if;
  update public.group_players
     set status = o.status, grace_start_date = v_owed[1] + 1, grace_deadline_date = o.grace_deadline_date, grace_month = o.grace_month
   where group_id = p_group and user_id = p_user;
end $$;

-- They have just joined (or made) p_group. p_home is he_game_home from before that: their workouts and skips come along. A group
-- they are new to only counts from today on, also for whoever is out of another one. One they come back to picks up where they left
-- off (he_come_back): if they were in no group meanwhile, the days since are caught up on (he_settle_player), which can mean they
-- are out. A workout they did in "Just me" today comes along as well.
create or replace function public.he_enter_group(p_group uuid, p_user uuid, p_home uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_stopped boolean := p_home <> p_group and exists (
  select 1 from public.group_players p where p.group_id = p_home and p.user_id = p_user and p.status = 'ELIMINATED');
begin
  -- What this group still has of their game is from when they left it: that mustn't go to the others (he_mirror).
  perform set_config('he.mirroring', 'on', true);
  update public.group_players set left_at = null where group_id = p_group and user_id = p_user and left_at is not null;
  perform set_config('he.mirroring', 'off', true);
  if p_home <> p_group then
    perform public.he_sync_game(p_home, p_group, p_user);
    perform public.he_come_back(p_group, p_user);
  end if;
  -- Out of every group: their game stood still, so the days since then cost nothing.
  if v_stopped then
    update public.group_players set settled_through = greatest(settled_through, least(public.he_today() - 1, date '2027-12-31'))
     where group_id = p_group and user_id = p_user;
  end if;
  perform public.he_settle_player(p_group, p_user, true, public.he_today());
  if public.he_group_count(p_user) = 1 then
    perform public.he_bring_workout(p_user, (select mine.id from public.groups mine where mine.personal_of = p_user));
  end if;
end $$;

-- The caller's own game, asked for in one of their groups. They are all one game, so it is told by the group to go by (he_lead): one
-- they are still in, and for p_date one that still needs something for that day. Functions go on with that one.
drop function if exists public.he_my_player(uuid);
create or replace function public.he_my_player(p_group_id uuid, p_date date default null)
returns public.group_players language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v    public.group_players;
begin
  perform public.he_me();
  if p_group_id is null or not public.he_in_group(p_group_id, v_me) then
    raise exception 'You are not in this group';
  end if;
  select * into v from public.group_players
   where group_id = coalesce(public.he_lead(p_group_id, v_me, p_date), p_group_id) and user_id = v_me;
  return v;
end $$;

-- Still in the game: a missed day to sort out doesn't stop anyone from playing on.
create or replace function public.he_require_active(p public.group_players)
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if p.status = 'ELIMINATED' then
    raise exception '% is eliminated (owes libre food 🍕)', (select display_name from public.profiles where id = p.user_id);
  end if;
end $$;

-- Everyone in a group: who to tell about who is in it.
create or replace function public.he_members(p_group uuid)
returns uuid[] language sql stable security definer set search_path = ''
as $$ select array_agg(m.user_id) from public.group_members m where m.group_id = p_group $$;

-- Everyone who shares a group with someone, once each: who to tell about what they do. With themself, or without.
create or replace function public.he_mates(p_user uuid, p_self boolean)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select array_agg(distinct theirs.user_id) from public.group_members mine
    join public.group_members theirs on theirs.group_id = mine.group_id
   where mine.user_id = p_user and (p_self or theirs.user_id <> p_user)
$$;

-- A group two people are both in, the oldest one; for one person: one of their own ("Just me" if that is all there is).
create or replace function public.he_shared_group(p_one uuid, p_other uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select g.id from public.groups g
    join public.group_members a on a.group_id = g.id and a.user_id = p_one
    join public.group_members b on b.group_id = g.id and b.user_id = p_other
   order by g.personal_of is not null, g.created_at, g.id limit 1
$$;

-- "Barkada, Gym Bros and Family". Null for none. Twin of nameList in src/lib/notifications.ts.
create or replace function public.he_names(p_groups uuid[])
returns text language sql stable security definer set search_path = ''
as $$
  with g as (
    select gr.name, row_number() over (order by gr.created_at, gr.id) as i, count(*) over () as n
      from public.groups gr where gr.id = any(p_groups) and gr.personal_of is null)
  select string_agg(case when g.i = 1 then '' when g.i = g.n then ' and ' else ', ' end || g.name, '' order by g.i) from g
$$;

-- The same for the groups someone is in. Null for "Just me" alone.
drop function if exists public.he_group_names(uuid, uuid);
create or replace function public.he_group_names(p_user uuid)
returns text language sql stable security definer set search_path = ''
as $$ select public.he_names(array(select m.group_id from public.group_members m where m.user_id = p_user)) $$;

-- Ring the bell of each person in p_to (nulls and repeats are fine). p_actor is who it is about. Without a p_group it is one that
-- the two share. p_groups: the groups it counts for, if that isn't all they share. Everyone is told about those they are in.
drop function if exists public.he_notify(text, uuid, uuid, uuid[], date, uuid, jsonb);
create or replace function public.he_notify(
  p_kind text, p_group uuid, p_actor uuid, p_to uuid[], p_date date, p_request uuid default null, p_detail jsonb default null,
  p_groups uuid[] default null)
returns void language sql security definer set search_path = ''
as $$
  insert into public.notifications (kind, group_id, actor_id, user_id, log_date, request_id, detail)
  select p_kind, x.in_group, p_actor, x.who, p_date, p_request,
         case when p_groups is null then p_detail else coalesce(p_detail, '{}') || jsonb_build_object('groups', to_jsonb(x.theirs)) end
    from (select w.who, w.theirs, coalesce(p_group, w.theirs[1], public.he_shared_group(p_actor, w.who)) as in_group
            from (select who, array(select g from unnest(p_groups) with ordinality u (g, i) where public.he_in_group(g, who) order by i) as theirs
                    from (select distinct who from unnest(p_to) who where who is not null) d) w) x
   where x.in_group is not null
$$;

-- They are out of one group. Whoever calls this tells the others (he_tell_out).
create or replace function public.he_eliminate(p_group uuid, p_user uuid, p_date date, p_at timestamptz, p_reason text)
returns void language sql security definer set search_path = ''
as $$
  update public.group_players
     set status = 'ELIMINATED', eliminated_date = p_date, eliminated_at = p_at, eliminated_reason = p_reason,
         grace_start_date = null, grace_deadline_date = null, grace_month = null
   where group_id = p_group and user_id = p_user and status <> 'ELIMINATED'
$$;

-- They are out of these groups: everyone there is told once, and help they promised or were promised there is off.
create or replace function public.he_tell_out(p_user uuid, p_groups uuid[], p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.he_notify('ELIMINATED', null, p_user, array(select m.user_id from public.group_members m where m.group_id = any(p_groups)),
    p_date, null, null, p_groups);
  perform public.he_exit_rescues(p_user, p_groups);
end $$;

-- Helping someone that day, or offering to. They have to work out themselves then: no
-- rest day and no Special Event, until they step out (cancel_rescue).
create or replace function public.he_is_helping(p_user uuid, p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.rescue_requests r
                  where r.savior_1_id = p_user and r.request_date = p_date and r.status = 'OPEN')
$$;

-- What keeps someone from helping a friend that day, or null if nothing does. Helping means doing your own
-- workout that day too, the Regular one.
create or replace function public.he_why_not_free(p_group uuid, p_user uuid, p_date date)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare v_log public.daily_logs;
begin
  select * into v_log from public.daily_logs where group_id = p_group and user_id = p_user and log_date = p_date;
  return case
    when v_log.status in ('SKIPPED', 'SAVED', 'MISSED') then 'You must do your own workout that day to help a friend'
    when v_log.status = 'PENDING' and v_log.skip_planned then 'You have a rest day then. Cancel it before you help a friend'
    when v_log.mode = 'SPECIAL_EVENT' then 'You''re on the Special Event that day — helping uses the Regular workout'
    when exists (select 1 from public.rescue_requests q
                  where q.target_user_id = p_user and q.request_date = p_date
                    and q.status = 'OPEN' and q.accepted_at is not null)
      then 'You''re getting help that day yourself. Cancel that first'
  end;
end $$;

-- The load a helper has promised in rescues that are still OPEN that day (see he_load_units). An offer the
-- friend hasn't accepted yet takes up no room.
create or replace function public.he_reserved_units(p_user uuid, p_date date, p_exclude uuid)
returns int language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(r.savior_1_share_units), 0)::int
    from public.rescue_requests r
   where r.savior_1_id = p_user and r.request_date = p_date and r.status = 'OPEN' and r.accepted_at is not null
     and r.id is distinct from p_exclude
$$;

-- How often friends saved someone in this group in the month p_date is in: on the day itself and the day after. Help that both have
-- agreed on counts from then on. p_except: leave this request out. Twin of savesIn in src/lib/selectors.ts.
drop function if exists public.he_saves(uuid, date, boolean, uuid);
create or replace function public.he_times_saved(p_group uuid, p_user uuid, p_date date, p_except uuid default null)
returns int language sql stable security definer set search_path = ''
as $$
  select count(distinct r.request_date)::int from public.rescue_requests r
   where r.target_user_id = p_user and p_group = any(r.group_ids)
     and to_char(r.request_date, 'YYYY-MM') = to_char(p_date, 'YYYY-MM') and r.id is distinct from p_except
     and (r.status = 'COMPLETED' or r.status = 'OPEN' and r.accepted_at is not null and r.savior_1_id is not null)
$$;

-- And how often they did a friend's day that month, in all their groups together: one workout is one time, however many groups it counts in.
create or replace function public.he_times_given(p_user uuid, p_date date, p_except uuid default null)
returns int language sql stable security definer set search_path = ''
as $$
  select count(distinct (r.target_user_id, r.request_date))::int from public.rescue_requests r
   where p_user in (r.savior_1_id, r.savior_2_id)
     and to_char(r.request_date, 'YYYY-MM') = to_char(p_date, 'YYYY-MM') and r.id is distinct from p_except
     and (r.status = 'COMPLETED' or r.status = 'OPEN' and r.accepted_at is not null and r.savior_1_id is not null)
$$;

-- Where a friend's help for that day would count, the oldest group first: those the two are both still in, where the day isn't saved
-- yet, nobody else is on it, and the month has a save left. p_helper null: where anyone could still help. p_late: a day that was
-- missed already. p_except: leave this request out. Twin of helpGroups in src/lib/selectors.ts.
create or replace function public.he_help_groups(p_group uuid, p_target uuid, p_helper uuid, p_date date, p_late boolean, p_except uuid default null)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(x.g order by x.i), '{}')
    from (select g, row_number() over () as i from public.he_playing(p_group, p_target) g) x
   where (p_helper is null or x.g in (select public.he_playing(p_group, p_helper)))
     and case when p_late then coalesce(p_date = any(public.he_owed(x.g, p_target)), false) else public.he_needs(x.g, p_target, p_date) end
     and not exists (select 1 from public.rescue_requests q
                      where q.target_user_id = p_target and q.request_date = p_date and q.status = 'OPEN' and q.savior_1_id is not null
                        and q.id is distinct from p_except and x.g = any(q.group_ids))
     and public.he_times_saved(x.g, p_target, p_date, p_except) < public.he_max_rescues()
$$;

-- The same, or an error that says why it would count nowhere.
drop function if exists public.he_require_saves(uuid, uuid, date, uuid);
create or replace function public.he_require_help(p_group uuid, p_target uuid, p_helper uuid, p_date date, p_late boolean, p_except uuid default null)
returns uuid[] language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me     uuid := (select auth.uid());
  v_name   text := (select display_name from public.profiles where id = p_target);
  v_month  text := to_char(p_date, 'FMMonth') || ' is used up (help that is planned counts too)';
  v_groups uuid[] := public.he_help_groups(p_group, p_target, p_helper, p_date, p_late, p_except);
  v_both   uuid[] := array(select g from public.he_playing(p_group, p_target) g
                            where p_helper is null or g in (select public.he_playing(p_group, p_helper)));
begin
  if public.he_times_given(p_helper, p_date, p_except) >= public.he_max_rescues() then
    raise exception '% % times a month, and %', case when p_helper = v_me then 'You can only save a friend'
      else (select display_name from public.profiles where id = p_helper) || ' can only save a friend' end, public.he_max_rescues(), v_month;
  end if;
  if cardinality(v_groups) > 0 then return v_groups; end if;
  if cardinality(v_both) = 0 then raise exception 'You can only help a friend in a group you are both still in'; end if;
  if exists (select 1 from public.rescue_requests q
              where q.target_user_id = p_target and q.request_date = p_date and q.status = 'OPEN' and q.savior_1_id is not null
                and q.id is distinct from p_except and q.group_ids && v_both) then
    raise exception '%', case when p_target = v_me then 'Someone is helping you that day already' else 'Someone else is already helping ' || v_name || ' that day' end;
  end if;
  if exists (select 1 from unnest(v_both) g where public.he_times_saved(g, p_target, p_date, p_except) >= public.he_max_rescues()
                and case when p_late then p_date = any(public.he_owed(g, p_target)) else public.he_needs(g, p_target, p_date) end) then
    raise exception '% % times a month in each group, and %', case when p_target = v_me then 'Friends can only save you'
      else v_name || ' can only be saved' end, public.he_max_rescues(), v_month;
  end if;
  raise exception '%', case when p_target = v_me then 'You don''t need help that day any more' else v_name || ' doesn''t need saving for that day' end;
end $$;

-- Write how many of those are done on someone's wallet of that month, where everyone in their groups can see it. Whoever wasn't
-- in the game yet that month gets one without skips.
create or replace function public.he_count_saves(p_group uuid, p_user uuid, p_date date)
returns void language sql security definer set search_path = ''
as $$
  insert into public.monthly_wallets (group_id, user_id, year_month, expiring_skips_left, rescues_received, rescues_given)
  select p_group, p_user, to_char(p_date, 'YYYY-MM'), 0,
         count(distinct r.request_date) filter (where r.target_user_id = p_user and p_group = any(r.group_ids)),
         count(distinct (r.target_user_id, r.request_date)) filter (where r.target_user_id <> p_user)
    from public.rescue_requests r
   where r.status = 'COMPLETED' and to_char(r.request_date, 'YYYY-MM') = to_char(p_date, 'YYYY-MM')
     and p_user in (r.target_user_id, r.savior_1_id, r.savior_2_id)
  on conflict (group_id, user_id, year_month) do update
     set rescues_received = excluded.rescues_received, rescues_given = excluded.rescues_given
$$;

-- Reserved skips someone can use on a day. A month's skip counts from its 1st: one that is already there for a
-- later month doesn't yet. That happens when a month's last day is closed after the next one has begun, and
-- while testing jumps around in time. Twin of bankedOn in src/lib/harderEveryday.ts.
create or replace function public.he_banked_on(p_group uuid, p_user uuid, p_date date)
returns int language sql stable security definer set search_path = ''
as $$
  select greatest(0, p.banked_skips - (
           select count(*) from public.monthly_wallets w
            where w.group_id = p_group and w.user_id = p_user
              and w.banked_granted and w.year_month > to_char(p_date, 'YYYY-MM')))::int
    from public.group_players p where p.group_id = p_group and p.user_id = p_user
$$;

-- Spend a rest day: 3 on a Boss Day, else 1; expiring burns before reserved (mixing allowed). p_via: 'skip', or 'auto_skip'
-- for a day that closed unfinished.
create or replace function public.he_spend_skip(p_group uuid, p_user uuid, p_date date, p_via text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_log    public.daily_logs;
  v_cost   int := public.he_skip_cost(p_date);
  v_exp    int;
  v_bank   int;
  v_reason text := case when public.he_skip_cost(p_date) > 1 then 'SKIP_BOSS_DAY' else 'SKIP_DAY' end
                   || case when p_via = 'auto_skip' then '_AUTO' else '' end;
begin
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group, p_user, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = p_group and user_id = p_user and log_date = p_date for update;
  if v_log.status <> 'PENDING' then raise exception 'This day is already %', public.he_status_word(v_log.status); end if;
  select expiring_skips_left into v_exp from public.monthly_wallets
   where group_id = p_group and user_id = p_user and year_month = to_char(p_date, 'YYYY-MM') for update;
  perform 1 from public.group_players where group_id = p_group and user_id = p_user for update;
  v_exp := least(v_cost, coalesce(v_exp, 0)); -- no wallet: a month they were away for
  v_bank := v_cost - v_exp;
  if v_bank > public.he_banked_on(p_group, p_user, p_date) then
    raise exception '%', case when v_cost > 1 then format('Month-End Boss Day: resting costs %s skips', v_cost)
                              else 'No skips left' end;
  end if;
  update public.monthly_wallets set expiring_skips_left = expiring_skips_left - v_exp
   where group_id = p_group and user_id = p_user and year_month = to_char(p_date, 'YYYY-MM');
  update public.group_players set banked_skips = banked_skips - v_bank where group_id = p_group and user_id = p_user;
  update public.daily_logs
     set status = 'SKIPPED', resolved_via = p_via, expiring_skips_used = v_exp, banked_skips_used = v_bank, finished_at = now()
   where group_id = p_group and user_id = p_user and log_date = p_date;
  if v_exp > 0 then
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason) values (p_group, p_user, p_date, 'EXPIRING', -v_exp, v_reason);
  end if;
  if v_bank > 0 then
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason) values (p_group, p_user, p_date, 'BANKED', -v_bank, v_reason);
  end if;
  perform public.he_close_own_request(p_user, p_date);
  return jsonb_build_object('cost', v_cost, 'expiring_used', v_exp, 'banked_used', v_bank);
end $$;

-- They did the day themselves after all (or rested): nobody needs to carry it any more, in any group.
create or replace function public.he_close_own_request(p_user uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.rescue_requests;
begin
  for r in update public.rescue_requests set status = 'CANCELLED'
            where target_user_id = p_user and request_date = p_date and status = 'OPEN' returning * loop
    perform public.he_notify('HELP_CANCELLED', null, p_user, array[r.savior_1_id], p_date, r.id);
  end loop;
end $$;

-- What a bonus for a day has paid so far, less what undoing took back. Null if it was never paid at all.
create or replace function public.he_bonus_paid(p_group uuid, p_user uuid, p_date date, p_reason text)
returns int language sql stable security definer set search_path = ''
as $$
  select sum(t.delta)::int from public.skip_transactions t
   where t.group_id = p_group and t.user_id = p_user and t.log_date = p_date and t.reason = p_reason
$$;

-- Mark a log finished. Only a Special Event pays a bonus — finishing a Regular day earns
-- nothing extra by itself (see also Help a Friend and he_award_perfect_month):
--   SPECIAL_EVENT → SPECIAL_CLEARED, +3 reserved (once per player & day; undoing it takes them back, see undo_workout)
--   REGULAR       → CLEARED
-- Callers have validated the load and hold the row lock.
create or replace function public.he_finish_log(p_group uuid, p_user uuid, p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_log    public.daily_logs;
  v_status text := 'CLEARED';
  v_bonus  int := 0;
  v_paid   int; -- null: never yet
begin
  select * into v_log from public.daily_logs where group_id = p_group and user_id = p_user and log_date = p_date for update;
  if not found then raise exception 'Nothing logged for %', p_date; end if;
  if v_log.mode = 'SPECIAL_EVENT' then
    v_paid := public.he_bonus_paid(p_group, p_user, p_date, 'SPECIAL_EVENT_BONUS');
    if coalesce(v_paid, 0) = 0 then
      update public.group_players set banked_skips = banked_skips + 3 where group_id = p_group and user_id = p_user;
      insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
      values (p_group, p_user, p_date, 'BANKED', 3, 'SPECIAL_EVENT_BONUS');
      v_bonus := 3;
    end if;
    if v_paid is null then
      perform public.he_notify('SPECIAL_CLEARED', null, p_user, public.he_mates(p_user, false), p_date);
    end if;
    v_status := 'SPECIAL_CLEARED';
  end if;
  update public.daily_logs
     set status = v_status, resolved_via = 'normal', finished_at = coalesce(finished_at, now())
   where group_id = p_group and user_id = p_user and log_date = p_date;
  perform public.he_close_own_request(p_user, p_date);
  return jsonb_build_object('status', v_status, 'special_bonus', v_bonus);
end $$;

-- Perfect month: +1 reserved skip for someone who did all of its workouts themselves, logged late or not (so no rest, no skip,
-- no day a friend saved, and in the game since the 1st: never for the month they joined in, even if they did its 1st as an
-- extra). Called when its last day closes, and when a day of a closed month is logged late. Paid once, through the ledger: undoing
-- one of its workouts takes it back (undo_workout).
create or replace function public.he_award_perfect_month(p_group uuid, p_user uuid, p_last date)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_paid int := public.he_bonus_paid(p_group, p_user, p_last, 'PERFECT_MONTH'); -- null: never yet
begin
  if (select count(*) from public.daily_logs l
       where l.group_id = p_group and l.user_id = p_user
         and l.log_date between date_trunc('month', p_last::timestamp)::date and p_last
         and l.status in ('CLEARED', 'SPECIAL_CLEARED') and coalesce(l.resolved_via, 'normal') in ('normal', 'grace_self'))
       < public.he_days_in_month(p_last)
     or not exists (select 1 from public.group_players p
                     where p.group_id = p_group and p.user_id = p_user and public.he_full_month(p.joined_at, p_last))
     or v_paid > 0 then
    return;
  end if;
  update public.group_players set banked_skips = banked_skips + 1 where group_id = p_group and user_id = p_user;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
  values (p_group, p_user, p_last, 'BANKED', 1, 'PERFECT_MONTH');
  if v_paid is null then perform public.he_notify('PERFECT_MONTH', null, p_user, public.he_mates(p_user, true), p_last); end if;
end $$;

-- PICTURE/VIDEO OFF
-- -- Video month: +1 reserved skip for a group chat video of every day of the month p_date is in, whatever those days were: a
-- -- workout, a skip or a friend's help. In the game since the 1st, like for a perfect month, and one month can earn both. Called
-- -- when its last day has closed, and when a day of a closed month gets its video or is sorted out. Paid once, through the ledger.
-- -- Callers hold the lock on the player's row, so that the last two videos at once can't each miss the other.
-- create or replace function public.he_award_video_month(p_group uuid, p_user uuid, p_date date)
-- returns void language plpgsql security definer set search_path = ''
-- as $$
-- declare
--   v_first date := date_trunc('month', p_date::timestamp)::date;
--   v_last  date := v_first + public.he_days_in_month(p_date) - 1;
-- begin
--   if not exists (select 1 from public.group_players p
--                   where p.group_id = p_group and p.user_id = p_user
--                     and p.settled_through >= v_last and public.he_full_month(p.joined_at, v_last))
--      or public.he_is_personal(p_group)
--      or (select count(*) from public.daily_logs l
--           where l.group_id = p_group and l.user_id = p_user and l.log_date between v_first and v_last and l.video_posted
--             and l.status in ('CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'SAVED') and l.resolved_via is distinct from 'elsewhere')
--         < public.he_days_in_month(v_last)
--      or exists (select 1 from public.skip_transactions t
--                  where t.group_id = p_group and t.user_id = p_user and t.log_date = v_last and t.reason = 'VIDEO_MONTH') then
--     return;
--   end if;
--   update public.group_players set banked_skips = banked_skips + 1 where group_id = p_group and user_id = p_user;
--   insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
--   values (p_group, p_user, v_last, 'BANKED', 1, 'VIDEO_MONTH');
--   perform public.he_notify('VIDEO_MONTH', p_group, p_user, public.he_members(p_group), v_last);
-- end $$;

-- Copy a finished workout from "Just me" into a group, or the other way around: those are two games. Only
-- an unsettled day is filled in (a planned skip there is dropped).
-- Returns the new status, or null with no change when that day can't take it.
create or replace function public.he_copy_workout(p_user uuid, p_date date, p_from uuid, p_to uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_src  public.daily_logs;
  v_dst  public.daily_logs;
  v_mode text;
begin
  if p_to = p_from or not public.he_in_group(p_to, p_user)
     or not exists (select 1 from public.group_players
                     where group_id = p_to and user_id = p_user and status <> 'ELIMINATED') then return null; end if;
  select * into v_src from public.daily_logs where group_id = p_from and user_id = p_user and log_date = p_date;
  if not found or not public.he_worked_out(v_src) then return null; end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_to, p_user, p_date) on conflict do nothing;
  select * into v_dst from public.daily_logs where group_id = p_to and user_id = p_user and log_date = p_date for update;
  if v_dst.status <> 'PENDING' then return null; end if;
  -- A Special Event that isn't complete counts as the Regular workout.
  v_mode := case when public.he_load_done(v_src) then v_src.mode else 'REGULAR' end;
  -- Carrying a friend there needs the Regular workout.
  if v_mode = 'SPECIAL_EVENT' and public.he_is_helping(p_user, p_date) then return null; end if;
  update public.daily_logs
     set day_type = v_src.day_type, mode = v_mode, pullups = v_src.pullups, pushups = v_src.pushups, squats = v_src.squats,
         distance_km = v_src.distance_km, plank_seconds = v_src.plank_seconds, jumps = v_src.jumps,
         skip_planned = false
   where group_id = p_to and user_id = p_user and log_date = p_date;
  return public.he_finish_log(p_to, p_user, p_date) ->> 'status';
end $$;

-- Someone went from "Just me" to a group or back, and can't see the one they worked out in any more. The workouts of the days
-- that are open come along.
create or replace function public.he_bring_workout(p_user uuid, p_from uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.he_copy_workout(p_user, d.day, p_from, m.group_id)
     from public.group_members m, (values (public.he_today()), (public.he_today() + 1)) d (day)
    where m.user_id = p_user and public.he_can_log_date(d.day);
end $$;

-- Can this helper carry the load? Their own 1× has to be done, with it on top and whatever else they promised that day.
-- It has to be a REGULAR day. Locks it.
create or replace function public.he_require_carry(r public.rescue_requests, p_savior uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_group   uuid := coalesce(public.he_lead(r.group_id, p_savior, r.request_date), r.group_id);
  v_player  public.group_players;
  v_name    text;
  v_log     public.daily_logs;
  v_you     boolean := p_savior = (select auth.uid());
  v_missing int;
begin
  select display_name into v_name from public.profiles where id = p_savior;
  select * into v_player from public.group_players where group_id = v_group and user_id = p_savior;
  perform public.he_require_active(v_player);
  insert into public.daily_logs (group_id, user_id, log_date) values (v_group, p_savior, r.request_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = v_group and user_id = p_savior and log_date = r.request_date for update;
  if v_log.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception '%', case when v_you then 'You must do your own workout today to carry a friend'
                              else v_name || ' didn''t work out today' end;
  end if;
  if v_log.mode = 'SPECIAL_EVENT' then
    raise exception '%', case when v_you then 'You''re on the Special Event today — helping uses the Regular workout'
                              else v_name || ' is on the Special Event today' end;
  end if;
  -- Includes their own 1× if that isn't done yet.
  v_missing := public.he_mission_units(r.request_date, 'REGULAR')
             + public.he_load_units(v_log.rescue_carry_units + public.he_reserved_units(p_savior, r.request_date, r.id)
                                    + r.savior_1_share_units)
             - public.he_log_units(v_log);
  if v_missing > 0 then
    raise exception '% % more to carry this load',
      case when v_you then 'You need' else v_name || ' needs' end, public.he_fmt_units(v_log.day_type, v_missing);
  end if;
  -- Ticked is not done: nobody else can finish it for them.
  if v_log.status = 'PENDING' then
    raise exception '%', case when v_you then 'Finish your own workout first' else v_name || ' hasn''t finished their workout yet' end;
  end if;
end $$;

-- Saved players get SAVED on the Regular track — never the +3 Special Event bonus. Only in these groups: in the others the day is
-- still theirs to do, or to have saved by somebody there.
drop function if exists public.he_mark_saved(uuid, uuid, date);
create or replace function public.he_mark_saved(p_groups uuid[], p_target uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.daily_logs (group_id, user_id, log_date) select g, p_target, p_date from unnest(p_groups) g on conflict do nothing;
  update public.daily_logs set status = 'SAVED', resolved_via = 'rescue', mode = 'REGULAR', finished_at = now()
   where group_id = any(p_groups) and user_id = p_target and log_date = p_date and status in ('PENDING', 'MISSED');
end $$;

-- The friend's day is saved, in the groups the two share, and the load is part of what the helper did that day. They get their
-- reward right away. Whoever didn't tap it is told. p_by null: nobody did, the day just closed.
create or replace function public.he_finish_help(r public.rescue_requests, p_by uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  r.group_ids := array(select g from unnest(r.group_ids) with ordinality u (g, i) where public.he_needs(g, r.target_user_id, r.request_date) order by i);
  if cardinality(r.group_ids) = 0 then raise exception 'Target day is already settled'; end if;
  update public.daily_logs set rescue_carry_units = rescue_carry_units + r.savior_1_share_units
   where group_id = r.group_id and user_id = r.savior_1_id and log_date = r.request_date;
  perform public.he_reward_help(r);
  perform public.he_mark_saved(r.group_ids, r.target_user_id, r.request_date);
  perform public.he_notify('HELP_SKIP', null, r.target_user_id, array_remove(array[r.savior_1_id], p_by), r.request_date, r.id, null, r.group_ids);
  if p_by is distinct from r.target_user_id then
    perform public.he_notify('HELP_DONE', null, r.savior_1_id, array[r.target_user_id], r.request_date, r.id, null, r.group_ids);
  end if;
end $$;

-- A friend's day is done, that day or the day after: the helper gets +1 reserved skip, or +2 for a Boss Day (he_rescue_bonus), once
-- however many groups it counts in, and it counts for the month of both.
create or replace function public.he_reward_help(r public.rescue_requests)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.rescue_requests
     set status = 'COMPLETED', completed_at = now(), skip_recipient_id = r.savior_1_id, group_id = r.group_ids[1], group_ids = r.group_ids where id = r.id;
  update public.group_players set banked_skips = banked_skips + public.he_rescue_bonus(r.request_date)
   where group_id = r.group_ids[1] and user_id = r.savior_1_id;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, ref_id)
  values (r.group_ids[1], r.savior_1_id, r.request_date, 'BANKED', public.he_rescue_bonus(r.request_date), 'RESCUE_SOLO', r.id);
  perform public.he_count_saves(g, r.target_user_id, r.request_date) from unnest(r.group_ids) g;
  perform public.he_count_saves(r.group_ids[1], r.savior_1_id, r.request_date);
end $$;

drop function if exists public.he_require_rescue_mates(uuid, uuid, uuid);

-- Lock someone's day, and refuse it if there is nothing left to help with in any group.
drop function if exists public.he_open_rescue(uuid, uuid, date);
create or replace function public.he_lock_day(p_group uuid, p_target uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_group uuid := coalesce(public.he_lead(p_group, p_target, p_date), p_group);
  v_log   public.daily_logs;
begin
  insert into public.daily_logs (group_id, user_id, log_date) values (v_group, p_target, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = v_group and user_id = p_target and log_date = p_date for update;
  if v_log.status <> 'PENDING' then
    raise exception '% already %', case when p_target = (select auth.uid()) then 'Your day is'
      else (select display_name from public.profiles where id = p_target) || '''s day is' end, public.he_status_word(v_log.status);
  end if;
end $$;

-- A friend who said yes to help, or asked for it, has no helper in these groups any more, and still needs one there: they are on the
-- request without a helper, for others to take. There is one of those per day at most.
create or replace function public.he_still_asks(r public.rescue_requests, p_groups uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
declare v_groups uuid[] := array(select g from public.he_playing(r.group_id, r.target_user_id) g
                                  where g = any(p_groups) and public.he_needs(g, r.target_user_id, r.request_date));
begin
  if cardinality(v_groups) = 0 then return; end if;
  update public.rescue_requests q set group_ids = array(select distinct g from unnest(q.group_ids || v_groups) g)
   where q.target_user_id = r.target_user_id and q.request_date = r.request_date and q.status = 'OPEN' and q.savior_1_id is null and q.id <> r.id;
  if found then return; end if;
  insert into public.rescue_requests (group_id, group_ids, target_user_id, request_date, created_at, accepted_at)
  values (v_groups[1], v_groups, r.target_user_id, r.request_date, r.created_at, r.accepted_at);
end $$;

-- Everyone who could help someone in these groups: whoever is still in one of them.
create or replace function public.he_helpers(p_groups uuid[], p_user uuid)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select array_agg(distinct p.user_id) from public.group_players p
   where p.group_id = any(p_groups) and p.user_id <> p_user and p.status <> 'ELIMINATED' and public.he_in_group(p.group_id, p.user_id)
$$;

-- Someone helps in these groups now, so they come off the request without a helper.
create or replace function public.he_found_help(p_target uuid, p_date date, p_groups uuid[])
returns void language sql security definer set search_path = ''
as $$
  update public.rescue_requests q
     set group_ids = x.rest, group_id = coalesce(x.rest[1], q.group_id), status = case when cardinality(x.rest) = 0 then 'CANCELLED' else 'OPEN' end
    from (select o.id, array(select g from unnest(o.group_ids) with ordinality u (g, i) where g <> all(p_groups) order by i) as rest
            from public.rescue_requests o
           where o.target_user_id = p_target and o.request_date = p_date and o.status = 'OPEN' and o.savior_1_id is null) x
   where q.id = x.id
$$;

-- Someone drops out of an open rescue. Without the friend (out, or gone from the group) it is
-- off. Without the helper, an offer is simply taken back, but a friend who said yes still needs someone:
-- their request stays open for others to take, or for the same helper to come back to.
create or replace function public.he_leave_rescue(r public.rescue_requests, p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_asks boolean := r.accepted_at is not null and p_user <> r.target_user_id;
begin
  if p_user = r.target_user_id then
    update public.rescue_requests set status = 'CANCELLED' where id = r.id;
    perform public.he_notify('HELP_CANCELLED', r.group_id, p_user, array[r.savior_1_id], r.request_date, r.id);
    return;
  end if;
  if v_asks and exists (select 1 from public.rescue_requests q where q.target_user_id = r.target_user_id and q.request_date = r.request_date
                           and q.status = 'OPEN' and q.savior_1_id is null) then
    update public.rescue_requests set status = 'CANCELLED', accepted_at = null where id = r.id;
    perform public.he_still_asks(r, r.group_ids);
  else
    update public.rescue_requests
       set savior_1_id = null, savior_1_share_units = 0, status = case when v_asks then 'OPEN' else 'CANCELLED' end
     where id = r.id;
  end if;
  if v_asks then
    perform public.he_notify('HELP_LEFT', null, p_user, array[r.target_user_id], r.request_date, r.id, null, r.group_ids);
  end if;
end $$;

-- 8 characters from 32 unambiguous ones (no 0/O/1/I), taken from the random bytes of a v4 UUID.
-- 256 is a multiple of 32, so every character is equally likely.
create or replace function public.he_new_invite_code()
returns text language sql volatile set search_path = ''
as $$
  with r as (select decode(replace(gen_random_uuid()::text, '-', ''), 'hex') as b)
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(r.b, i) % 32, 1), '' order by i)
    from r, unnest(array[0, 1, 2, 3, 4, 5, 10, 11]) as i
$$;

-- Refuse one group too many. Locks the profile, so two quick taps can't both slip through.
create or replace function public.he_require_group_slot(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles where id = p_user for update;
  if public.he_group_count(p_user) >= public.he_max_groups() then
    raise exception 'You can be in up to % groups. Leave one first.', public.he_max_groups();
  end if;
end $$;

-- Lock a friend group and check the caller owns it.
create or replace function public.he_require_owner(p_group_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.he_me();
  perform 1 from public.groups where id = p_group_id and personal_of is null for update;
  if not found or not exists (select 1 from public.group_members m
                  where m.group_id = p_group_id and m.user_id = (select auth.uid()) and m.role = 'owner') then
    raise exception 'Only the group owner can do that';
  end if;
end $$;

-- Someone has left these groups, or is out of them: help they are part of doesn't count there any more, on any day. In the groups
-- the two are both still in it goes on, and where that is none it is off. A friend who still needs a helper there asks for one
-- again. Completed rescues are untouched.
drop function if exists public.he_exit_rescues(uuid, uuid);
create or replace function public.he_exit_rescues(p_user uuid, p_groups uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r      public.rescue_requests;
  v_rest uuid[];
begin
  for r in select * from public.rescue_requests q
            where q.status = 'OPEN' and p_user in (q.target_user_id, q.savior_1_id) and q.group_ids && p_groups
            order by q.request_date, q.id for update
  loop
    v_rest := array(select g from unnest(r.group_ids) with ordinality u (g, i) where g <> all(p_groups) order by i);
    if cardinality(v_rest) = 0 then
      perform public.he_leave_rescue(r, p_user);
      continue;
    end if;
    update public.rescue_requests set group_ids = v_rest, group_id = v_rest[1] where id = r.id;
    if p_user = r.savior_1_id and r.accepted_at is not null then
      perform public.he_still_asks(r, array(select g from unnest(r.group_ids) g where g = any(p_groups)));
    end if;
  end loop;
end $$;

-- Someone leaves a group, or the owner removes them. Their game goes on in the others they are in. Whoever is in no group after
-- that plays "Just me" again, from today on, and a workout they did here today comes along.
create or replace function public.he_end_membership(p_group_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
  update public.group_players set left_at = now() where group_id = p_group_id and user_id = p_user_id;
  perform public.he_exit_rescues(p_user_id, array[p_group_id]);
  if public.he_group_count(p_user_id) = 0 then
    update public.group_players p
       set settled_through = greatest(p.settled_through, least(public.he_today() - 1, date '2027-12-31'))
      from public.groups g where g.id = p.group_id and g.personal_of = p_user_id and p.user_id = p_user_id;
    perform public.he_add_wallet(g.id, p_user_id, public.he_today()) from public.groups g where g.personal_of = p_user_id;
    perform public.he_bring_workout(p_user_id, p_group_id);
  end if;
end $$;

-- ---- Closing days -----------------------------------------------------------
-- Everything here goes by the date alone, so it makes no difference when it runs, or how many days at once.

-- The skips of the month p_day is in, once: 4 expiring, + 1 reserved (banked) for whoever is in the group from its 1st on. Joining
-- or coming back later in the month brings the expiring ones only, and who joins for the first time gets fewer of those
-- (he_expiring_skips; group_players keeps when that was).
create or replace function public.he_add_wallet(p_group uuid, p_user uuid, p_day date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_month text := to_char(p_day, 'YYYY-MM');
  v_first date := date_trunc('month', p_day::timestamp)::date;
  v_full  boolean := exists (select 1 from public.group_members m
                              where m.group_id = p_group and m.user_id = p_user and public.he_full_month(m.joined_at, p_day));
  v_exp   int := coalesce((select public.he_expiring_skips(p.joined_at, p_day) from public.group_players p
                            where p.group_id = p_group and p.user_id = p_user), 4);
begin
  if p_day not between date '2027-01-01' and date '2027-12-31' then return; end if;
  insert into public.monthly_wallets (group_id, user_id, year_month, expiring_skips_left, banked_granted)
  values (p_group, p_user, v_month, v_exp, v_full)
  on conflict do nothing;
  if not found then return; end if;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
  select p_group, p_user, v_first, 'EXPIRING', v_exp, 'MONTHLY_EXPIRING' where v_exp > 0;
  if v_full then
    update public.group_players set banked_skips = banked_skips + 1 where group_id = p_group and user_id = p_user;
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
    values (p_group, p_user, v_first, 'BANKED', 1, 'MONTHLY_BANKED');
  end if;
  -- Sept 1 midway gift (+3 reserved): off. To enable it, make he_policy_sept_gift() return true (section 1) AND set
  -- ENABLE_SEPT_GIFT = true in src/lib/harderEveryday.ts, both before September.
  if public.he_policy_sept_gift() and v_month = '2027-09' then
    update public.group_players set banked_skips = banked_skips + 3 where group_id = p_group and user_id = p_user;
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
    values (p_group, p_user, v_first, 'BANKED', 3, 'SEPT_MIDWAY_GIFT');
  end if;
end $$;

-- What rest days scheduled from p_from on have set aside, soonest first: their own month's expiring skips, then reserved
-- ones, counting those that later months will add. Scheduling takes nothing out of a wallet: a rest day is paid when it
-- closes. One that can't be afforded sets nothing aside. Twin of forecastSkips in src/lib/harderEveryday.ts.
create or replace function public.he_held_skips(p_group uuid, p_user uuid, p_from date)
returns table (day date, from_expiring int, from_banked int)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_wallet public.monthly_wallets;
  v_month  text;
  v_left   int;
  v_banked int := public.he_banked_on(p_group, p_user, p_from);
  v_since  text; -- the month they joined, or came back
begin
  -- Planned in one group is planned in all, but a day that a friend saved in some of them only shows as a rest day in the others.
  if not exists (select 1 from public.daily_logs l
                  where l.group_id in (select public.he_playing(p_group, p_user)) and l.user_id = p_user and l.log_date >= p_from
                    and l.skip_planned and l.status = 'PENDING') then return; end if;
  select to_char(public.he_effective_today(m.joined_at), 'YYYY-MM') into v_since
    from public.group_members m where m.group_id = p_group and m.user_id = p_user;
  for m in extract(month from p_from)::int..12 loop
    v_month := '2027-' || lpad(m::text, 2, '0');
    select * into v_wallet from public.monthly_wallets w where w.group_id = p_group and w.user_id = p_user and w.year_month = v_month;
    if found then
      v_left := v_wallet.expiring_skips_left;
      if v_wallet.banked_granted and v_month > to_char(p_from, 'YYYY-MM') then v_banked := v_banked + 1; end if;
    elsif v_month >= v_since then -- yet to come
      v_left := 4;
      v_banked := v_banked + 1;
    else -- they were away for it
      v_left := 0;
    end if;
    for day in select distinct l.log_date from public.daily_logs l
                where l.group_id in (select public.he_playing(p_group, p_user)) and l.user_id = p_user and l.log_date >= p_from
                  and to_char(l.log_date, 'YYYY-MM') = v_month and l.skip_planned and l.status = 'PENDING'
                order by l.log_date
    loop
      from_expiring := least(v_left, public.he_skip_cost(day));
      from_banked := public.he_skip_cost(day) - from_expiring;
      continue when from_banked > v_banked;
      v_left := v_left - from_expiring;
      v_banked := v_banked - from_banked;
      return next;
    end loop;
  end loop;
end $$;

-- Skips that can pay for a day when it closes: its own month's expiring ones plus the reserved ones in hand, without
-- what later rest days have set aside.
create or replace function public.he_free_skips(p_group uuid, p_user uuid, p_date date)
returns int language sql stable security definer set search_path = ''
as $$
  with held as (select * from public.he_held_skips(p_group, p_user, p_date + 1))
  select (coalesce((select w.expiring_skips_left from public.monthly_wallets w
                     where w.group_id = p_group and w.user_id = p_user and w.year_month = to_char(p_date, 'YYYY-MM')), 0)
        - coalesce((select sum(h.from_expiring) from held h where to_char(h.day, 'YYYY-MM') = to_char(p_date, 'YYYY-MM')), 0)
        + least(public.he_banked_on(p_group, p_user, p_date),
                greatest(0, public.he_banked_on(p_group, p_user, p_date + 1) - coalesce((select sum(h.from_banked) from held h), 0))))::int
$$;

-- How skips can pay for the days someone still owes (p_owed), at the cutoff: 4:00 AM on p_at. One {missed, bucket, source} per skip,
-- or null when there aren't enough for all of them: then nothing is touched. Oldest day first. Each takes the free
-- expiring skips of its own month, then free reserved ones; after that, scheduled rest days give theirs up (source):
-- same-month expiring before reserved, the soonest day first. A rest on p_at itself, which has just begun, only goes when no
-- later one is left, and the one on the day that is closing right then after that: it makes that day a missed one too, which
-- still beats being out. What a called-off Boss Day has too much is free again.
-- Twin of planOwed in src/lib/harderEveryday.ts.
drop function if exists public.he_plan_owed(uuid, uuid, date);
create or replace function public.he_plan_owed(p_group uuid, p_user uuid, p_at date, p_owed date[])
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hand   int := public.he_banked_on(p_group, p_user, p_at);
  v_plan   jsonb := '[]';
  -- The skips there are, by kind and rest day: entry n of each list is about the same ones.
  v_bucket text[] := '{}';
  v_month  text[] := '{}';
  v_source date[] := '{}';
  v_left   int[] := '{}';
  v_free   boolean[] := '{}';
  v_day    date;
  v_best   int;
  rec      record;
begin
  for rec in select w.year_month, w.expiring_skips_left from public.monthly_wallets w
              where w.group_id = p_group and w.user_id = p_user
                and w.year_month in (select to_char(x, 'YYYY-MM') from unnest(p_owed) x)
  loop
    v_bucket := array_append(v_bucket, 'EXPIRING');
    v_month := array_append(v_month, rec.year_month);
    v_source := array_append(v_source, null);
    v_left := array_append(v_left, rec.expiring_skips_left);
    v_free := array_append(v_free, true);
  end loop;
  for rec in select * from public.he_held_skips(p_group, p_user, p_at - 1) h order by h.day loop
    -- Rest days can count on reserved skips that later months will add. Only the ones in hand can pay now.
    rec.from_banked := least(rec.from_banked, v_hand);
    v_hand := v_hand - rec.from_banked;
    for i in 1..cardinality(v_left) loop
      if v_source[i] is null and v_month[i] = to_char(rec.day, 'YYYY-MM') then v_left[i] := v_left[i] - rec.from_expiring; end if;
    end loop;
    v_bucket := v_bucket || array['EXPIRING', 'BANKED'];
    v_month := v_month || array[to_char(rec.day, 'YYYY-MM'), null];
    v_source := v_source || array[rec.day, rec.day];
    v_left := v_left || array[rec.from_expiring, rec.from_banked];
    v_free := v_free || array[false, false];
  end loop;
  v_bucket := array_append(v_bucket, 'BANKED');
  v_month := array_append(v_month, null);
  v_source := array_append(v_source, null);
  v_left := array_append(v_left, v_hand);
  v_free := array_append(v_free, true);

  foreach v_day in array coalesce(p_owed, '{}') loop
    for n in 1..public.he_skip_cost(v_day) loop
      select i into v_best from generate_subscripts(v_left, 1) i
       where v_left[i] > 0 and (v_bucket[i] = 'BANKED' or v_month[i] = to_char(v_day, 'YYYY-MM'))
       order by v_free[i] desc, case when v_free[i] or v_source[i] > p_at then 0 when v_source[i] = p_at then 1 else 2 end,
                v_bucket[i] = 'BANKED', v_source[i] nulls first
       limit 1;
      if v_best is null then return null; end if;
      v_left[v_best] := v_left[v_best] - 1;
      for i in 1..cardinality(v_left) loop
        if v_source[i] = v_source[v_best] then v_free[i] := true; end if;
      end loop;
      v_plan := v_plan || jsonb_build_object('missed', v_day, 'bucket', v_bucket[v_best], 'source', v_source[v_best]);
    end loop;
  end loop;
  return v_plan;
end $$;

-- The skips that pay for a day that is over, by hand (pay_missed_day, undo_workout): the expiring ones of its own month first, then
-- reserved ones in hand. What scheduled rest days have set aside stays theirs, except those in p_cancel. o_spare: the reserved
-- skips still free after that, and below zero how many are missing. Twin of fundsForMissed in src/lib/harderEveryday.ts.
create or replace function public.he_skip_funds(
  p_group uuid, p_user uuid, p_date date, p_cancel date[], out o_expiring int, out o_reserved int, out o_spare int)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_month text := to_char(p_date, 'YYYY-MM');
  rec     record;
begin
  select w.expiring_skips_left into o_expiring from public.monthly_wallets w
   where w.group_id = p_group and w.user_id = p_user and w.year_month = v_month;
  o_expiring := coalesce(o_expiring, 0);
  o_spare := public.he_banked_on(p_group, p_user, public.he_today());
  o_reserved := 0; -- what the cancelled ones give back, for now
  for rec in select h.*, h.day = any(coalesce(p_cancel, '{}')) as cancelled
               from public.he_held_skips(p_group, p_user, public.he_today()) h order by h.day loop
    -- Rest days can count on reserved skips that later months will add. Only the ones in hand can pay now.
    rec.from_banked := least(rec.from_banked, o_spare);
    o_spare := o_spare - rec.from_banked;
    if rec.cancelled then
      o_reserved := o_reserved + rec.from_banked;
    elsif to_char(rec.day, 'YYYY-MM') = v_month then
      o_expiring := o_expiring - rec.from_expiring;
    end if;
  end loop;
  o_spare := o_spare + o_reserved;
  o_expiring := least(public.he_skip_cost(p_date), greatest(0, o_expiring));
  o_reserved := public.he_skip_cost(p_date) - o_expiring;
  o_spare := o_spare - o_reserved;
end $$;

-- Every missed day is sorted out in a group: they are back in the game there as if nothing happened. Their grace of that month stays used.
drop function if exists public.he_back_if_clear(uuid, uuid);
create or replace function public.he_back_if_clear(p_user uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.group_players p
     set status = 'ACTIVE', grace_start_date = null, grace_deadline_date = null, grace_month = null
   where p.user_id = p_user and p.status in ('GRACE', 'LAST_CHANCE') and public.he_owed(p.group_id, p_user) is null
$$;

-- A day closed with neither a workout nor the skips for it. It is missed in every group where no friend saved it (p_group: one of
-- them). Friends there can save it on the next day; besides that there are
-- 3 full days to clear it yourself, once a month (the missed day's). Another day missed meanwhile has to be sorted out by
-- the same cutoff, in whichever group. "Just me" has nobody to buy food for: there a missed day is only a missed day.
-- Twin of missedWindow in src/lib/harderEveryday.ts.
create or replace function public.he_miss_day(p_group uuid, p_user uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_month  text := to_char(p_date, 'YYYY-MM');
  v_kind   text;
  v_until  date;
  v_groups uuid[];
begin
  update public.daily_logs set status = 'MISSED' where group_id = p_group and user_id = p_user and log_date = p_date;
  if public.he_is_personal(p_group) then return; end if;
  v_groups := array(select g from public.he_playing(p_group, p_user) g where public.he_needs(g, p_user, p_date));
  select p.status, p.grace_deadline_date, p.grace_month into v_kind, v_until, v_month from public.group_players p
   where p.user_id = p_user and p.group_id in (select public.he_playing(p_group, p_user)) and p.status = 'GRACE'
   order by p.grace_deadline_date limit 1;
  if found then
    update public.group_players
       set status = v_kind, grace_start_date = p_date + 1, grace_deadline_date = v_until, grace_month = v_month
     where group_id = any(v_groups) and user_id = p_user and status <> 'GRACE';
    return;
  end if;
  v_month := to_char(p_date, 'YYYY-MM');
  insert into public.monthly_wallets (group_id, user_id, year_month, expiring_skips_left)
  values (p_group, p_user, v_month, 0)
  on conflict do nothing; -- there is one, except for a month they were away for
  update public.monthly_wallets set grace_used = true
   where group_id = p_group and user_id = p_user and year_month = v_month and not grace_used;
  v_kind := case when found then 'GRACE' else 'LAST_CHANCE' end;
  v_until := p_date + case when found then 4 else 2 end;
  update public.group_players
     set status = v_kind, grace_start_date = p_date + 1, grace_deadline_date = v_until,
         grace_month = case when v_kind = 'GRACE' then v_month end
   where group_id = any(v_groups) and user_id = p_user;
  perform public.he_notify(case when v_kind = 'GRACE' then 'GRACE_STARTED' else 'LAST_CHANCE' end,
    p_group, null, array[p_user], p_date, null, jsonb_build_object('deadline', v_until), v_groups);
end $$;

-- The cutoff for missed days, 4:00 AM on p_at: skips pay for all of them (he_plan_owed). A skip pays for a day in every group at once.
-- When there aren't enough, they are out of a group that no friend saved them in: the one that takes the most skips goes first, so
-- that what they have keeps them in as many groups as it can. Twin of settleCutoff in src/lib/harderEveryday.ts.
create or replace function public.he_end_grace(p_group uuid, p_user uuid, p_at date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_plan  jsonb;
  v_due   uuid[]; -- the groups whose cutoff this is
  v_owed  date[];
  v_out   uuid[] := '{}';
  v_worst uuid;
  v_lead  uuid;
  rec     record;
begin
  loop
    v_due := array(select g from public.he_playing(p_group, p_user) with ordinality u (g, i)
                     join public.group_players p on p.group_id = g and p.user_id = p_user
                    where p.grace_deadline_date <= p_at order by i);
    exit when cardinality(v_due) = 0;
    select array_agg(distinct d order by d) into v_owed from unnest(v_due) g, unnest(public.he_owed(g, p_user)) d;
    v_plan := public.he_plan_owed(v_due[1], p_user, p_at, v_owed);
    exit when v_plan is not null;
    select u.g into v_worst from unnest(v_due) with ordinality u (g, i)
     order by (select coalesce(sum(public.he_skip_cost(d)), 0) from unnest(public.he_owed(u.g, p_user)) d) desc, u.i desc limit 1;
    perform public.he_eliminate(v_worst, p_user, p_at, (p_at + time '04:00') at time zone 'Asia/Manila',
      format(case when p.status = 'GRACE' then 'Missed %s and the 3 grace days ran out — owes libre food 🍕'
                  else 'Missed %s with no grace period left that month, and nobody saved it — owes libre food 🍕' end,
             (select string_agg(to_char(d, 'Mon FMDD'), ', ' order by d) from unnest(public.he_owed(v_worst, p_user)) d)))
       from public.group_players p where p.group_id = v_worst and p.user_id = p_user;
    v_out := v_out || v_worst;
  end loop;
  if cardinality(v_out) > 0 then perform public.he_tell_out(p_user, v_out, p_at); end if;
  if cardinality(v_due) = 0 then return; end if;
  for rec in
    select x.missed, x.bucket, x.source, count(*)::int as n
      from jsonb_to_recordset(v_plan) as x (missed date, bucket text, source date)
     group by x.missed, x.bucket, x.source order by x.missed, x.bucket desc, x.source nulls first
  loop
    if rec.bucket = 'EXPIRING' then
      update public.monthly_wallets set expiring_skips_left = expiring_skips_left - rec.n
       where group_id = v_due[1] and user_id = p_user and year_month = to_char(rec.missed, 'YYYY-MM');
    else
      update public.group_players set banked_skips = banked_skips - rec.n where group_id = v_due[1] and user_id = p_user;
    end if;
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, source_date)
    values (v_due[1], p_user, rec.missed, rec.bucket, -rec.n,
            case when rec.source is not null then 'SKIP_PULLED'
                 when public.he_skip_cost(rec.missed) > 1 then 'SKIP_BOSS_DAY_AUTO' else 'SKIP_DAY_AUTO' end, rec.source);
    -- The rest day is off: it is a normal workout day again.
    update public.daily_logs set skip_planned = false, pulled_for = coalesce(pulled_for, rec.missed)
     where group_id = public.he_lead(v_due[1], p_user, rec.source) and user_id = p_user and log_date = rec.source;
  end loop;
  for rec in
    select x.missed, count(*) filter (where x.bucket = 'EXPIRING')::int as expiring, count(*) filter (where x.bucket = 'BANKED')::int as reserved,
           jsonb_agg(distinct x.source) filter (where x.source is not null) as sources
      from jsonb_to_recordset(v_plan) as x (missed date, bucket text, source date)
     group by x.missed order by x.missed
  loop
    v_lead := public.he_lead(v_due[1], p_user, rec.missed);
    update public.daily_logs
       set status = 'SKIPPED', resolved_via = case when rec.sources is null then 'missed_skip' else 'pulled_scheduled_skip' end,
           expiring_skips_used = rec.expiring, banked_skips_used = rec.reserved, finished_at = now()
     where group_id = v_lead and user_id = p_user and log_date = rec.missed;
    -- PICTURE/VIDEO OFF: perform public.he_award_video_month(v_lead, p_user, rec.missed);
    perform public.he_notify('SKIP_PULLED', v_lead, null, array[p_user], rec.missed, null,
      jsonb_strip_nulls(jsonb_build_object('expiring', rec.expiring, 'reserved', rec.reserved, 'sources', rec.sources)));
  end loop;
  perform public.he_back_if_clear(p_user);
end $$;

-- A day from while they were in no group counts as worked out if they did it in "Just me" (see he_settle_player).
create or replace function public.he_count_workout(p_group uuid, p_user uuid, p_day date)
returns void language sql security definer set search_path = ''
as $$
  update public.daily_logs set status = 'CLEARED', resolved_via = 'elsewhere', mode = 'REGULAR', skip_planned = false, finished_at = now()
   where group_id = p_group and user_id = p_user and log_date = p_day and status = 'PENDING'
     and exists (select 1 from public.daily_logs l
                  where l.user_id = p_user and l.log_date = p_day and l.group_id <> p_group and l.status in ('CLEARED', 'SPECIAL_CLEARED'))
$$;

-- Did the helper's workout of a day that is over have this load on top? What else they promised doesn't matter any more.
create or replace function public.he_has_carried(r public.rescue_requests)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.daily_logs l
                  where l.group_id = r.group_id and l.user_id = r.savior_1_id and l.log_date = r.request_date
                    and l.status = 'CLEARED' and l.mode = 'REGULAR'
                    and public.he_log_units(l) >= public.he_mission_units(l.log_date, 'REGULAR')
                        + public.he_load_units(l.rescue_carry_units + r.savior_1_share_units))
$$;

-- Help for days that are over on p_morning, before those close for anyone. What was agreed on counts by itself once the helper
-- did the load, so nobody has to remember to say so. Whatever else is still open is off, and both sides are told.
create or replace function public.he_close_help(p_morning date)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.rescue_requests;
begin
  for r in select * from public.rescue_requests q
            where q.status = 'OPEN' and q.request_date < p_morning
            order by q.request_date, q.accepted_at nulls last, q.id for update
  loop
    if r.accepted_at is not null and r.savior_1_id is not null and public.he_has_carried(r)
       and exists (select 1 from public.daily_logs l
                    where l.group_id = any(r.group_ids) and l.user_id = r.target_user_id and l.log_date = r.request_date and l.status = 'PENDING'
                      and public.he_needs(l.group_id, l.user_id, l.log_date)) then
      perform public.he_finish_help(r, null);
      continue;
    end if;
    update public.rescue_requests set status = 'CANCELLED' where id = r.id;
    perform public.he_notify('HELP_EXPIRED', r.group_id, r.target_user_id, array[r.savior_1_id], r.request_date, r.id);
    if r.accepted_at is not null and r.savior_1_id is not null then
      perform public.he_notify('HELP_FAILED', r.group_id, r.savior_1_id, array[r.target_user_id], r.request_date, r.id);
    end if;
  end loop;
end $$;

-- Close someone's days before p_today, each the way it was at its own 4:00 AM. p_group is any of their groups: this does all of them
-- at once. A day is closed in the group to go by (he_lead), and the others follow (he_mirror).
--  • worked out → it stays that
--  • then the cutoff of days they missed before, if this is it (he_end_grace)
--  • saved by a friend in every group they are in → nothing is due. In some groups only → for the others:
--  • a scheduled rest day they can afford → SKIPPED
--  • else free skips cover it (auto-skip), or it is MISSED (he_miss_day)
--  • the last day of a month also pays a perfect one (+1 reserved)
-- p_away: they were in no group until now. The clock never stopped for a group they were in before. A day they worked out in "Just me"
-- costs nothing here, but earns nothing either; and months they were away for bring no skips.
create or replace function public.he_settle_player(p_group uuid, p_user uuid, p_away boolean, p_today date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_group uuid := public.he_lead(p_group, p_user);
  v_log   public.daily_logs;
  v_day   date;
  v_next  date;
  v_left  int;
  v_used  jsonb;
begin
  if p_today < date '2027-01-01' or v_group is null then return; end if;
  select settled_through + 1 into v_day from public.group_players where group_id = v_group and user_id = p_user for update;
  if not p_away then perform public.he_add_wallet(v_group, p_user, v_day); end if;

  while v_day <= least(p_today - 1, date '2027-12-31') loop
    v_next := v_day + 1;
    if not p_away or to_char(v_next, 'YYYY-MM') = to_char(p_today, 'YYYY-MM') then
      perform public.he_add_wallet(v_group, p_user, v_next);
    end if;
    insert into public.daily_logs (group_id, user_id, log_date) values (v_group, p_user, v_day) on conflict do nothing;
    if p_away then perform public.he_count_workout(v_group, p_user, v_day); end if;

    if exists (select 1 from public.group_players p where p.user_id = p_user and p.grace_deadline_date <= v_next
                  and p.group_id in (select public.he_playing(p_group, p_user))) then
      perform public.he_end_grace(p_group, p_user, v_next);
    end if;

    v_group := public.he_lead(p_group, p_user, v_day);
    if v_group is null then -- out of the last one: their game stands still from here
      update public.daily_logs l set status = 'MISSED' from public.group_members m
       where m.group_id = l.group_id and m.user_id = l.user_id and l.user_id = p_user and l.log_date = v_day and l.status = 'PENDING'
         and not public.he_is_personal(l.group_id);
      update public.group_players set settled_through = v_day where group_id = p_group and user_id = p_user;
      return;
    end if;
    select * into v_log from public.daily_logs where group_id = v_group and user_id = p_user and log_date = v_day;
    if v_log.status = 'PENDING' and public.he_needs(v_group, p_user, v_day) then
      select w.expiring_skips_left into v_left from public.monthly_wallets w
       where w.group_id = v_group and w.user_id = p_user and w.year_month = to_char(v_day, 'YYYY-MM');
      if v_log.skip_planned and coalesce(v_left, 0) + public.he_banked_on(v_group, p_user, v_day) >= public.he_skip_cost(v_day) then
        perform public.he_spend_skip(v_group, p_user, v_day, 'skip');
      elsif public.he_free_skips(v_group, p_user, v_day) >= public.he_skip_cost(v_day) then
        v_used := public.he_spend_skip(v_group, p_user, v_day, 'auto_skip');
        perform public.he_notify('AUTO_SKIP', v_group, null, array[p_user], v_day, null,
          jsonb_build_object('expiring', v_used -> 'expiring_used', 'reserved', v_used -> 'banked_used'));
      else
        perform public.he_miss_day(v_group, p_user, v_day);
      end if;
    end if;
    -- Saved by a friend, but not in a group they are out of.
    update public.daily_logs l set status = 'MISSED'
     where l.user_id = p_user and l.log_date = v_day and l.status = 'PENDING' and v_log.status = 'SAVED'
       and l.group_id in (select public.he_other_groups(v_group, p_user))
       and (l.group_id not in (select public.he_playing(v_group, p_user)) or not public.he_needs(l.group_id, p_user, v_day));
    if extract(day from v_next) = 1 then perform public.he_award_perfect_month(v_group, p_user, v_day); end if;

    update public.group_players set settled_through = v_day where group_id = v_group and user_id = p_user;
    -- PICTURE/VIDEO OFF: if extract(day from v_next) = 1 then perform public.he_award_video_month(v_group, p_user, v_day); end if;
    v_day := v_next;
  end loop;

  -- After Dec 31 no more days close, but a cutoff can still be ahead.
  loop
    select min(p.grace_deadline_date) into v_next from public.group_players p
     where p.user_id = p_user and p.grace_deadline_date <= p_today and p.group_id in (select public.he_playing(p_group, p_user));
    exit when v_next is null;
    perform public.he_end_grace(p_group, p_user, v_next);
  end loop;
  v_group := public.he_lead(p_group, p_user);
  if v_group is not null then perform public.he_add_wallet(v_group, p_user, p_today); end if;
end $$;

-- Whose days have to be closed on p_today, or who has no skips yet for its month. Only games that count (he_in_play).
create or replace function public.he_due_players(p_today date)
returns table (group_id uuid, user_id uuid) language sql stable security definer set search_path = ''
as $$
  select p.group_id, p.user_id from public.group_players p
   where p.status <> 'ELIMINATED'
     and (p.settled_through < least(p_today - 1, date '2027-12-31')
          or p.grace_deadline_date <= p_today
          or (p_today <= date '2027-12-31'
              and not exists (select 1 from public.monthly_wallets w
                               where w.group_id = p.group_id and w.user_id = p.user_id
                                 and w.year_month = to_char(p_today, 'YYYY-MM'))))
     and public.he_in_play(p.group_id, p.user_id)
$$;

-- Close what is over, for everyone. One request at a time does it; the others wait and find it done. It goes morning by
-- morning, as if the app had been opened on each: people help each other, so all of them have to be at the same day. Someone
-- in several groups comes up once for each, and is done after the first. p_today: only he_tonight looks ahead.
create or replace function public.he_catch_up(p_today date default public.he_today())
returns void language plpgsql security definer set search_path = ''
as $$
declare
  rec       record;
  v_morning date;
begin
  if p_today < date '2027-01-01' or not exists (select 1 from public.he_due_players(p_today)) then return; end if;
  perform pg_advisory_xact_lock(hashtext('harder-everyday:close-days'));
  for rec in
    select p.group_id, p.user_id, morning::date as morning
      from public.he_due_players(p_today) d
      join public.group_players p on p.group_id = d.group_id and p.user_id = d.user_id
     cross join generate_series(least(p.settled_through + 2, p_today)::timestamp, p_today::timestamp, interval '1 day') morning
     order by morning, p.group_id, p.user_id
  loop
    if v_morning is distinct from rec.morning then
      v_morning := rec.morning;
      perform public.he_close_help(v_morning);
    end if;
    perform public.he_settle_player(rec.group_id, rec.user_id, false, rec.morning);
  end loop;
end $$;

-- ---- Phone notifications ----------------------------------------------------
-- Twins of the reminders in src/lib/notifications.ts. One message per person, which names the groups it counts for.
create or replace function public.he_groups_line(p_names text)
returns text language sql immutable set search_path = ''
as $$ select coalesce(E'\n👥 ' || p_names, '') $$;

-- " in Gym Bros", when something is so in only some of the groups someone is still in (p_in). Nothing when it is in all of them.
create or replace function public.he_where(p_groups uuid[], p_in uuid[])
returns text language sql stable security definer set search_path = ''
as $$ select case when p_groups @> p_in then '' else coalesce(' in ' || public.he_names(p_groups), '') end $$;

-- Who can save a day that needs it in these groups: "a friend from Gym Bros", "a friend from each group".
create or replace function public.he_some_friend(p_groups uuid[], p_in uuid[])
returns text language sql stable security definer set search_path = ''
as $$
  select 'a friend' || case when not p_groups @> p_in then ' from ' || public.he_names(p_groups)
                            when cardinality(p_in) > 1 then ' from each group' else '' end
$$;

-- "31 push-ups", "3.1 km": someone's Regular workout of a day, by what they made of that day, else by their plan. Twin of targetText.
create or replace function public.he_target_text(p_user uuid, p_date date)
returns text language sql stable security definer set search_path = ''
as $$
  select case when coalesce(
      (select l.day_type from public.daily_logs l join public.groups g on g.id = l.group_id
        where l.user_id = p_user and l.log_date = p_date and public.he_in_play(l.group_id, p_user)
        order by g.created_at, g.id limit 1),
      (select public.he_plan_type(p.day_plan, p_date) from public.profiles p where p.id = p_user)) = 'STRENGTH'
    then public.he_day_number(p_date) || case when public.he_day_number(p_date) = 1 then ' push-up' else ' push-ups' end
    else to_char(public.he_day_number(p_date) / 10.0, 'FM9990.0') || ' km' end
$$;

-- How tonight ends for everyone if nothing changes any more. The day is closed for that, by the same rules as always, and then
-- all of it is undone: missed days and help play into each other, so nothing short of that would be right.
-- {"games": {"<group>:<user>": {"out", "status" and "via" of the day, "paid": [{"day", "skips", "rests"}] for missed days}},
--  "help": {"<request>": "<status>"}}
create or replace function public.he_tonight(p_day date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_end jsonb;
begin
  perform public.he_catch_up(p_day + 1);
  select jsonb_build_object(
    'games', (select jsonb_object_agg(p.group_id || ':' || p.user_id, jsonb_build_object(
                'out', p.status = 'ELIMINATED', 'status', l.status, 'via', l.resolved_via,
                'paid', (select jsonb_agg(jsonb_build_object('day', x.log_date, 'skips', x.expiring_skips_used + x.banked_skips_used,
                                  'rests', (select jsonb_agg(y.log_date) from public.daily_logs y
                                             where y.group_id = x.group_id and y.user_id = x.user_id and y.pulled_for = x.log_date)))
                           from public.daily_logs x
                          where x.group_id = p.group_id and x.user_id = p.user_id and x.log_date >= p_day - 4
                            and x.resolved_via in ('missed_skip', 'pulled_scheduled_skip'))))
                from public.group_players p
                left join public.daily_logs l on l.group_id = p.group_id and l.user_id = p.user_id and l.log_date = p_day
               where public.he_in_play(p.group_id, p.user_id)),
    'help', (select jsonb_object_agg(r.id, r.status) from public.rescue_requests r where r.request_date = p_day))
  into v_end;
  raise exception 'Only looking' using errcode = 'HE001';
exception when sqlstate 'HE001' then
  return v_end;
end $$;

-- What someone still has to do before the day closes, by what happens otherwise (he_tonight): missed days at their cutoff, the
-- workout and friends they promised to help. The most urgent one is the title. No row when all is done. What happens in only some of
-- their groups says in which.
create or replace function public.he_evening_pushes(p_day date)
returns table (user_id uuid, title text, body text) language plpgsql security definer set search_path = ''
as $$
declare
  v_tonight jsonb;
  g         record;
  v_log     public.daily_logs;
  v_in      uuid[];              -- the groups they are still in
  v_lead    uuid;                -- the one to go by today
  v_due     uuid[];              -- those with missed days whose cutoff is tonight
  v_out     uuid[];              -- those they are out of then
  v_miss    uuid[];              -- those where today becomes a missed day, and they stay in
  v_grace   boolean;
  v_end     jsonb;               -- how tonight ends for them
  v_days    date[];              -- missed days whose cutoff is tonight
  v_late    text;
  v_skips   int;                 -- what pays for them
  v_rests   date[];
  v_them    boolean;             -- more than one of them
  v_open    uuid[];              -- where a friend could still save them
  v_done    int;                 -- how far they are, with the workouts of friends they promised
  v_need    int;
  v_cost    text := public.he_skip_cost(p_day) || case when public.he_skip_cost(p_day) = 1 then ' skip' else ' skips' end;
  v_so_far  text;
  v_helpers text[];              -- who said they would do it for them
  v_friends text[];              -- who is counting on them
  v_parts   text[];
begin
  if p_day < date '2027-01-01' or not exists (select 1 from public.push_subscriptions) then return; end if;
  v_tonight := public.he_tonight(p_day);
  for g in
    select p.user_id as who, (array_agg(p.group_id order by gr.created_at, gr.id))[1] as home
      from public.group_players p join public.groups gr on gr.id = p.group_id
     where p.user_id in (select s.user_id from public.push_subscriptions s)
       and p.status <> 'ELIMINATED' and public.he_in_play(p.group_id, p.user_id)
     group by p.user_id order by p.user_id
  loop
    user_id := g.who;
    title := null; v_parts := '{}'; v_helpers := '{}'; v_friends := '{}';
    v_in := array(select public.he_playing(g.home, g.who));
    v_lead := public.he_lead(g.home, g.who, p_day);
    v_end := v_tonight -> 'games' -> (v_lead || ':' || g.who);
    select * into v_log from public.daily_logs l where l.group_id = v_lead and l.user_id = g.who and l.log_date = p_day;
    v_due := array(select u.x from unnest(v_in) with ordinality u (x, i) join public.group_players p on p.group_id = u.x and p.user_id = g.who
                    where p.grace_deadline_date = p_day + 1 order by u.i);
    v_out := array(select u.x from unnest(v_in) with ordinality u (x, i)
                    where (v_tonight -> 'games' -> (u.x || ':' || g.who) ->> 'out')::boolean order by u.i);
    v_miss := array(select u.x from unnest(v_in) with ordinality u (x, i)
                     where u.x <> all(v_out) and public.he_needs(u.x, g.who, p_day)
                       and v_tonight -> 'games' -> (u.x || ':' || g.who) ->> 'status' = 'MISSED' order by u.i);

    if cardinality(v_due) > 0 then
      select p.status = 'GRACE' into v_grace from public.group_players p where p.group_id = v_due[1] and p.user_id = g.who;
      select array_agg(distinct d order by d) into v_days
        from unnest(case when cardinality(v_out) > 0 then v_out else v_due end) x, unnest(public.he_owed(x, g.who)) d;
      v_late := public.he_day_list(v_days);
      v_them := cardinality(v_days) > 1;
      v_open := array(select u.x from unnest(case when cardinality(v_out) > 0 then v_out else v_due end) with ordinality u (x, i)
                       where public.he_times_saved(u.x, g.who, v_days[1]) < public.he_max_rescues() order by u.i);
      if cardinality(v_out) > 0 then
        title := '🚨 You''re out' || case when v_out @> v_in then '' else ' of ' || public.he_names(v_out) end || ' at 4:00 AM';
        v_parts := v_parts || ('Your missed ' || v_late || case when v_them then ' aren''t' else ' isn''t' end || ' sorted out. '
          || case when v_grace then 'If you did ' || case when v_them then 'them, log them' else 'it, log it' end || ' in the app before then'
                  when cardinality(v_open) > 0 then 'Only ' || public.he_some_friend(v_open, v_in) || ' can still save it'
                  else 'No skips or rescues are left for it' end);
      elsif v_grace or cardinality(v_open) > 0 then
        select sum(x.skips) into v_skips from (
          select distinct on (y.day) y.day, y.skips from unnest(v_due) d, jsonb_to_recordset(v_tonight -> 'games' -> (d || ':' || g.who) -> 'paid') as y (day date, skips int)
           order by y.day, y.skips desc) x where x.day = any(v_days);
        select array_agg(distinct r order by r) into v_rests
          from unnest(v_due) d, jsonb_to_recordset(v_tonight -> 'games' -> (d || ':' || g.who) -> 'paid') as x (day date, rests date[]), unnest(x.rests) r
         where x.day = any(v_days);
        title := '⏳ Last hours to sort out ' || v_late;
        v_parts := v_parts || (case when v_grace then 'If you did ' || v_late || ', log ' || case when v_them then 'them' else 'it' end || ' in the app before 4:00 AM. Otherwise '
                                    else 'Unless ' || public.he_some_friend(v_open, v_in) || ' saves ' || v_late || ' before 4:00 AM, ' end
          || case when v_rests is null then 'it uses up ' || v_skips || case when v_skips = 1 then ' skip' else ' skips' end
                  when v_rests = array[p_day] then 'today''s rest day goes to it'
                  else 'your rest day on ' || public.he_day_list(v_rests) || ' goes to it' end);
      end if;
    end if;

    v_done := coalesce(public.he_log_units(v_log), 0);
    v_need := public.he_mission_units(p_day, coalesce(v_log.mode, 'REGULAR'))
      + public.he_load_units(coalesce(v_log.rescue_carry_units, 0) + public.he_reserved_units(g.who, p_day, null));
    v_so_far := 'You''re at ' || public.he_fmt_units(coalesce(public.he_log_family(v_log), 'STRENGTH'), v_done) || ' of '
      || public.he_fmt_units(coalesce(public.he_log_family(v_log), 'STRENGTH'), v_need);
    -- Help that comes to nothing, because of them: not when the friend works out after all.
    if v_done < v_need or v_log.status = 'PENDING' then
      select coalesce(array_agg(f.display_name order by f.display_name), '{}') into v_friends
        from public.rescue_requests r join public.profiles f on f.id = r.target_user_id
       where r.savior_1_id = g.who and r.request_date = p_day and r.status = 'OPEN' and r.accepted_at is not null
         and v_tonight -> 'help' ->> r.id::text <> 'COMPLETED'
         and v_tonight -> 'games' -> (r.group_id || ':' || r.target_user_id) ->> 'status' not in ('CLEARED', 'SPECIAL_CLEARED');
    end if;

    if coalesce(v_log.status, 'PENDING') = 'PENDING' and (v_end ->> 'status' = 'MISSED' or cardinality(v_miss) > 0 or v_end ->> 'via' = 'auto_skip') then
      select coalesce(array_agg(distinct f.display_name order by f.display_name), '{}') into v_helpers
        from public.rescue_requests r join public.profiles f on f.id = r.savior_1_id
       where r.target_user_id = g.who and r.request_date = p_day and r.status = 'OPEN' and r.accepted_at is not null
         and v_tonight -> 'help' ->> r.id::text <> 'COMPLETED';
      title := coalesce(title, case when cardinality(v_helpers) = 0 then '⏰ You''re not done today' else '🤝 Your workout isn''t done yet' end);
      v_parts := v_parts || (case when cardinality(v_helpers) > 0 then array_to_string(v_helpers, ' and ')
                                         || case when cardinality(v_helpers) = 1 then ' hasn''t' else ' haven''t' end || ' done it for you so far. Do it yourself'
                                  when v_done = 0 then 'Today''s workout isn''t done yet: ' || public.he_target_text(g.who, least(p_day, date '2027-12-31')) || '. Finish'
                                  when v_done >= v_need then 'You''ve ticked all of today''s workout, but not finished it. Finish'
                                  else v_so_far || ' today. Finish' end || ' before 4:00 AM'
        || case when v_end ->> 'via' = 'auto_skip' then ', or it uses up ' || v_cost
                when cardinality(v_miss) = 0 then '' else ', or it is a missed day' || public.he_where(v_miss, v_in) end);
      if cardinality(v_friends) > 0 then
        v_parts := v_parts || (array_to_string(v_friends, ' and ') || case when cardinality(v_friends) = 1 then ' is' else ' are' end
          || ' counting on your help too');
      end if;
    elsif cardinality(v_friends) > 0 then
      title := coalesce(title, '🦸 ' || array_to_string(v_friends, ' and ') || case when cardinality(v_friends) = 1 then ' is' else ' are' end || ' counting on you');
      v_parts := v_parts || (v_so_far || ' with their workout. Finish before 4:00 AM, or your help doesn''t count');
    end if;
    -- PICTURE/VIDEO OFF. v_videos text[]: the groups that still need a video, since each has its own chat
    -- select array_agg(gr.name order by gr.created_at, gr.id) into v_videos
    --   from public.group_members m join public.groups gr on gr.id = m.group_id
    --   left join public.daily_logs l on l.group_id = m.group_id and l.user_id = m.user_id and l.log_date = p_day
    --  where m.user_id = g.who and gr.personal_of is null and not coalesce(l.video_posted, false)
    --    and m.group_id <> all(v_out) and v_tonight -> 'games' -> (m.group_id || ':' || g.who) ->> 'status' in ('CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'SAVED');
    -- if cardinality(v_videos) > 0 then
    --   title := coalesce(title, '📹 No GC picture/video yet');
    --   v_parts := v_parts || ('You can still send your GC picture/video to ' || array_to_string(v_videos, ' and ') || ' before 4:00 AM. Tick it off in the app');
    -- end if;
    continue when title is null;
    body := array_to_string(v_parts, '. ') || public.he_groups_line(public.he_names(v_in));
    return next;
  end loop;
end $$;

-- The morning after a day that closed unfinished: did they forget to log it, or did they rest? And how long there is to say so.
-- One message per person, the most urgent thing first. In "Just me" a missed day is only a missed day. What is so in only some of
-- their groups says in which.
drop function if exists public.he_missed_pushes(date);
create or replace function public.he_missed_pushes(p_day date)
returns table (user_id uuid, title text, body text) language plpgsql stable security definer set search_path = ''
as $$
declare
  g         record;
  p         public.group_players; -- a group of theirs with missed days to sort out
  v_log     public.daily_logs;
  v_day     text := to_char(p_day - 1, 'Mon FMDD');
  v_in      uuid[];               -- the groups they are still in
  v_out     uuid[];               -- those they are out of since this morning
  v_owe     uuid[];               -- those with missed days
  v_miss    uuid[];               -- those where yesterday is one
  v_open    uuid[];               -- those of them where a friend can still save it
  v_owed    date[];
  v_payable boolean;
  v_of      text;                 -- " of Gym Bros", when they are only out of some
  v_skips   int;
  v_titles  text[];
  v_parts   text[];
begin
  for g in
    select q.user_id as who, (array_agg(q.group_id order by gr.created_at, gr.id))[1] as home
      from public.group_players q join public.groups gr on gr.id = q.group_id
     where q.user_id in (select s.user_id from public.push_subscriptions s) and public.he_in_play(q.group_id, q.user_id)
     group by q.user_id
  loop
    user_id := g.who;
    v_titles := '{}'; v_parts := '{}';
    v_in := array(select public.he_playing(g.home, g.who));
    v_out := array(select q.group_id from public.group_players q
                    where q.user_id = g.who and q.status = 'ELIMINATED' and q.eliminated_at = (p_day + time '04:00') at time zone 'Asia/Manila'
                      and public.he_in_play(q.group_id, q.user_id));
    if cardinality(v_out) > 0 and cardinality(v_in) = 0 then
      v_titles := v_titles || '🍕 You''re out'::text;
      v_parts := v_parts || 'Your missed day wasn''t sorted out by 4:00 AM, so you owe libre food'::text;
    elsif cardinality(v_out) > 0 then
      v_titles := v_titles || ('🍕 You''re out of ' || public.he_names(v_out));
      v_parts := v_parts || ('Your missed day wasn''t sorted out there by 4:00 AM, so you owe them libre food. You''re still in ' || public.he_names(v_in));
    end if;

    select q.* into p from public.group_players q
     where q.user_id = g.who and q.group_id = any(v_in) and q.status in ('GRACE', 'LAST_CHANCE') order by q.grace_deadline_date limit 1;
    if found then
      v_owe := array(select u.x from unnest(v_in) with ordinality u (x, i) join public.group_players q on q.group_id = u.x and q.user_id = g.who
                      where q.grace_deadline_date = p.grace_deadline_date order by u.i);
      select array_agg(distinct d order by d) into v_owed from unnest(v_owe) x, unnest(public.he_owed(x, g.who)) d;
      v_miss := array(select u.x from unnest(v_owe) with ordinality u (x, i) where p_day - 1 = any(public.he_owed(u.x, g.who)) order by u.i);
      v_open := array(select u.x from unnest(v_miss) with ordinality u (x, i)
                       where public.he_times_saved(u.x, g.who, p_day - 1) < public.he_max_rescues() order by u.i);
      v_payable := public.he_plan_owed(v_owe[1], g.who, p.grace_deadline_date, v_owed) is not null;
      v_of := case when v_owe @> v_in then '' else ' of ' || public.he_names(v_owe) end;
      if p.status = 'LAST_CHANCE' and p.grace_start_date = p_day then
        v_titles := v_titles || '🚨 You missed yesterday'::text;
        v_parts := v_parts || case
          when cardinality(v_open) > 0 then 'There is no grace period left for ' || v_day || public.he_where(v_miss, v_in) || '. Ask ' || public.he_some_friend(v_open, v_in)
               || ' to save it before 4:00 AM tonight, or ' || case when v_payable then 'a scheduled skip pays for it' else 'you''re out' || v_of end
          when v_payable then 'Nobody can save ' || v_day || ' any more. Pick the scheduled skip that pays for it, before 4:00 AM tonight'
          else 'No skips or rescues are left for ' || v_day || ', so you''re out' || v_of || ' at 4:00 AM tonight' end;
      elsif p.status = 'GRACE' and p.grace_deadline_date = p_day + 1 then
        v_titles := v_titles || ('⏳ Last day to sort out ' || public.he_day_list(v_owed));
        v_parts := v_parts || ('If you did ' || case when cardinality(v_owed) > 1 then 'them, log them' else 'it, log it' end || ' in the app before 4:00 AM tonight. Otherwise '
          || case when v_payable then 'your skips pay for it' else 'you''re out' || v_of end);
      elsif p.status = 'GRACE' and cardinality(v_miss) > 0 then
        v_titles := v_titles || '⏳ You missed yesterday'::text;
        v_parts := v_parts || ('Forgot to log ' || v_day || '? You can still do that until ' || to_char(p.grace_deadline_date, 'Mon FMDD') || ', 4:00 AM. '
          || case when v_payable and cardinality(v_open) > 0 then 'If you didn''t work out, use a skip or ask ' || public.he_some_friend(v_open, v_in) || ' to save you today'
                  when v_payable then 'If you didn''t work out, use a skip'
                  when cardinality(v_open) > 0 then 'If you didn''t work out, ask ' || public.he_some_friend(v_open, v_in) || ' to save you today: you have no skips left'
                  else 'There are no skips or rescues left for it' end);
      end if;
    end if;

    select * into v_log from public.daily_logs l
     where l.group_id = public.he_lead(g.home, g.who, p_day - 1) and l.user_id = g.who and l.log_date = p_day - 1;
    if found and public.he_open_late(v_log, p_day) then
      v_skips := v_log.expiring_skips_used + v_log.banked_skips_used;
      v_titles := v_titles || '👀 Forgot to log yesterday?'::text;
      v_parts := v_parts || (v_skips || case when v_skips = 1 then ' skip covers ' else ' skips cover ' end || v_day || ' for now. If you worked out, log it in the app before '
        || to_char(public.he_late_until(p_day - 1), 'Mon FMDD') || ', 4:00 AM to get ' || case when v_skips = 1 then 'it' else 'them' end
        || ' back. If you rested, just leave it');
    end if;
    continue when cardinality(v_titles) = 0;
    title := v_titles[1];
    body := array_to_string(v_parts, '. ') || case
      when cardinality(v_in) = 0 then public.he_groups_line(public.he_names(v_out))
      when cardinality(v_out) > 0 and cardinality(v_titles) = 1 then '' -- it says so itself
      else public.he_groups_line(public.he_names(v_in)) end;
    return next;
  end loop;
end $$;

-- Friends who asked to have the day they missed yesterday saved, for whoever can still do that, with the groups it would count in.
create or replace function public.he_save_pushes(p_day date)
returns table (user_id uuid, title text, body text) language sql stable security definer set search_path = ''
as $$
  with asked as (
    select m.id as helper, f.display_name, h.in_groups
      from (select distinct l.user_id from public.daily_logs l where l.log_date = p_day - 1 and l.status = 'MISSED' and l.save_asked_at is not null) a
      join public.profiles f on f.id = a.user_id
     cross join lateral unnest(public.he_mates(a.user_id, false)) m (id)
     cross join lateral (select public.he_help_groups(public.he_shared_group(a.user_id, m.id), a.user_id, m.id, p_day - 1, true) as in_groups) h
     where m.id in (select s.user_id from public.push_subscriptions s) and cardinality(h.in_groups) > 0
       and public.he_times_given(m.id, p_day - 1) < public.he_max_rescues()
  )
  select a.helper, '🛟 ' || string_agg(a.display_name, ' and ' order by a.display_name) || case when count(*) = 1 then ' needs you' else ' need you' end,
         'You can save their missed ' || to_char(p_day - 1, 'Mon FMDD') || ' before 4:00 AM, once your own workout is done'
           || public.he_groups_line(case when count(*) = 1 then min(public.he_names(a.in_groups))
                else string_agg(a.display_name || ': ' || public.he_names(a.in_groups), '. ' order by a.display_name) end)
    from asked a group by a.helper
$$;

-- Special Events, Boss Days and the start of the challenge: 7 days, 3 days and 1 day before, and on the day itself.
create or replace function public.he_event_pushes(p_user uuid, p_day date)
returns table (key text, title text, body text, event_day date) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_last  date := (date_trunc('month', p_day::timestamp) + interval '1 month' - interval '1 day')::date;
  v_when  text;
  v_wait  int;
begin
  -- Only for whoever is still in the game somewhere.
  if not exists (select 1 from public.group_players p
                  where p.user_id = p_user and p.status <> 'ELIMINATED' and public.he_in_play(p.group_id, p_user)) then return; end if;
  for event_day in
    select d from unnest(array[date '2027-01-01', date '2027-04-10', date '2027-07-19', date '2027-10-27']) d
    union
    select v_last where p_day between date '2027-01-01' and date '2027-12-31'
    order by 1
  loop
    v_wait := event_day - p_day;
    continue when v_wait not in (0, 1, 3, 7);
    continue when exists (select 1 from public.daily_logs l
                           where l.user_id = p_user and l.log_date = event_day and l.status in ('CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'SAVED'));
    v_when := case v_wait when 0 then 'today' when 1 then 'tomorrow'
                          else 'in ' || v_wait || ' days (' || to_char(event_day, 'Dy, Mon FMDD') || ')' end;
    if event_day = date '2027-01-01' then
      key := 'start:' || v_wait;
      title := '🚀 The challenge starts ' || v_when;
      body := 'Day 1 is ' || public.he_target_text(p_user, event_day);
    elsif public.he_is_special_event(event_day) then
      key := 'special:' || extract(doy from event_day) || ':' || v_wait;
      title := '⭐ Day ' || extract(doy from event_day) || ' Special Event ' || v_when;
      body := extract(doy from event_day) || ' push-ups for +3 reserved skips';
    else
      key := 'boss:' || event_day || ':' || v_wait;
      title := '🔒 ' || case when event_day = date '2027-12-31' then 'Final ' else '' end || 'Boss Day ' || v_when;
      body := public.he_target_text(p_user, event_day) || '. Resting costs ' || public.he_skip_cost(event_day) || ' skips';
    end if;
    return next;
  end loop;
end $$;

-- Everything due at a moment, for everyone with a phone to send it to. From 8:00 AM to noon the day they missed, the event
-- days ahead, and once it is all over who won. From 9:00 PM on what isn't done yet, and once more from 11:00 PM on; and friends who asked to be saved.
create or replace function public.he_due_pushes(p_now timestamptz)
returns table (user_id uuid, key text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := public.he_effective_today(p_now);
  v_clock interval := (p_now at time zone 'Asia/Manila') - v_today::timestamp; -- since midnight, past 24 hours until 4:00 AM
begin
  if v_clock >= interval '8 hours' and v_clock < interval '12 hours' then
    return query
      select x.user_id, 'missed:' || v_today, x.title, x.body, '/#today', 'missed' from public.he_missed_pushes(v_today) x
      union all
      select p.user_id, e.key, e.title, e.body, '/#calendar?date=' || e.event_day || '&friend=you', split_part(e.key, ':', 1)
        from (select distinct s.user_id from public.push_subscriptions s) p, public.he_event_pushes(p.user_id, v_today) e
      union all
      select distinct s.user_id, 'results', '🏁 The challenge is over', 'See who won' || public.he_groups_line(public.he_group_names(s.user_id)), '/#friends', 'results'
        from public.push_subscriptions s where v_today > date '2027-12-31' and public.he_group_count(s.user_id) > 0;
  elsif v_clock >= interval '21 hours' then
    return query
      select x.user_id, case when v_clock >= interval '23 hours' then 'late:' else 'evening:' end || v_today, x.title, x.body, '/#today', 'evening'
        from public.he_evening_pushes(v_today) x
      union all
      select x.user_id, 'save:' || v_today, x.title, x.body, '/#friends', 'save' from public.he_save_pushes(v_today) x;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 8. Client RPCs (SECURITY DEFINER, auth.uid(), FOR UPDATE row locks)
-- -----------------------------------------------------------------------------

-- ---- Friend groups ----------------------------------------------------------
create or replace function public.create_group(p_name text, p_emoji text default '🏆')
returns public.groups language plpgsql security definer set search_path = ''
as $$
declare
  v_me   public.profiles;
  v_home uuid;
  v_name text := trim(coalesce(p_name, ''));
  g      public.groups;
begin
  v_me := public.he_me();
  v_home := public.he_game_home(v_me.id);
  if char_length(v_name) not between 1 and 40 then raise exception 'Group name must be 1–40 characters'; end if;
  perform public.he_require_group_slot(v_me.id);
  loop
    insert into public.groups (name, emoji, invite_code, created_by)
    values (v_name, coalesce(nullif(trim(p_emoji), ''), '🏆'), public.he_new_invite_code(), v_me.id)
    on conflict (invite_code) do nothing
    returning * into g;
    exit when found; -- else: that code is taken, draw another
  end loop;
  insert into public.group_members (group_id, user_id, role) values (g.id, v_me.id, 'owner');
  perform public.he_enter_group(g.id, v_me.id, v_home);
  return g;
end $$;

-- Joining twice is fine. Spaces, hyphens and lowercase in the code are fine too. Whoever is in a group already, or was in
-- one before, brings their game along (he_enter_group).
create or replace function public.join_group_by_code(p_invite_code text)
returns public.groups language plpgsql security definer set search_path = ''
as $$
declare
  v_me   public.profiles;
  v_home uuid;
  g      public.groups;
begin
  v_me := public.he_me();
  v_home := public.he_game_home(v_me.id);
  select * into g from public.groups
   where invite_code = upper(regexp_replace(coalesce(p_invite_code, ''), '[[:space:]-]', '', 'g'))
     and personal_of is null
     for no key update;
  if not found then raise exception 'No group found for that invite code'; end if;
  if public.he_in_group(g.id, v_me.id) then return g; end if;
  perform public.he_require_group_slot(v_me.id);
  insert into public.group_members (group_id, user_id) values (g.id, v_me.id) on conflict do nothing;
  perform public.he_notify('MEMBER_JOINED', g.id, v_me.id, array_remove(public.he_members(g.id), v_me.id), null);
  perform public.he_enter_group(g.id, v_me.id, v_home);
  return g;
end $$;

-- The last owner hands over to the earliest-joined member. When the last member goes, the group is gone for everyone: nobody can
-- see it, and its code is one that join_group_by_code can't match. Its rows stay, because the game of whoever left it goes on
-- from there when they join another group (he_game_home).
create or replace function public.leave_group(p_group_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me    public.profiles;
  v_owner uuid;
begin
  v_me := public.he_me();
  perform 1 from public.groups where id = p_group_id for update;
  if not public.he_in_group(p_group_id, v_me.id) or public.he_is_personal(p_group_id) then
    raise exception 'You are not in this group';
  end if;
  perform public.he_end_membership(p_group_id, v_me.id);
  perform public.he_notify('MEMBER_LEFT', p_group_id, v_me.id, public.he_members(p_group_id), null, null,
    jsonb_build_object('name', v_me.display_name));
  if not exists (select 1 from public.group_members where group_id = p_group_id) then
    update public.groups set invite_code = 'gone-' || id where id = p_group_id;
  elsif not exists (select 1 from public.group_members where group_id = p_group_id and role = 'owner') then
    update public.group_members set role = 'owner'
     where group_id = p_group_id
       and user_id = (select m.user_id from public.group_members m
                       where m.group_id = p_group_id order by m.joined_at, m.user_id limit 1)
    returning user_id into v_owner;
    perform public.he_notify('NEW_OWNER', p_group_id, v_me.id, array[v_owner], null, null, jsonb_build_object('name', v_me.display_name));
  end if;
end $$;

create or replace function public.rename_group(p_group_id uuid, p_name text, p_emoji text)
returns public.groups language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  g      public.groups;
begin
  perform public.he_require_owner(p_group_id);
  if char_length(v_name) not between 1 and 40 then raise exception 'Group name must be 1–40 characters'; end if;
  update public.groups set name = v_name, emoji = coalesce(nullif(trim(p_emoji), ''), emoji)
   where id = p_group_id returning * into g;
  return g;
end $$;

-- The old code and every link made from it stop working.
create or replace function public.regenerate_invite_code(p_group_id uuid)
returns public.groups language plpgsql security definer set search_path = ''
as $$
declare
  v_code text;
  g      public.groups;
begin
  perform public.he_require_owner(p_group_id);
  loop
    v_code := public.he_new_invite_code();
    exit when not exists (select 1 from public.groups where invite_code = v_code);
  end loop;
  update public.groups set invite_code = v_code where id = p_group_id returning * into g;
  return g;
end $$;

-- They can't read this group any more, so they are told in their own "Just me".
create or replace function public.remove_group_member(p_group_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.he_require_owner(p_group_id);
  if p_user_id = (select auth.uid()) then raise exception 'Use Leave group to remove yourself'; end if;
  if not public.he_in_group(p_group_id, p_user_id) then raise exception 'That person is not in this group'; end if;
  perform public.he_end_membership(p_group_id, p_user_id);
  perform public.he_notify('MEMBER_LEFT', p_group_id, p_user_id, array_remove(public.he_members(p_group_id), (select auth.uid())), null, null,
    (select jsonb_build_object('name', p.display_name) from public.profiles p where p.id = p_user_id));
  perform public.he_notify('REMOVED', mine.id, null, array[p_user_id], null, null, jsonb_build_object('name', g.name))
     from public.groups mine, public.groups g where mine.personal_of = p_user_id and g.id = p_group_id;
end $$;

-- ---- Skips, workouts and rescues ----------------------------------------------

-- Only older versions of the app call this: each month's skips come by themselves when it begins (he_catch_up).
create or replace function public.ensure_wallets_for_month(p_year_month text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.he_me();
end $$;

-- Save progress (p_mark_finished = false keeps PENDING for split sets) or finish the day. It counts in all your groups, also where a
-- friend has saved the day: your own workout is worth more than that. Once it is saved in every group there is nothing left to do.
-- A finished day can be changed at any time, also long after it is over: other exercises, more or less of them, as long as they
-- still cover the day and any friend's that was done on top of it. It stays finished, and what it paid or cost stays too.
-- p_day_type: do the Regular workout as STRENGTH or CARDIO_CORE (null = what the day is, see set_day_type).
-- The Special Event doesn't look at it.
-- p_is_special_event: Days 100/200/300 only — the day number in push-ups (push-ups only,
-- no pull-ups or squats) for a flat +3 reserved skips (once). The mode can change while PENDING and locks once the day is
-- finished (undo_workout opens it again). Not for a day from before they joined (he_can_catch_up): that one can be logged at any
-- time, as the Regular workout. Finishing always needs exactly 1× (plus any friend you carry): no 2× farming.
-- p_also_group_ids does nothing any more: only versions of the app from when every group was a game of its own send it.
-- Whoever is out can go on logging workouts for fun, without the Special Event's skips.
create or replace function public.log_workout(
  p_group_id         uuid,
  p_date             date,
  p_day_type         text    default null,
  p_pullups          int     default 0,
  p_pushups          int     default 0,
  p_squats           int     default 0,
  p_distance_km      numeric default 0,
  p_plank_seconds    int     default 0,
  p_jumps            int     default 0,
  p_is_special_event boolean default false,
  p_video_posted     boolean default null,
  p_note             text    default null,
  p_mark_finished    boolean default false,
  p_also_group_ids   uuid[]  default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me        public.group_players;
  v_log       public.daily_logs;
  v_mode      text := case when coalesce(p_is_special_event, false) then 'SPECIAL_EVENT' else 'REGULAR' end;
  v_pull      int := coalesce(p_pullups, 0);
  v_push      int := coalesce(p_pushups, 0);
  v_squat     int := coalesce(p_squats, 0);
  v_dist      numeric := round(coalesce(p_distance_km, 0), 1);
  v_plank     int := coalesce(p_plank_seconds, 0);
  v_jumps     int := coalesce(p_jumps, 0);
  v_type      text;
  v_family    text;
  v_req       int;
  v_units     int;
  v_need      int;
  v_finishing boolean := coalesce(p_mark_finished, false);
  v_done      boolean;
  v_early     boolean; -- from before they joined
  v_result    jsonb;
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  select * into v_log from public.daily_logs where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
  v_done := coalesce(v_log.status in ('CLEARED', 'SPECIAL_CLEARED'), false);
  if v_mode = 'SPECIAL_EVENT' and not v_done then perform public.he_require_active(v_me); end if;
  v_early := public.he_can_catch_up(v_me.joined_at, p_date);
  if not v_done and not v_early and not coalesce(public.he_can_plan_date(p_date), false) then
    raise exception 'You can only plan today or a future challenge day';
  end if;
  if v_mode = 'SPECIAL_EVENT' and v_early and not v_done then
    raise exception 'That day was before you joined, so only the Regular workout counts';
  end if;
  if v_log.resolved_via = 'elsewhere' then raise exception 'You did that day outside your groups, so there is nothing to change'; end if;
  if v_mode = 'SPECIAL_EVENT' and not public.he_is_special_event(p_date) then
    raise exception 'Special Event is only on Days 100, 200 and 300';
  end if;
  if p_day_type not in ('STRENGTH', 'CARDIO_CORE') then raise exception 'Pick strength or cardio'; end if;
  if least(v_pull, v_push, v_squat, v_plank, v_jumps) < 0 or v_dist < 0 then raise exception 'Values must be zero or more'; end if;
  if greatest(v_pull, v_push, v_squat, v_plank, v_jumps) > 99999 or v_dist > 9999.9 then
    raise exception 'That is a suspicious amount of exercise';
  end if;

  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date for update;
  v_type := case when v_mode = 'REGULAR' then coalesce(p_day_type, v_log.day_type) else v_log.day_type end;

  v_family := public.he_mission_family(v_type, v_mode,
                public.he_strength_units(v_pull, v_push, v_squat),
                public.he_cardio_units(v_dist, v_plank, v_jumps));
  -- The Special Event can't be split: push-ups only (refused rather than silently dropped).
  if v_mode = 'SPECIAL_EVENT' and v_family = 'STRENGTH' and (v_pull > 0 or v_squat > 0 or v_dist > 0 or v_plank > 0 or v_jumps > 0) then
    raise exception 'The Special Event is push-ups only — nothing else can be mixed in';
  end if;
  v_units := public.he_units(v_pull, v_push, v_squat, v_dist, v_plank, v_jumps);
  v_req := public.he_mission_units(p_date, v_mode);

  if v_log.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception 'This day is already %', public.he_status_word(v_log.status);
  end if;
  if v_done and v_log.mode <> v_mode then
    raise exception 'You finished this day with the %. Undo it first to switch',
      case when v_log.mode = 'SPECIAL_EVENT' then 'Special Event' else 'Regular workout' end;
  end if;
  if v_finishing and v_log.skip_planned then
    raise exception 'Untick your skip before finishing this workout';
  end if;
  if not v_done and p_date > public.he_today() and not public.he_can_log_date(p_date) and (v_finishing or p_video_posted is not null) then
    raise exception 'Future days can only have workout progress planned';
  end if;
  if v_mode = 'SPECIAL_EVENT' and (v_log.rescue_carry_units > 0 or public.he_is_helping(v_me.user_id, p_date)) then
    raise exception 'You''re helping a friend that day, which uses the Regular workout, so the Special Event is off';
  end if;

  v_finishing := v_finishing or v_done;
  v_need := v_req + public.he_load_units(v_log.rescue_carry_units);
  if v_finishing and v_units < v_need then
    raise exception 'Not enough yet — % / %', public.he_fmt_units(v_family, v_units), public.he_fmt_units(v_family, v_need);
  end if;

  update public.daily_logs
     set day_type = v_type, mode = v_mode, pullups = v_pull, pushups = v_push, squats = v_squat,
         distance_km = v_dist, plank_seconds = v_plank, jumps = v_jumps,
         video_posted = coalesce(p_video_posted, video_posted),
         note = case when p_note is null then note else nullif(left(trim(p_note), 280), '') end
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;

  if v_finishing and not v_done then
    v_result := public.he_finish_log(p_group_id, v_me.user_id, p_date);
  else
    v_result := jsonb_build_object('status', v_log.status, 'special_bonus', 0);
  end if;
  return v_result || jsonb_build_object('units', v_units, 'required', v_req, 'also', '[]'::jsonb);
end $$;

-- Take back FINISHED, at any time. What was ticked stays on the day, and what the workout paid is taken back: the Special Event's
-- skips, and those of a perfect month that isn't one any more. While the day is open that is all, and it can be finished again. Once it
-- is over, it takes the skips a rest day would (he_skip_funds), and there have to be enough: nobody can undo themself out of the
-- game. Within the 3 full days for logging late it is like a day that closed unfinished, so that brings them back.
-- Refused for a day with a friend's workout on top of it, which counts on this one. That one can still be changed (log_workout).
-- Twin of undoCost in src/lib/harderEveryday.ts.
create or replace function public.undo_workout(p_group_id uuid, p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me      public.group_players;
  v_log     public.daily_logs;
  v_last    date := date_trunc('month', p_date::timestamp)::date + public.he_days_in_month(p_date) - 1;
  v_special int;
  v_perfect int;
  v_over    boolean := p_date < public.he_today();
  v_late    boolean := public.he_today() < public.he_late_until(p_date);
  v_exp     int := 0;
  v_bank    int := 0;
  v_spare   int;
  v_saved   boolean; -- friends had saved it in every group: then it goes back to that
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  v_saved := public.he_saved_in(p_group_id, v_me.user_id, p_date);
  select * into v_log from public.daily_logs where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
  if not coalesce(v_log.status in ('CLEARED', 'SPECIAL_CLEARED'), false) then raise exception 'There is no finished workout on that day'; end if;
  if v_log.resolved_via = 'elsewhere' then raise exception 'You did that day outside your groups, so there is nothing to undo'; end if;
  if v_log.rescue_carry_units > 0
     or exists (select 1 from public.rescue_requests r
                 where r.savior_1_id = v_me.user_id and r.late and r.status = 'COMPLETED' and r.request_date = p_date - 1) then
    raise exception 'You did a friend''s workout on top of this one, so it can''t be undone. You can still change it';
  end if;
  v_special := greatest(0, public.he_bonus_paid(p_group_id, v_me.user_id, p_date, 'SPECIAL_EVENT_BONUS'));
  v_perfect := greatest(0, public.he_bonus_paid(p_group_id, v_me.user_id, v_last, 'PERFECT_MONTH'));

  -- Nothing is owed for a day before their first one.
  if v_over and p_date >= public.he_first_day(v_me.joined_at) and not v_saved then
    perform public.he_require_active(v_me);
    select * into v_exp, v_bank, v_spare from public.he_skip_funds(p_group_id, v_me.user_id, p_date, null);
    if v_spare < 0 then
      raise exception 'Undoing this takes % and you''re % short. You can still change what you did',
        public.he_skip_cost(p_date) || case when public.he_skip_cost(p_date) = 1 then ' skip,' else ' skips,' end, -v_spare;
    end if;
  else
    v_spare := v_me.banked_skips;
  end if;
  if v_spare < v_special + v_perfect then
    raise exception 'You have used the reserved skips this workout earned you, so it can''t be undone. You can still change what you did';
  end if;

  update public.monthly_wallets set expiring_skips_left = expiring_skips_left - v_exp
   where group_id = p_group_id and user_id = v_me.user_id and year_month = to_char(p_date, 'YYYY-MM') and v_exp > 0;
  update public.group_players set banked_skips = banked_skips - v_bank - v_special - v_perfect
   where group_id = p_group_id and user_id = v_me.user_id and v_bank + v_special + v_perfect > 0;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
  select p_group_id, v_me.user_id, x.day, x.bucket, -x.n, x.reason
    from (values (p_date, 'BANKED', v_special, 'SPECIAL_EVENT_BONUS'), (v_last, 'BANKED', v_perfect, 'PERFECT_MONTH'),
                 (p_date, 'EXPIRING', v_exp, case when public.he_skip_cost(p_date) > 1 then 'SKIP_BOSS_DAY' else 'SKIP_DAY' end),
                 (p_date, 'BANKED', v_bank, case when public.he_skip_cost(p_date) > 1 then 'SKIP_BOSS_DAY' else 'SKIP_DAY' end)) x (day, bucket, n, reason)
   where x.n > 0;
  update public.daily_logs
     set status = case when v_saved then 'SAVED' when v_exp + v_bank > 0 then 'SKIPPED' else 'PENDING' end,
         resolved_via = case when v_saved then 'rescue' when v_exp + v_bank = 0 then null when v_late then 'auto_skip' else 'skip' end,
         mode = case when v_over or v_saved then 'REGULAR' else mode end, skip_planned = false, grace_note = null,
         expiring_skips_used = v_exp, banked_skips_used = v_bank, finished_at = case when v_saved or v_exp + v_bank > 0 then now() end
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
  return jsonb_build_object('expiring_used', v_exp, 'banked_used', v_bank, 'taken_back', v_special + v_perfect);
end $$;

-- Rest day: 3 skips on a Boss Day, 1 on Days 100/200/300 and normal days; expiring first.
create or replace function public.use_skip(p_group_id uuid, p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  perform public.he_require_active(v_me);
  -- Not yet on the day that opened at midnight: it can be scheduled, and is paid when it closes.
  if p_date is distinct from public.he_today() or not public.he_can_log_date(p_date) then
    raise exception 'You can only skip today, until 4:00 AM (Asia/Manila)';
  end if;
  if public.he_is_helping(v_me.user_id, p_date) then
    raise exception 'You''re helping a friend that day. Step out of that before you rest';
  end if;
  return public.he_spend_skip(p_group_id, v_me.user_id, p_date, 'skip');
end $$;

-- Schedule a rest day, or call it off. Nothing is paid until the day closes (he_held_skips).
create or replace function public.set_skip_planned(p_group_id uuid, p_date date, p_planned boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  perform public.he_require_active(v_me);
  if not public.he_can_plan_date(p_date) then raise exception 'You can only plan a skip for today or a future challenge day'; end if;
  if p_planned and public.he_is_helping(v_me.user_id, p_date) then
    raise exception 'You''re helping a friend that day. Step out of that before you rest';
  end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  update public.daily_logs
     set skip_planned = coalesce(p_planned, false), pulled_for = case when p_planned then null else pulled_for end
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date and status = 'PENDING';
  if not found then raise exception 'This day is already settled'; end if;
end $$;

-- Make one of your days, today or later or from before you joined, strength or cardio. What is logged on it stays, so switching back loses nothing. A
-- day that was on the Special Event is a Regular one again. Whoever is out can do it too, for the workouts they log for fun.
create or replace function public.set_day_type(p_group_id uuid, p_date date, p_type text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  if p_type is null or p_type not in ('STRENGTH', 'CARDIO_CORE') then raise exception 'Pick strength or cardio'; end if;
  if not public.he_can_plan_date(p_date) and not public.he_can_catch_up(v_me.joined_at, p_date) then
    raise exception 'You can only switch today or a future challenge day';
  end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  update public.daily_logs set day_type = p_type, mode = 'REGULAR'
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date and status = 'PENDING';
  if not found then raise exception 'This day is already settled'; end if;
end $$;

-- What your days are from now on, in all your groups: push-ups every day (STRENGTH), or strength and cardio every other day
-- (ALTERNATE). Open days that differ from the plan so far were switched by hand: they stay, and so does any with a workout on it.
create or replace function public.set_day_plan(p_plan text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  if p_plan is null or p_plan not in ('STRENGTH', 'ALTERNATE') then raise exception 'Pick push-ups every day or every other day'; end if;
  select * into v_me from public.profiles where id = v_me.id for update;
  update public.profiles set day_plan = p_plan where id = v_me.id;
  update public.daily_logs l set day_type = public.he_plan_type(p_plan, l.log_date)
   where l.user_id = v_me.id and l.status = 'PENDING' and l.log_date >= public.he_today()
     and l.day_type = public.he_plan_type(v_me.day_plan, l.log_date)
     and l.day_type <> public.he_plan_type(p_plan, l.log_date)
     and public.he_strength_units(l.pullups, l.pushups, l.squats) = 0
     and public.he_cardio_units(l.distance_km, l.plank_seconds, l.jumps) = 0;
end $$;

-- The group chat video check-in: today's, or that of any settled day before it. It is never too late. PICTURE/VIDEO OFF: only copies of the
-- app that are still on an older version call it.
create or replace function public.set_video_posted(p_group_id uuid, p_date date, p_posted boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me   public.group_players;
  v_open boolean := coalesce(public.he_can_log_date(p_date), false);
begin
  v_me := public.he_my_player(p_group_id);
  -- PICTURE/VIDEO OFF, for the bonus: perform 1 from public.group_players where group_id = p_group_id and user_id = v_me.user_id for update;
  if v_open then
    insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  end if;
  update public.daily_logs set video_posted = coalesce(p_posted, false)
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date
     and (v_open or log_date < public.he_today()) and (v_open or status <> 'PENDING') and status <> 'MISSED';
  if not found then raise exception 'There is no workout on that day to post a picture/video of'; end if;
  -- PICTURE/VIDEO OFF: perform public.he_award_video_month(p_group_id, v_me.user_id, p_date);
end $$;

-- They did the workout, it just wasn't logged by 4:00 AM. For a missed day while the grace period runs (a last chance can't be
-- cleared this way), and for one that skips cover for now: those come back. It takes a note, or a comment that is on
-- that day already. PICTURE/VIDEO OFF: or the proof in the group chat. p_proof_posted is only still there for the app, and does nothing.
create or replace function public.self_clear_grace_day(p_group_id uuid, p_date date, p_note text, p_proof_posted boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me      public.group_players;
  v_log     public.daily_logs;
  v_note    text := nullif(btrim(p_note, E' \t\r\n'), '');
  -- PICTURE/VIDEO OFF: v_proof   boolean := coalesce(p_proof_posted, false);
  v_covered boolean;
  v_last    date := date_trunc('month', p_date::timestamp)::date + public.he_days_in_month(p_date) - 1;
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  select * into v_me from public.group_players where group_id = p_group_id and user_id = v_me.user_id for update;
  select * into v_log from public.daily_logs where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date for update;
  v_covered := public.he_open_late(v_log, public.he_today());
  if not v_covered and v_me.status = 'LAST_CHANCE' then
    raise exception 'That month has no grace period left: only a skip or a friend can still save this day';
  end if;
  perform public.he_require_active(v_me);
  -- PICTURE/VIDEO OFF: if not v_proof and …
  if greatest(char_length(v_note), char_length(btrim(v_log.comment, E' \t\r\n')), 0) < 3 then
    raise exception 'Write a short note (at least 3 characters)';
  end if;
  if not v_covered and not coalesce(p_date = any(public.he_owed(p_group_id, v_me.user_id)), false) then
    raise exception 'That day doesn''t need clearing';
  end if;
  if v_covered then
    update public.monthly_wallets set expiring_skips_left = expiring_skips_left + v_log.expiring_skips_used
     where group_id = p_group_id and user_id = v_me.user_id and year_month = to_char(p_date, 'YYYY-MM');
    update public.group_players set banked_skips = banked_skips + v_log.banked_skips_used
     where group_id = p_group_id and user_id = v_me.user_id;
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
    select p_group_id, v_me.user_id, p_date, x.bucket, x.n, 'SKIP_RETURNED'
      from (values ('EXPIRING', v_log.expiring_skips_used), ('BANKED', v_log.banked_skips_used)) x (bucket, n) where x.n > 0;
  end if;
  update public.daily_logs
     set status = 'CLEARED', resolved_via = 'grace_self', mode = 'REGULAR', grace_note = left(v_note, 280),
         -- PICTURE/VIDEO OFF: video_posted = video_posted or v_proof,
         expiring_skips_used = 0, banked_skips_used = 0, finished_at = now()
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
  perform public.he_close_own_request(v_me.user_id, p_date);
  perform public.he_back_if_clear(v_me.user_id);
  -- The month may have closed without its perfect-month bonus, just because of this day.
  if v_me.settled_through >= v_last then perform public.he_award_perfect_month(p_group_id, v_me.user_id, v_last); end if;
  -- PICTURE/VIDEO OFF: perform public.he_award_video_month(p_group_id, v_me.user_id, p_date);
end $$;

-- They rested on a day that skips cover for now, so those are spent and there is nothing left to log.
create or replace function public.keep_auto_skip(p_group_id uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  perform public.he_require_active(v_me);
  update public.daily_logs l set resolved_via = 'skip'
   where l.group_id = p_group_id and l.user_id = v_me.user_id and l.log_date = p_date and public.he_open_late(l, public.he_today());
  if not found then raise exception 'That day is settled already'; end if;
end $$;

-- A skip for a missed day, before its cutoff: free ones, and those of the scheduled rest days in p_cancel, which are normal
-- workout days again (he_skip_funds). Twin of fundsForMissed and payForMissed in src/lib/harderEveryday.ts.
create or replace function public.pay_missed_day(p_group_id uuid, p_date date, p_cancel date[] default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me    public.group_players;
  v_month text := to_char(p_date, 'YYYY-MM');
  v_exp   int;
  v_bank  int;
  v_spare int;
begin
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  select * into v_me from public.group_players where group_id = p_group_id and user_id = v_me.user_id for update;
  perform public.he_require_active(v_me);
  perform 1 from public.daily_logs where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date for update;
  if not coalesce(p_date = any(public.he_owed(p_group_id, v_me.user_id)), false) then raise exception 'That day doesn''t need a skip any more'; end if;
  if exists (select 1 from unnest(p_cancel) d
              where not exists (select 1 from public.daily_logs l
                                 where l.group_id in (select public.he_playing(p_group_id, v_me.user_id)) and l.user_id = v_me.user_id and l.log_date = d
                                   and l.log_date >= public.he_today() and l.status = 'PENDING' and l.skip_planned)) then
    raise exception 'One of those rest days isn''t scheduled any more';
  end if;

  select * into v_exp, v_bank, v_spare from public.he_skip_funds(p_group_id, v_me.user_id, p_date, p_cancel);
  if v_spare < 0 then
    raise exception 'You''re % short for that day', -v_spare || case when v_spare = -1 then ' skip' else ' skips' end;
  end if;

  update public.monthly_wallets set expiring_skips_left = expiring_skips_left - v_exp
   where group_id = p_group_id and user_id = v_me.user_id and year_month = v_month;
  update public.group_players set banked_skips = banked_skips - v_bank where group_id = p_group_id and user_id = v_me.user_id;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
  select p_group_id, v_me.user_id, p_date, x.bucket, -x.n, case when public.he_skip_cost(p_date) > 1 then 'SKIP_BOSS_DAY' else 'SKIP_DAY' end
    from (values ('EXPIRING', v_exp), ('BANKED', v_bank)) x (bucket, n) where x.n > 0;
  update public.daily_logs set skip_planned = false
   where group_id = p_group_id and user_id = v_me.user_id and log_date = any(p_cancel);
  update public.daily_logs
     set status = 'SKIPPED', resolved_via = 'missed_skip', expiring_skips_used = v_exp, banked_skips_used = v_bank, finished_at = now()
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
  perform public.he_close_own_request(v_me.user_id, p_date);
  perform public.he_back_if_clear(v_me.user_id);
  -- PICTURE/VIDEO OFF: perform public.he_award_video_month(p_group_id, v_me.user_id, p_date);
end $$;

-- Ask your friends to save the day you missed yesterday (rescue_missed_day): everyone in the groups where it isn't saved yet. The bell
-- rings once for each of them.
create or replace function public.ask_to_save(p_group_id uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.group_players;
  v_asked  timestamptz;
  v_groups uuid[];
begin
  if p_group_id is null or public.he_is_personal(p_group_id) then raise exception 'Pick a group to ask for help in'; end if;
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  perform public.he_require_active(v_me);
  select l.save_asked_at into v_asked from public.daily_logs l
   where l.group_id = p_group_id and l.user_id = v_me.user_id and l.log_date = p_date and l.log_date = public.he_today() - 1
     and l.log_date = any(public.he_owed(p_group_id, v_me.user_id)) for update;
  if not found then raise exception 'A missed day can only be saved on the day after it, until 4:00 AM'; end if;
  v_groups := public.he_require_help(p_group_id, v_me.user_id, null, p_date, true);
  if v_asked is not null then return; end if;
  update public.daily_logs set save_asked_at = now() where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
  perform public.he_notify('HELP_ASKED', null, v_me.user_id, public.he_helpers(v_groups, v_me.user_id), p_date, null, null, v_groups);
end $$;

-- Who did how much in each group, for the list of winners once the year is over: a day someone worked out, on time or logged late, is worth its
-- number in points, and a Special Event the day of the year. What they did on top of that adds nothing, and rests, missed days and days a
-- friend did are worth nothing. So whoever rested least is first. Runs with the caller's own rights: only their groups.
-- Twin of resultsOf in src/lib/harderEveryday.ts.
create or replace function public.challenge_results()
returns table (group_id uuid, user_id uuid, points int, workouts int, rests int, saved int, missed int)
language sql stable set search_path = ''
as $$
  select l.group_id, l.user_id,
         coalesce(sum(public.he_mission_target(l.log_date, l.mode)) filter (where l.status in ('CLEARED', 'SPECIAL_CLEARED')), 0)::int,
         (count(*) filter (where l.status in ('CLEARED', 'SPECIAL_CLEARED')))::int,
         (count(*) filter (where l.status = 'SKIPPED'))::int,
         (count(*) filter (where l.status = 'SAVED'))::int,
         (count(*) filter (where l.status = 'MISSED'))::int
    from public.daily_logs l group by l.group_id, l.user_id
$$;

-- Verified videos per player: settled days with their video, and how many of them in a row up to now. The first one without
-- starts the streak over, but p_today can't break it yet. Missed days don't count either way, nor do workouts from a time
-- they were away. Runs with the caller's own rights: only their groups. Twin of videoStats in src/lib/harderEveryday.ts.
create or replace function public.video_stats(p_today date)
returns table (group_id uuid, user_id uuid, verified int, streak int)
language sql stable set search_path = ''
as $$
  with days as (
    select l.group_id, l.user_id, l.log_date, l.video_posted,
           max(case when not l.video_posted and l.log_date < p_today then l.log_date end) over (partition by l.group_id, l.user_id) as gap
      from public.daily_logs l
     where l.status in ('CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'SAVED')
       and l.resolved_via is distinct from 'elsewhere' and l.log_date <= p_today + 1 -- the day that opened at midnight
  )
  select d.group_id, d.user_id, count(*)::int, (count(*) filter (where d.gap is null or d.log_date > d.gap))::int
    from days d where d.video_posted
   group by d.group_id, d.user_id
$$;

-- Your own comment on any day, past or future, even once you're out. It never changes the game.
-- Twin of COMMENT_MAX in src/lib/types.ts: 2000 characters.
create or replace function public.set_day_comment(p_group_id uuid, p_date date, p_comment text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me   public.group_players;
  v_text text := nullif(btrim(p_comment, E' \t\r\n'), '');
begin
  v_me := public.he_my_player(p_group_id);
  if p_date is null or p_date not between date '2027-01-01' and date '2027-12-31' then raise exception 'Pick a day in 2027'; end if;
  if char_length(v_text) > 2000 then raise exception 'Keep it under 2000 characters'; end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  update public.daily_logs set comment = v_text
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
end $$;

-- Bring earlier solo guest days into "Just me" when someone signs in or signs up on a browser that has guest logs.
-- Only past days (< he_today()) go here: today and future days go through the normal RPCs. Never overwrites a settled day,
-- never writes to a friend group, and never back-fills a date from when they were already in any friend group.
create or replace function public.import_guest_history(p_logs jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me       public.profiles;
  v_personal uuid;
  v_item     jsonb;
  v_date     date;
  v_type     text;
  v_mode     text;
  v_status   text;
  v_via      text;
  v_pull     int;
  v_push     int;
  v_squat    int;
  v_dist     numeric;
  v_plank    int;
  v_jumps    int;
  v_exp      int;
  v_bank     int;
  v_note     text;
  v_grace    text;
  v_comment  text;
  v_family   text;
  v_units    int;
  v_req      int;
  v_existing public.daily_logs;
  v_imported int := 0;
  v_skipped  int := 0;
begin
  v_me := public.he_me();
  select g.id into v_personal from public.groups g where g.personal_of = v_me.id;
  if v_personal is null then raise exception 'Personal space not found'; end if;
  if p_logs is null or jsonb_typeof(p_logs) <> 'array' then raise exception 'Expected a list of logs'; end if;
  if jsonb_array_length(p_logs) > 365 then raise exception 'Too many logs to import'; end if;

  for v_item in select value from jsonb_array_elements(p_logs) loop
    v_date := (v_item ->> 'log_date')::date;
    if v_date is null or v_date not between date '2027-01-01' and date '2027-12-31' or v_date >= public.he_today() then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    -- Never back-fill a date that could cover an absence from any friend group they have ever joined.
    if exists (select 1 from public.group_players gp join public.groups g on g.id = gp.group_id
                where gp.user_id = v_me.id and g.personal_of is null and public.he_first_day(gp.joined_at) <= v_date) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_type := v_item ->> 'day_type';
    v_mode := coalesce(v_item ->> 'mode', 'REGULAR');
    v_status := v_item ->> 'status';
    if v_type not in ('STRENGTH', 'CARDIO_CORE')
       or v_mode not in ('REGULAR', 'SPECIAL_EVENT')
       or (v_mode = 'SPECIAL_EVENT' and not public.he_is_special_event(v_date))
       or v_status not in ('CLEARED', 'SPECIAL_CLEARED', 'SKIPPED')
       or (v_status = 'SPECIAL_CLEARED' and v_mode <> 'SPECIAL_EVENT') then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_pull := least(99999, greatest(0, coalesce((v_item ->> 'pullups')::int, 0)));
    v_push := least(99999, greatest(0, coalesce((v_item ->> 'pushups')::int, 0)));
    v_squat := least(99999, greatest(0, coalesce((v_item ->> 'squats')::int, 0)));
    v_dist := least(9999.9, greatest(0, round(coalesce((v_item ->> 'distance_km')::numeric, 0), 1)));
    v_plank := least(99999, greatest(0, coalesce((v_item ->> 'plank_seconds')::int, 0)));
    v_jumps := least(99999, greatest(0, coalesce((v_item ->> 'jumps')::int, 0)));
    v_note := nullif(left(btrim(coalesce(v_item ->> 'note', ''), E' \t\r\n'), 280), '');
    v_grace := nullif(left(btrim(coalesce(v_item ->> 'grace_note', ''), E' \t\r\n'), 280), '');
    v_comment := nullif(left(btrim(coalesce(v_item ->> 'comment', ''), E' \t\r\n'), 2000), '');

    if v_status in ('CLEARED', 'SPECIAL_CLEARED') then
      v_via := case when v_item ->> 'resolved_via' = 'grace_self' and v_status = 'CLEARED' then 'grace_self' else 'normal' end;
      v_family := public.he_mission_family(v_type, v_mode,
                    public.he_strength_units(v_pull, v_push, v_squat),
                    public.he_cardio_units(v_dist, v_plank, v_jumps));
      if v_mode = 'SPECIAL_EVENT' and v_family = 'STRENGTH'
         and (v_pull > 0 or v_squat > 0 or v_dist > 0 or v_plank > 0 or v_jumps > 0) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_units := public.he_units(v_pull, v_push, v_squat, v_dist, v_plank, v_jumps);
      v_req := public.he_mission_units(v_date, v_mode);
      if v_via = 'grace_self' then
        if greatest(char_length(v_grace), char_length(v_comment), 0) < 3 then
          v_skipped := v_skipped + 1;
          continue;
        end if;
      elsif v_units < v_req then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_exp := 0;
      v_bank := 0;
    else
      v_via := 'skip';
      v_mode := 'REGULAR';
      v_pull := 0; v_push := 0; v_squat := 0; v_dist := 0; v_plank := 0; v_jumps := 0;
      v_exp := least(4, greatest(0, coalesce((v_item ->> 'expiring_skips_used')::int, 0)));
      v_bank := least(3, greatest(0, coalesce((v_item ->> 'banked_skips_used')::int, 0)));
      v_grace := null;
    end if;

    select * into v_existing from public.daily_logs
     where group_id = v_personal and user_id = v_me.id and log_date = v_date for update;
    if found then
      if v_existing.status <> 'PENDING' or public.he_log_units(v_existing) > 0 or v_existing.skip_planned then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      update public.daily_logs
         set day_type = v_type, mode = v_mode, status = v_status, resolved_via = v_via, skip_planned = false,
             pullups = v_pull, pushups = v_push, squats = v_squat, distance_km = v_dist, plank_seconds = v_plank, jumps = v_jumps,
             expiring_skips_used = v_exp, banked_skips_used = v_bank,
             note = coalesce(note, v_note), grace_note = coalesce(grace_note, v_grace), comment = coalesce(comment, v_comment),
             finished_at = coalesce(finished_at, now())
       where group_id = v_personal and user_id = v_me.id and log_date = v_date;
    else
      insert into public.daily_logs (
        group_id, user_id, log_date, day_type, mode, status, resolved_via, skip_planned,
        pullups, pushups, squats, distance_km, plank_seconds, jumps,
        expiring_skips_used, banked_skips_used, note, grace_note, comment, finished_at
      ) values (
        v_personal, v_me.id, v_date, v_type, v_mode, v_status, v_via, false,
        v_pull, v_push, v_squat, v_dist, v_plank, v_jumps,
        v_exp, v_bank, v_note, v_grace, v_comment, now()
      );
    end if;
    v_imported := v_imported + 1;
  end loop;

  return jsonb_build_object('imported', v_imported, 'skipped', v_skipped);
end $$;

-- Help a Friend: the helper picks a friend in one of their groups whose day isn't done yet, and the day:
-- today or any later one, however many skips the friend has left. One helper does all of it, and it counts in every group the two
-- are both still in (he_help_groups). In the friend's other groups somebody from there has to do it too, or the friend: so there can be
-- a helper per group, each with a request of their own, and one more without a helper for the groups where nobody does it yet.
-- Versions that opened a request for somebody else with no OK from them, or had no group:
drop function if exists public.request_rescue(uuid, date);
drop function if exists public.request_rescue(uuid, date, uuid);
drop function if exists public.claim_rescue(uuid, text); -- now part of offer_help

-- Ask for help with your own day, in every group that nobody does it for yet. Everyone there is told. Asking is a yes to whoever
-- takes it, and to friends whose offer was still waiting for one.
create or replace function public.request_rescue(p_date date, p_group_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.group_players;
  v_groups uuid[];
  v_known  uuid[];
  v_yes    uuid;
  r        public.rescue_requests;
begin
  if p_group_id is null or public.he_is_personal(p_group_id) then raise exception 'Pick a group to ask for help in'; end if;
  v_me := public.he_my_player(p_group_id, p_date);
  p_group_id := v_me.group_id;
  perform public.he_require_active(v_me);
  if not public.he_can_plan_date(p_date) then raise exception 'You can only ask for help for today or a later day'; end if;
  if public.he_is_helping(v_me.user_id, p_date) then
    raise exception 'You''re helping a friend that day. Step out of that first';
  end if;
  perform public.he_lock_day(p_group_id, v_me.user_id, p_date);
  for r in select * from public.rescue_requests q
            where q.target_user_id = v_me.user_id and q.request_date = p_date and q.status = 'OPEN' and q.accepted_at is null
            order by q.created_at, q.id loop
    -- By a group the two share: p_group_id may be one this friend isn't in.
    continue when cardinality(public.he_help_groups(public.he_shared_group(v_me.user_id, r.savior_1_id), v_me.user_id, r.savior_1_id, p_date, false, r.id)) = 0;
    perform public.answer_help(r.id, true);
    v_yes := r.id;
  end loop;
  v_groups := public.he_help_groups(p_group_id, v_me.user_id, null, p_date, false);
  if cardinality(v_groups) = 0 and v_yes is not null then return v_yes; end if;
  v_groups := public.he_require_help(p_group_id, v_me.user_id, null, p_date, false);
  select * into r from public.rescue_requests
   where target_user_id = v_me.user_id and request_date = p_date and status = 'OPEN' and savior_1_id is null for update;
  v_known := r.group_ids;
  if r.id is null then
    insert into public.rescue_requests (group_id, group_ids, target_user_id, request_date, accepted_at)
    values (v_groups[1], v_groups, v_me.user_id, p_date, now()) returning * into r;
  else
    update public.rescue_requests set group_id = v_groups[1], group_ids = v_groups where id = r.id;
  end if;
  if not coalesce(v_groups <@ v_known, false) then
    perform public.he_notify('HELP_ASKED', null, v_me.user_id, public.he_helpers(v_groups, v_me.user_id), p_date, r.id, null, v_groups);
  end if;
  return r.id;
end $$;

-- Offer to do all of a friend's workout that day, for every group you are both still in. The friend has to say yes (answer_help) unless
-- they asked for help themselves.
-- Rescue loads always use the REGULAR mission; a helper on the Special Event can't carry.
-- p_mode is from when two friends could share it: only older versions of the app send it.
create or replace function public.offer_help(p_target_user_id uuid, p_date date, p_group_id uuid, p_mode text default 'SOLO')
returns public.rescue_requests language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.group_players;
  v_target public.group_players;
  v_name   text;
  v_why    text;
  v_groups uuid[];
  v_ask    public.rescue_requests; -- what they asked for, with nobody on it yet
  r        public.rescue_requests;
begin
  if p_mode = 'COOP' then raise exception 'One friend does the whole workout now. Reload the app to help'; end if;
  if p_group_id is null or public.he_is_personal(p_group_id) then raise exception 'Pick a group to help in'; end if;
  v_me := public.he_my_player(p_group_id, p_date);
  perform public.he_require_active(v_me);
  if p_target_user_id = v_me.user_id then raise exception 'You can''t carry yourself'; end if;
  if not public.he_in_group(p_group_id, p_target_user_id) then raise exception 'That friend is not in this group'; end if;
  select * into v_target from public.group_players
   where group_id = coalesce(public.he_lead(p_group_id, p_target_user_id, p_date), p_group_id) and user_id = p_target_user_id;
  perform public.he_require_active(v_target);
  select display_name into v_name from public.profiles where id = p_target_user_id;
  if not public.he_can_plan_date(p_date) then raise exception 'You can only help with today or a later day'; end if;

  v_why := public.he_why_not_free(v_me.group_id, v_me.user_id, p_date);
  if v_why is not null then raise exception '%', v_why; end if;
  if public.he_is_helping(p_target_user_id, p_date) then raise exception '% is helping a friend that day', v_name; end if;

  perform public.he_lock_day(v_target.group_id, p_target_user_id, p_date);
  select * into r from public.rescue_requests
   where target_user_id = p_target_user_id and request_date = p_date and status = 'OPEN' and savior_1_id = v_me.user_id for update;
  if found then return r; end if;
  v_groups := public.he_require_help(p_group_id, p_target_user_id, v_me.user_id, p_date, false);
  -- This takes the place of an offer of yours they said no to.
  update public.rescue_requests set declined_at = null
   where target_user_id = p_target_user_id and request_date = p_date and declined_at is not null and savior_1_id = v_me.user_id;
  select * into v_ask from public.rescue_requests
   where target_user_id = p_target_user_id and request_date = p_date and status = 'OPEN' and savior_1_id is null for update;
  if v_ask.group_ids <@ v_groups then
    update public.rescue_requests
       set group_id = v_groups[1], group_ids = v_groups, savior_1_id = v_me.user_id, savior_1_share_units = public.he_day_load(p_date)
     where id = v_ask.id
    returning * into r;
  else
    -- In their other groups they still need somebody.
    perform public.he_found_help(p_target_user_id, p_date, v_groups);
    insert into public.rescue_requests (group_id, group_ids, target_user_id, request_date, savior_1_id, savior_1_share_units, accepted_at)
    values (v_groups[1], v_groups, p_target_user_id, p_date, v_me.user_id, public.he_day_load(p_date), case when v_ask.id is not null then now() end)
    returning * into r;
  end if;
  perform public.he_notify(case when r.accepted_at is null then 'HELP_OFFER' else 'HELP_JOINED' end,
    null, v_me.user_id, array[p_target_user_id], p_date, r.id, null, v_groups);
  return r;
end $$;

-- "Will you accept?" The friend says yes or no, and can change that either way, before the day and on it, until
-- the workout is done or the day is over. A no sets the helper free, so a yes after it only works while they still are.
create or replace function public.answer_help(p_request_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me      public.group_players;
  r         public.rescue_requests;
  v_said_no boolean;
  v_group   uuid;
  v_groups  uuid[];
begin
  perform public.he_me();
  select * into r from public.rescue_requests where id = p_request_id for update;
  v_said_no := r.status = 'CANCELLED' and r.declined_at is not null;
  if not found or r.late or not (r.status = 'OPEN' or v_said_no) then raise exception 'This offer is closed'; end if;
  if r.target_user_id <> (select auth.uid()) then raise exception 'Only the friend being helped can answer'; end if;
  if not coalesce(p_accept, false) then
    if v_said_no then return; end if;
    -- With no helper there is no yes to come back to: they can ask again.
    update public.rescue_requests
       set status = 'CANCELLED', accepted_at = null, declined_at = case when r.savior_1_id is not null then now() end
     where id = r.id;
    perform public.he_notify(case when r.accepted_at is null then 'HELP_DECLINED' else 'HELP_CANCELLED' end,
      r.group_id, r.target_user_id, array[r.savior_1_id], r.request_date, r.id);
    return;
  end if;
  if r.status = 'OPEN' and r.accepted_at is not null then return; end if;
  v_group := case when r.savior_1_id is null then r.group_id else public.he_shared_group(r.target_user_id, r.savior_1_id) end;
  if v_group is null or public.he_is_personal(v_group) or (v_said_no and (
       public.he_lead(v_group, r.savior_1_id) is null
       or public.he_why_not_free(public.he_lead(v_group, r.savior_1_id, r.request_date), r.savior_1_id, r.request_date) is not null)) then
    raise exception '% can''t help that day any more. You can still ask your friends for help',
      coalesce((select a.display_name from public.profiles a where a.id = r.savior_1_id), 'Your friend');
  end if;
  v_me := public.he_my_player(v_group, r.request_date);
  perform public.he_require_active(v_me);
  if not public.he_can_plan_date(r.request_date) then raise exception 'That day is over'; end if;
  if public.he_is_helping(r.target_user_id, r.request_date) then
    raise exception 'You''re helping a friend that day. Step out of that first';
  end if;
  perform public.he_lock_day(v_me.group_id, r.target_user_id, r.request_date); -- refuses a day that is settled
  v_groups := public.he_require_help(v_group, r.target_user_id, r.savior_1_id, r.request_date, false, r.id);
  perform public.he_found_help(r.target_user_id, r.request_date, v_groups);
  update public.rescue_requests
     set status = 'OPEN', accepted_at = now(), declined_at = null, group_id = v_groups[1], group_ids = v_groups where id = r.id;
  perform public.he_notify('HELP_ACCEPTED', null, r.target_user_id, array[r.savior_1_id], r.request_date, r.id, null, v_groups);
end $$;

-- The friend being helped says no after all (answer_help), or the helper steps out (he_leave_rescue).
create or replace function public.cancel_rescue(p_request_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  r    public.rescue_requests;
begin
  v_me := public.he_me();
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'OPEN' then raise exception 'This request for help is closed'; end if;
  if not coalesce(v_me.id in (r.target_user_id, r.savior_1_id), false) then
    raise exception 'You are not part of this';
  end if;
  if v_me.id = r.target_user_id then
    perform public.answer_help(r.id, false);
  else
    perform public.he_leave_rescue(r, v_me.id);
  end if;
end $$;

-- The helper did their own 1× + the friend's 1× (2× total) → the friend is SAVED, the helper gets +1 reserved, or +2 for a Boss Day.
-- On the day itself, and only once the friend said yes. When nobody taps it, it happens as the day closes (he_close_help).
create or replace function public.complete_rescue_solo(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  r    public.rescue_requests;
begin
  v_me := public.he_me();
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'OPEN' or r.savior_1_id is null then
    raise exception 'Nobody has offered to help yet';
  end if;
  if v_me.id <> r.target_user_id and v_me.id is distinct from r.savior_1_id then
    raise exception 'You are not part of this';
  end if;
  if r.accepted_at is null then raise exception 'Your friend hasn''t accepted yet'; end if;
  if not public.he_can_log_date(r.request_date) then raise exception 'Helping is completed on the day itself, until 4:00 AM'; end if;

  perform public.he_require_carry(r, r.savior_1_id);
  perform public.he_finish_help(r, v_me.id);
  return jsonb_build_object('awarded_to', r.savior_1_id);
end $$;

-- Save a Friend: do a friend's missed day for them, on the day after it. You do your own workout of today first, and all of that
-- day's on top of it. It can be another kind of workout than today's, so calling this is how you say that you did it.
-- It settles that one day only, in the groups you are both still in, and counts like help on the day itself: he_max_rescues() times
-- a month for the friend in each group and for you in all (he_require_help), with the same reward (he_reward_help).
-- p_mode is from when two friends could share it: only older versions of the app send it.
create or replace function public.rescue_missed_day(p_group_id uuid, p_target_user_id uuid, p_date date, p_mode text default 'SOLO')
returns public.rescue_requests language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.group_players;
  v_groups uuid[];
  r        public.rescue_requests;
begin
  if p_mode = 'COOP' then raise exception 'One friend does the whole workout now. Reload the app to help'; end if;
  if p_group_id is null or public.he_is_personal(p_group_id) then raise exception 'Pick a group to help in'; end if;
  v_me := public.he_my_player(p_group_id);
  perform public.he_require_active(v_me);
  if p_target_user_id = v_me.user_id then raise exception 'You can''t save yourself'; end if;
  if not public.he_in_group(p_group_id, p_target_user_id) then raise exception 'That friend is not in this group'; end if;
  if p_date is distinct from public.he_today() - 1 then
    raise exception 'A missed day can only be saved on the day after it, until 4:00 AM';
  end if;
  perform 1 from public.daily_logs where user_id = p_target_user_id and log_date = p_date order by group_id for update;
  v_groups := public.he_require_help(p_group_id, p_target_user_id, v_me.user_id, p_date, true);
  if public.he_today() <= date '2027-12-31'
     and not exists (select 1 from public.daily_logs
                      where group_id = v_me.group_id and user_id = v_me.user_id and log_date = public.he_today()
                        and status in ('CLEARED', 'SPECIAL_CLEARED')) then
    raise exception 'Finish your own workout of today first';
  end if;

  insert into public.rescue_requests (group_id, group_ids, target_user_id, request_date, accepted_at, late, savior_1_id, savior_1_share_units)
  values (v_groups[1], v_groups, p_target_user_id, p_date, now(), true, v_me.user_id, public.he_day_load(p_date)) returning * into r;
  perform public.he_reward_help(r);
  perform public.he_mark_saved(v_groups, p_target_user_id, p_date);
  perform public.he_notify('RESCUED', null, v_me.user_id, array[p_target_user_id], p_date, r.id, null, v_groups);
  perform public.he_back_if_clear(p_target_user_id);
  -- PICTURE/VIDEO OFF: perform public.he_award_video_month(v_groups[1], p_target_user_id, p_date);
  select * into r from public.rescue_requests where id = r.id;
  return r;
end $$;

-- Thank-you tax: the saved friend confirms public Stories on Facebook AND Instagram. The helper is
-- told once both are up.
create or replace function public.confirm_thank_you(p_request_id uuid, p_fb boolean, p_ig boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.rescue_requests;
begin
  update public.rescue_requests set fb_story_posted = coalesce(p_fb, false), ig_story_posted = coalesce(p_ig, false)
   where id = p_request_id and target_user_id = (select auth.uid()) and status = 'COMPLETED'
  returning * into r;
  if not found then raise exception 'Only the helped friend can confirm, once the help is complete'; end if;
  if r.fb_story_posted and r.ig_story_posted
     and not exists (select 1 from public.notifications n where n.request_id = r.id and n.kind = 'THANK_YOU') then
    perform public.he_notify('THANK_YOU', r.group_id, r.target_user_id, array[r.savior_1_id], r.request_date, r.id);
  end if;
end $$;

-- You have seen your bell, up to and including this notification.
create or replace function public.mark_notifications_read(p_up_to bigint)
returns void language sql security definer set search_path = ''
as $$
  update public.notifications set read_at = now()
   where user_id = (select auth.uid()) and id <= p_up_to and read_at is null
$$;

-- ---- Phone notifications ----------------------------------------------------
-- Send them to this browser too. One that someone else was signed in on before is yours from now on.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, v_me.id, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = ''
as $$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid()) $$;

-- For the send-push function only: what is due now and hasn't been sent, one row per phone. It counts as sent from here on,
-- so calling this again, or twice at once, sends nothing again. p_public_key is what browsers need to sign up.
create or replace function public.claim_pushes(p_public_key text)
returns table (user_id uuid, key text, title text, body text, url text, tag text, endpoint text, p256dh text, auth text, ttl int)
language sql volatile security definer set search_path = ''
as $$
  update public.app_config set push_public_key = p_public_key where id and push_public_key is distinct from p_public_key;
  select public.he_catch_up();
  with due as materialized (select * from public.he_due_pushes(now())),
  claimed as (
    insert into public.push_log (user_id, key) select d.user_id, d.key from due d
    on conflict do nothing returning push_log.user_id, push_log.key
  )
  select d.user_id, d.key, d.title, d.body, d.url, d.tag, s.endpoint, s.p256dh, s.auth,
         -- not delivered by the time the day closes: too late to be of use
         extract(epoch from (public.he_today() + 1 + time '04:00') at time zone 'Asia/Manila' - now())::int
    from due d
    join claimed c on c.user_id = d.user_id and c.key = d.key
    join public.push_subscriptions s on s.user_id = d.user_id
$$;

-- And how that went: phones that are gone, and [{user_id, key}] that reached no phone and can be claimed again.
create or replace function public.settle_pushes(p_gone text[], p_retry jsonb)
returns void language sql security definer set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = any(p_gone);
  delete from public.push_log l using jsonb_to_recordset(p_retry) as r(user_id uuid, key text) where l.user_id = r.user_id and l.key = r.key;
$$;

-- ---- Email notifications ----------------------------------------------------
-- Which sections of the bell you also get by email. None turns them off.
create or replace function public.set_email_sections(p_sections text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  if p_sections is null or not p_sections <@ array['TODO', 'SOON', 'NEWS'] then raise exception 'Pick which notifications you want by email'; end if;
  update public.profiles set email_sections = p_sections where id = v_me.id;
end $$;

-- Whether there can be anything new to send. News comes with a new row. Everything else follows from the date or from what
-- people do, so that is looked at once an hour. Nothing is sent from 4:00 to 8:00 AM: the day that has just closed can wait
-- until people are up. The very first time is always due.
create or replace function public.he_emails_due(p_now timestamptz default now())
returns boolean language sql stable security definer set search_path = ''
as $$
  select s.looked_at is null
      or (extract(hour from p_now at time zone 'Asia/Manila') not between 4 and 7
          and (date_trunc('hour', s.looked_at) < date_trunc('hour', p_now)
               or coalesce((select max(n.id) from public.notifications n), 0) > s.looked_id))
    from public.email_state s
$$;

-- For the send-email function only: everything the bells of all players are worked out from, shaped like World in
-- src/lib/types.ts, plus where to send them. Null when nothing is due. Only confirmed addresses.
create or replace function public.email_batch()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := public.he_today();
  v_from  date;
  v_to    date;
begin
  if not public.he_emails_due() then return null; end if;
  perform public.he_catch_up();
  update public.email_state set looked_at = now(), looked_id = coalesce((select max(n.id) from public.notifications n), 0) where id;
  -- Whole months: the last two weeks, and the week ahead.
  v_from := date_trunc('month', least(greatest(v_today - 14, date '2027-01-01'), date '2027-12-31')::timestamp)::date;
  v_to   := (date_trunc('month', least(greatest(v_today + 7, date '2027-01-01'), date '2027-12-31')::timestamp) + interval '1 month' - interval '1 day')::date;
  return jsonb_build_object(
    'email_from', (select c.email_from from public.app_config c),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'email', u.email)), '[]')
                 from public.profiles p join auth.users u on u.id = p.id
                where u.email <> '' and u.email_confirmed_at is not null),
    'months', (select jsonb_agg(to_char(m, 'YYYY-MM')) from generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') m),
    'groups', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.groups x),
    'groupMembers', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.group_members x),
    'players', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.group_players x),
    'accounts', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.profiles x),
    'wallets', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.monthly_wallets x),
    -- Like the app: from any month, rest days that are scheduled.
    'logs', (select coalesce(jsonb_agg(to_jsonb(x) - 'comment' - 'grace_note'), '[]') from public.daily_logs x
              where x.log_date between v_from and v_to
                 -- PICTURE/VIDEO OFF: or (not x.video_posted and x.status in ('CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'SAVED'))
                 or (x.skip_planned and x.status = 'PENDING')),
    'rescues', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.rescue_requests x
                 where x.request_date >= v_from or x.status = 'OPEN'
                    or (x.status = 'COMPLETED' and (not x.fb_story_posted or not x.ig_story_posted))),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.notifications x where x.created_at > now() - interval '7 days'),
    -- PICTURE/VIDEO OFF: (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.video_stats(v_today) x)
    'videos', '[]'::jsonb);
end $$;

-- Which of these [{user_id, key}] haven't been sent. They count as sent from here on, so running this again, or twice at once,
-- sends nothing again. p_from is the address they come from: the app offers emails once it knows that one.
create or replace function public.claim_emails(p_from text, p_items jsonb)
returns jsonb language sql volatile security definer set search_path = ''
as $$
  update public.app_config set email_from = p_from where id and email_from is distinct from p_from;
  with claimed as (
    insert into public.email_log (user_id, key)
    select distinct x.user_id, x.key from jsonb_to_recordset(p_items) as x(user_id uuid, key text)
      join public.profiles p on p.id = x.user_id
    on conflict do nothing returning email_log.user_id, email_log.key
  )
  select coalesce(jsonb_agg(to_jsonb(c)), '[]') from claimed c
$$;

-- These didn't get through, and can be claimed again.
create or replace function public.release_emails(p_items jsonb)
returns void language sql security definer set search_path = ''
as $$
  delete from public.email_log l using jsonb_to_recordset(p_items) as x(user_id uuid, key text) where l.user_id = x.user_id and l.key = x.key
$$;

-- Own display info (name / emoji / color). Table checks validate the values.
create or replace function public.update_profile(p_display_name text, p_avatar_emoji text, p_avatar_color text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  update public.profiles
     set display_name = coalesce(nullif(left(trim(p_display_name), 40), ''), display_name),
         avatar_emoji = coalesce(nullif(trim(p_avatar_emoji), ''), avatar_emoji),
         avatar_color = coalesce(nullif(trim(p_avatar_color), ''), avatar_color)
   where id = v_me.id;
end $$;

-- Close every day that is over. Every member's app calls this on open, but he_me does the same for whatever is asked first.
create or replace function public.close_overdue_days()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.he_me();
end $$;

-- The owner of a group brings back someone who is out of it, or themself, with a Revived badge for good. Only there: each group has its
-- own owner for that. What they missed stays in their history, and doesn't count in this group any more. For whoever was out of all
-- their groups, the game begins again with it: their skips are what they had left (this month's only come along if they never got
-- them), and this month's grace period counts as used, so the next missed day is a last chance.
create or replace function public.reinstate_member(p_group_id uuid, p_target_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_stopped boolean;
begin
  perform public.he_require_owner(p_group_id);
  if not public.he_in_group(p_group_id, p_target_user_id) then raise exception 'That person is not in this group'; end if;
  v_stopped := public.he_lead(p_group_id, p_target_user_id) is null;
  update public.group_players
     set status = 'ACTIVE', eliminated_date = null, eliminated_at = null, eliminated_reason = null,
         grace_start_date = null, grace_deadline_date = null, grace_month = null,
         revived_count = revived_count + 1, last_revived_at = now(), counts_from = public.he_today()
   where group_id = p_group_id and user_id = p_target_user_id and status = 'ELIMINATED';
  if not found then raise exception 'They are not eliminated'; end if;
  if v_stopped then
    update public.group_players set settled_through = greatest(settled_through, least(public.he_today() - 1, date '2027-12-31'))
     where group_id = p_group_id and user_id = p_target_user_id;
    perform public.he_add_wallet(p_group_id, p_target_user_id, public.he_today());
    update public.monthly_wallets set grace_used = true
     where group_id = p_group_id and user_id = p_target_user_id and year_month = to_char(public.he_today(), 'YYYY-MM');
  end if;
  perform public.he_notify('REINSTATED', null, p_target_user_id, public.he_members(p_group_id), null, null, null, array[p_group_id]);
end $$;

-- Eliminate someone by group vote: the group's owner, or an app admin in that group. They are out of that group only.
-- (ACTIVE is what older apps send to bring someone back.)
create or replace function public.admin_set_member_status(p_group_id uuid, p_user_id uuid, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  if public.he_is_personal(p_group_id) or not exists (
       select 1 from public.group_members m
        where m.group_id = p_group_id and m.user_id = v_me.id and (m.role = 'owner' or v_me.role = 'admin')) then
    raise exception 'Only the group owner can do that';
  end if;
  if p_status is null or p_status not in ('ACTIVE', 'ELIMINATED') then raise exception 'Status must be ACTIVE or ELIMINATED'; end if;
  if not public.he_in_group(p_group_id, p_user_id) then raise exception 'That person is not in this group'; end if;
  if p_status = 'ACTIVE' then
    perform public.reinstate_member(p_group_id, p_user_id);
  else
    if exists (select 1 from public.group_players where group_id = p_group_id and user_id = p_user_id and status = 'ELIMINATED') then return; end if;
    perform public.he_eliminate(p_group_id, p_user_id, public.he_today(), now(), 'Set by the group owner');
    perform public.he_tell_out(p_user_id, array[p_group_id], public.he_today());
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 9. One game per person, in all their groups
-- -----------------------------------------------------------------------------
-- Help from before it was kept where it counts: in all of someone's groups if they were one game already, else in its own group.
update public.rescue_requests r
   set group_ids = case when (select c.one_game from public.app_config c where c.id)
     then array(select r.group_id union select m.group_id from public.group_members m join public.groups g on g.id = m.group_id
                                         where m.user_id = r.target_user_id and g.personal_of is null)
     else array[r.group_id] end
 where r.group_ids is null;
alter table public.rescue_requests alter column group_ids set default '{}';
alter table public.rescue_requests alter column group_ids set not null;
-- Someone can have a helper per group, and one request without a helper for the groups where nobody does it yet.
drop index if exists public.rescue_requests_one_open_per_day;

-- One-time: every group used to be a game of its own. Runs once (one_game false → true); a no-op on a fresh install. Whether they are
-- out of a group, and which days friends saved for them there, stays as it was in each.
do $$
declare
  v_user  uuid;
  v_ids   uuid[]; -- someone's groups, in front the one they joined first and aren't out of: their game starts from that one
  v_id    uuid;
  r       public.rescue_requests;
  o       public.group_players;
  l       public.daily_logs; -- a day in another group
  m       public.daily_logs; -- and in the first one
  t       public.skip_transactions;
  v_exp   int;
  v_bank  int;
begin
  if (select c.one_game from public.app_config c where c.id) then return; end if;
  perform set_config('he.mirroring', 'on', true);
  alter table public.skip_transactions disable trigger skip_transactions_append_only;

  -- Two friends could share one day's workout. What is done pays the first of them, unless the friend has picked already.
  for r in select * from public.rescue_requests q
            where q.status = 'COMPLETED' and q.mode = 'COOP' and q.skip_recipient_id is null and q.savior_1_id is not null loop
    update public.rescue_requests set skip_recipient_id = r.savior_1_id where id = r.id;
    update public.group_players set banked_skips = banked_skips + public.he_rescue_bonus(r.request_date)
     where group_id = r.group_id and user_id = r.savior_1_id;
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, ref_id)
    values (r.group_id, r.savior_1_id, r.request_date, 'BANKED', public.he_rescue_bonus(r.request_date), 'RESCUE_COOP', r.id);
    perform public.he_notify('HELP_SKIP', r.group_id, r.target_user_id, array[r.savior_1_id], r.request_date, r.id);
  end loop;
  -- What is still to come, the first of them does alone. Half of a missed day can't be made whole any more.
  for r in select * from public.rescue_requests q where q.status = 'OPEN' and (q.mode = 'COOP' or q.late) loop
    perform public.he_notify('HELP_CANCELLED', r.group_id, r.target_user_id, array[r.savior_2_id, case when r.late then r.savior_1_id end], r.request_date, r.id);
    update public.rescue_requests
       set mode = 'SOLO', status = case when r.late then 'CANCELLED' else 'OPEN' end,
           savior_1_share_units = case when r.savior_1_id is null then 0 else public.he_day_load(r.request_date) end,
           savior_2_id = null, savior_2_share_units = 0
     where id = r.id;
  end loop;
  -- The same help asked for or offered in several groups becomes one request for all of them: the one that is furthest along stays.
  for r in select distinct on (q.target_user_id, q.request_date, q.savior_1_id) q.* from public.rescue_requests q where q.status = 'OPEN'
            order by q.target_user_id, q.request_date, q.savior_1_id, q.accepted_at is not null desc, q.created_at, q.id loop
    update public.rescue_requests q set status = 'CANCELLED'
     where q.status = 'OPEN' and q.target_user_id = r.target_user_id and q.request_date = r.request_date
       and q.savior_1_id is not distinct from r.savior_1_id and q.id <> r.id;
  end loop;

  for v_user, v_ids in
    select gm.user_id, array_agg(gm.group_id order by p.status = 'ELIMINATED', gm.joined_at, gm.group_id)
      from public.group_members gm join public.groups g on g.id = gm.group_id
      join public.group_players p on p.group_id = gm.group_id and p.user_id = gm.user_id
     where g.personal_of is null group by gm.user_id having count(*) > 1
  loop
    foreach v_id in array v_ids[2:] loop
      -- Skips they only earned there. First, because those may have paid for a day there.
      for t in select * from public.skip_transactions x
                where x.group_id = v_id and x.user_id = v_user and x.reason in ('SPECIAL_EVENT_BONUS', 'PERFECT_MONTH', 'RESCUE_SOLO', 'RESCUE_COOP')
                  and not exists (select 1 from public.skip_transactions y
                                   where y.group_id = v_ids[1] and y.user_id = v_user and y.reason = x.reason
                                     and y.log_date = x.log_date and y.ref_id is not distinct from x.ref_id) loop
        update public.group_players set banked_skips = banked_skips + t.delta where group_id = v_ids[1] and user_id = v_user;
        insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, ref_id)
        values (v_ids[1], v_user, t.log_date, t.bucket, t.delta, t.reason, t.ref_id);
      end loop;
      -- Each day keeps the best they did themselves, and the skips go with it. What a friend did is put back below.
      for l in select * from public.daily_logs x where x.group_id = v_id and x.user_id = v_user loop
        insert into public.daily_logs (group_id, user_id, log_date, day_type) values (v_ids[1], v_user, l.log_date, l.day_type) on conflict do nothing;
        select * into m from public.daily_logs x where x.group_id = v_ids[1] and x.user_id = v_user and x.log_date = l.log_date;
        if array_position(array['SAVED', 'MISSED', 'PENDING', 'SKIPPED', 'CLEARED', 'SPECIAL_CLEARED'], l.status)
           > array_position(array['SAVED', 'MISSED', 'PENDING', 'SKIPPED', 'CLEARED', 'SPECIAL_CLEARED'], m.status) then
          -- As far as they have them: nobody ends up owing skips.
          v_exp := (select least(4 - w.expiring_skips_left, greatest(-w.expiring_skips_left, m.expiring_skips_used - l.expiring_skips_used))
                      from public.monthly_wallets w where w.group_id = v_ids[1] and w.user_id = v_user and w.year_month = to_char(l.log_date, 'YYYY-MM'));
          v_bank := (select greatest(-p.banked_skips, m.banked_skips_used - l.banked_skips_used)
                       from public.group_players p where p.group_id = v_ids[1] and p.user_id = v_user);
          update public.monthly_wallets set expiring_skips_left = expiring_skips_left + v_exp
           where group_id = v_ids[1] and user_id = v_user and year_month = to_char(l.log_date, 'YYYY-MM');
          update public.group_players set banked_skips = banked_skips + v_bank where group_id = v_ids[1] and user_id = v_user;
          insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
          select v_ids[1], v_user, l.log_date, x.bucket, x.n, case when x.n > 0 then 'SKIP_RETURNED' else 'SKIP_DAY' end
            from (values ('EXPIRING', v_exp), ('BANKED', v_bank)) x (bucket, n) where x.n <> 0;
          update public.daily_logs
             set day_type = l.day_type, mode = l.mode, status = l.status, resolved_via = l.resolved_via, skip_planned = l.skip_planned,
                 pullups = l.pullups, pushups = l.pushups, squats = l.squats, distance_km = l.distance_km, plank_seconds = l.plank_seconds,
                 jumps = l.jumps, note = coalesce(l.note, note), grace_note = l.grace_note, rescue_carry_units = l.rescue_carry_units,
                 expiring_skips_used = l.expiring_skips_used, banked_skips_used = l.banked_skips_used, pulled_for = l.pulled_for, finished_at = l.finished_at
           where group_id = v_ids[1] and user_id = v_user and log_date = l.log_date;
        elsif l.status = 'PENDING' and m.status = 'PENDING' then
          -- A plan: the rest days of both, and whichever has more ticked.
          update public.daily_logs set skip_planned = m.skip_planned or l.skip_planned where group_id = v_ids[1] and user_id = v_user and log_date = l.log_date;
          if public.he_log_units(l) > public.he_log_units(m) then
            update public.daily_logs
               set day_type = l.day_type, mode = l.mode, pullups = l.pullups, pushups = l.pushups, squats = l.squats,
                   distance_km = l.distance_km, plank_seconds = l.plank_seconds, jumps = l.jumps
             where group_id = v_ids[1] and user_id = v_user and log_date = l.log_date;
          end if;
        else
          -- The same result in both, with a friend's workout on top in only one of them.
          update public.daily_logs set rescue_carry_units = greatest(rescue_carry_units, l.rescue_carry_units)
           where group_id = v_ids[1] and user_id = v_user and log_date = l.log_date and status = l.status;
        end if;
        if l.comment is not null and position(l.comment in coalesce(m.comment, '')) = 0 then
          update public.daily_logs set comment = left(concat_ws(E'\n', m.comment, l.comment), 2000)
           where group_id = v_ids[1] and user_id = v_user and log_date = l.log_date;
        end if;
      end loop;
      select * into o from public.group_players x where x.group_id = v_id and x.user_id = v_user;
      update public.group_players set joined_at = least(joined_at, o.joined_at) where group_id = v_ids[1] and user_id = v_user;
    end loop;
    foreach v_id in array v_ids[2:] loop
      delete from public.skip_transactions where group_id = v_id and user_id = v_user;
      perform public.he_sync_game(v_ids[1], v_id, v_user);
      perform set_config('he.mirroring', 'on', true);
    end loop;
    update public.daily_logs x
       set status = 'SAVED', resolved_via = 'rescue', mode = 'REGULAR', expiring_skips_used = 0, banked_skips_used = 0, finished_at = coalesce(x.finished_at, now())
     where x.group_id = any(v_ids) and x.user_id = v_user and x.status in ('MISSED', 'PENDING', 'SKIPPED') and public.he_saved_in(x.group_id, v_user, x.log_date);
    perform public.he_back_if_clear(v_user);
  end loop;
  -- Help that is agreed on counts in every group the two are both in. Where nobody helps yet, whoever asked for it still does.
  for r in select * from public.rescue_requests q where q.status = 'OPEN' order by q.savior_1_id is null, q.accepted_at is null, q.created_at, q.id loop
    v_ids := public.he_help_groups(r.group_id, r.target_user_id, r.savior_1_id, r.request_date, false, r.id);
    if cardinality(v_ids) > 0 then
      update public.rescue_requests set group_ids = v_ids, group_id = v_ids[1] where id = r.id;
    elsif r.savior_1_id is null then
      update public.rescue_requests set status = 'CANCELLED' where id = r.id;
    end if;
  end loop;

  -- Saves count for both sides now, on the day itself too.
  update public.monthly_wallets w
     set rescues_received = x.received, rescues_given = x.given
    from (select v.group_id, v.user_id, v.year_month,
                 count(distinct q.request_date) filter (where q.target_user_id = v.user_id and v.group_id = any(q.group_ids)) as received,
                 count(distinct (q.target_user_id, q.request_date)) filter (where q.target_user_id <> v.user_id) as given
            from public.monthly_wallets v
            left join public.rescue_requests q on q.status = 'COMPLETED' and to_char(q.request_date, 'YYYY-MM') = v.year_month
                                              and v.user_id in (q.target_user_id, q.savior_1_id, q.savior_2_id)
           group by v.group_id, v.user_id, v.year_month) x
   where w.group_id = x.group_id and w.user_id = x.user_id and w.year_month = x.year_month
     and (w.rescues_received, w.rescues_given) is distinct from (x.received, x.given);

  alter table public.skip_transactions enable trigger skip_transactions_append_only;
  perform set_config('he.mirroring', 'off', true);
  update public.app_config set one_game = true where id;
end $$;
alter table public.app_config alter column one_game set default true;

create unique index if not exists rescue_requests_one_asking_per_day
  on public.rescue_requests (target_user_id, request_date) where status = 'OPEN' and savior_1_id is null;
create unique index if not exists rescue_requests_one_per_helper
  on public.rescue_requests (target_user_id, request_date, savior_1_id) where status = 'OPEN' and savior_1_id is not null;

-- From here on, whatever someone does in one of their groups changes in the others.
drop trigger if exists group_players_mirror on public.group_players;
create trigger group_players_mirror after update on public.group_players for each row execute function public.he_mirror();
drop trigger if exists monthly_wallets_mirror on public.monthly_wallets;
create trigger monthly_wallets_mirror after insert or update on public.monthly_wallets for each row execute function public.he_mirror();
drop trigger if exists daily_logs_mirror on public.daily_logs;
create trigger daily_logs_mirror after insert or update on public.daily_logs for each row execute function public.he_mirror();
drop trigger if exists skip_transactions_mirror on public.skip_transactions;
create trigger skip_transactions_mirror after insert on public.skip_transactions for each row execute function public.he_mirror();

-- -----------------------------------------------------------------------------
-- 10. Function privileges: internal helpers are private; RPCs are for signed-in members.
-- -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.he_me()',
    'public.he_my_player(uuid, date)',
    'public.he_require_active(public.group_players)',
    'public.he_eliminate(uuid, uuid, date, timestamptz, text)',
    'public.he_tell_out(uuid, uuid[], date)',
    'public.he_members(uuid)',
    'public.he_mates(uuid, boolean)',
    'public.he_shared_group(uuid, uuid)',
    'public.he_names(uuid[])',
    'public.he_group_names(uuid)',
    'public.he_where(uuid[], uuid[])',
    'public.he_some_friend(uuid[], uuid[])',
    'public.he_other_groups(uuid, uuid)',
    'public.he_playing(uuid, uuid)',
    'public.he_saved_in(uuid, uuid, date)',
    'public.he_needs(uuid, uuid, date)',
    'public.he_owed(uuid, uuid)',
    'public.he_lead(uuid, uuid, date)',
    'public.he_mirror()',
    'public.he_game_home(uuid)',
    'public.he_sync_game(uuid, uuid, uuid)',
    'public.he_come_back(uuid, uuid)',
    'public.he_enter_group(uuid, uuid, uuid)',
    'public.he_notify(text, uuid, uuid, uuid[], date, uuid, jsonb, uuid[])',
    'public.he_is_helping(uuid, date)',
    'public.he_times_saved(uuid, uuid, date, uuid)',
    'public.he_times_given(uuid, date, uuid)',
    'public.he_help_groups(uuid, uuid, uuid, date, boolean, uuid)',
    'public.he_require_help(uuid, uuid, uuid, date, boolean, uuid)',
    'public.he_count_saves(uuid, uuid, date)',
    'public.he_reward_help(public.rescue_requests)',
    'public.he_why_not_free(uuid, uuid, date)',
    'public.he_lock_day(uuid, uuid, date)',
    'public.he_still_asks(public.rescue_requests, uuid[])',
    'public.he_helpers(uuid[], uuid)',
    'public.he_found_help(uuid, date, uuid[])',
    'public.he_leave_rescue(public.rescue_requests, uuid)',
    'public.he_reserved_units(uuid, date, uuid)',
    'public.he_banked_on(uuid, uuid, date)',
    'public.he_spend_skip(uuid, uuid, date, text)',
    'public.he_close_own_request(uuid, date)',
    'public.he_bonus_paid(uuid, uuid, date, text)',
    'public.he_finish_log(uuid, uuid, date)',
    'public.he_copy_workout(uuid, date, uuid, uuid)',
    'public.he_bring_workout(uuid, uuid)',
    'public.he_award_perfect_month(uuid, uuid, date)',
    -- PICTURE/VIDEO OFF: 'public.he_award_video_month(uuid, uuid, date)',
    'public.he_skip_funds(uuid, uuid, date, date[])',
    'public.he_add_wallet(uuid, uuid, date)',
    'public.he_held_skips(uuid, uuid, date)',
    'public.he_free_skips(uuid, uuid, date)',
    'public.he_plan_owed(uuid, uuid, date, date[])',
    'public.he_back_if_clear(uuid)',
    'public.he_miss_day(uuid, uuid, date)',
    'public.he_end_grace(uuid, uuid, date)',
    'public.he_count_workout(uuid, uuid, date)',
    'public.he_has_carried(public.rescue_requests)',
    'public.he_close_help(date)',
    'public.he_settle_player(uuid, uuid, boolean, date)',
    'public.he_due_players(date)',
    'public.he_catch_up(date)',
    'public.he_require_carry(public.rescue_requests, uuid)',
    'public.he_mark_saved(uuid[], uuid, date)',
    'public.he_finish_help(public.rescue_requests, uuid)',
    'public.he_handle_new_user()',
    'public.he_ledger_append_only()',
    'public.he_add_player()',
    'public.he_ensure_personal(uuid)',
    'public.he_in_group(uuid, uuid)',
    'public.he_is_personal(uuid)',
    'public.he_group_count(uuid)',
    'public.he_in_play(uuid, uuid)',
    'public.he_require_group_slot(uuid)',
    'public.he_new_invite_code()',
    'public.he_require_owner(uuid)',
    'public.he_exit_rescues(uuid, uuid[])',
    'public.he_end_membership(uuid, uuid)',
    'public.he_target_text(uuid, date)',
    'public.he_tonight(date)',
    'public.he_event_pushes(uuid, date)',
    'public.he_missed_pushes(date)',
    'public.he_evening_pushes(date)',
    'public.he_save_pushes(date)',
    'public.he_due_pushes(timestamptz)',
    'public.claim_pushes(text)',
    'public.settle_pushes(text[], jsonb)',
    'public.he_emails_due(timestamptz)',
    'public.email_batch()',
    'public.claim_emails(text, jsonb)',
    'public.release_emails(jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- The Edge Functions' key.
  grant execute on function public.claim_pushes(text), public.settle_pushes(text[], jsonb),
                            public.email_batch(), public.claim_emails(text, jsonb), public.release_emails(jsonb) to service_role;

  foreach f in array array[
    'public.ensure_wallets_for_month(text)',
    'public.log_workout(uuid, date, text, integer, integer, integer, numeric, integer, integer, boolean, boolean, text, boolean, uuid[])',
    'public.undo_workout(uuid, date)',
    'public.use_skip(uuid, date)',
    'public.set_skip_planned(uuid, date, boolean)',
    'public.set_day_type(uuid, date, text)',
    'public.set_day_plan(text)',
    'public.set_video_posted(uuid, date, boolean)',
    'public.set_day_comment(uuid, date, text)',
    'public.import_guest_history(jsonb)',
    'public.self_clear_grace_day(uuid, date, text, boolean)',
    'public.keep_auto_skip(uuid, date)',
    'public.pay_missed_day(uuid, date, date[])',
    'public.ask_to_save(uuid, date)',
    'public.rescue_missed_day(uuid, uuid, date, text)',
    'public.video_stats(date)',
    'public.challenge_results()',
    'public.create_group(text, text)',
    'public.join_group_by_code(text)',
    'public.leave_group(uuid)',
    'public.rename_group(uuid, text, text)',
    'public.regenerate_invite_code(uuid)',
    'public.remove_group_member(uuid, uuid)',
    'public.request_rescue(date, uuid)',
    'public.offer_help(uuid, date, uuid, text)',
    'public.answer_help(uuid, boolean)',
    'public.cancel_rescue(uuid)',
    'public.complete_rescue_solo(uuid)',
    'public.confirm_thank_you(uuid, boolean, boolean)',
    'public.mark_notifications_read(bigint)',
    'public.save_push_subscription(text, text, text)',
    'public.remove_push_subscription(text)',
    'public.set_email_sections(text[])',
    'public.update_profile(text, text, text)',
    'public.close_overdue_days()',
    'public.reinstate_member(uuid, uuid)',
    'public.admin_set_member_status(uuid, uuid, text)',
    'public.he_is_member()',
    'public.he_is_group_member(uuid)',
    'public.he_my_groups()',
    'public.he_my_mates()',
    'public.he_shares_group(uuid)',
    'public.he_can_log_date(date)',
    'public.he_can_plan_date(date)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 11. Realtime: push group changes to every open app
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['daily_logs', 'profiles', 'monthly_wallets', 'rescue_requests', 'groups', 'group_members', 'group_players', 'notifications', 'app_config'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Ask the API (PostgREST) to pick up the new function signatures right away.
notify pgrst, 'reload schema';

-- -----------------------------------------------------------------------------
-- RESET TEST DATA — run this by hand, once: it wipes what was logged while real accounts could still be on another date. Before
-- Jan 1, 2027 everyone starts on Day 1 after it. Later it wipes real workouts too, and everyone starts again on the date you
-- run it (after 9:00 PM: the next one), with nothing to catch up on. Rest days that people have planned go too. Open apps drop the old data by themselves, except the versions
-- from before this was so: those have to be reopened.
--
--   truncate public.notifications, public.skip_transactions, public.rescue_requests, public.daily_logs,
--            public.monthly_wallets;
--   update public.group_players
--      set status = 'ACTIVE', banked_skips = 0, joined_at = now(), settled_through = public.he_first_day(now()) - 1,
--          counts_from = public.he_first_day(now()), revived_count = 0, last_revived_at = null,
--          eliminated_date = null, eliminated_at = null, eliminated_reason = null,
--          grace_start_date = null, grace_deadline_date = null, grace_month = null, left_at = null;
--   update public.app_config set reset_at = now();
--
-- That KEEPS your groups and who is in them, which is what you want if your real friend circles are
-- already set up: nobody has to re-join. If the groups were only test groups too, also run this
-- (it deletes them with everything in them; "Just me" spaces stay, and old invite links stop working):
--
--   delete from public.groups where personal_of is null;
--
-- Groups that everybody has left are only kept for the games in them, which start over here. This removes them:
--
--   delete from public.groups g where not exists (select 1 from public.group_members m where m.group_id = g.id);
-- -----------------------------------------------------------------------------
