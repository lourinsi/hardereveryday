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
-- FRIEND GROUPS: every group is its own game. Workouts, skips (expiring, reserved and
-- scheduled), rescues and eliminations belong to one person IN ONE GROUP, and only that group's
-- members can see them (section 6 RLS). Finishing a workout can also be counted in your other
-- group (log_workout's p_also_group_ids / copy_workout). At most he_max_groups() groups each.
-- "Just me" is a hidden group of one (groups.personal_of): it is only played while its owner is
-- in no real group, and it never eliminates anyone.
--
-- UPGRADING from the version where skips and workouts were shared by all your groups: re-running
-- this file moves each person's data into the group they joined first ("Just me" if they have
-- none). Their other group starts fresh.
--
-- PRE-LAUNCH TESTING: until Jan 1, 2027 00:00 Asia/Manila the server accepts any
-- 2027 date (the app's Preview Date), so the group can test with real data.
-- Wipe it before launch with the RESET snippet at the very bottom.
-- After launch only the real Manila date is loggable, unless an admin runs:
--     update public.app_config set preview_mode = true;
--
-- RULES (mirrors src/lib/harderEveryday.ts exactly — integer math only):
--   Odd day-of-year = STRENGTH, even = CARDIO_CORE (skips never shift it).
--   Normal days   STRENGTH  monthIndex*10 + dayOfMonth        push-ups
--                 CARDIO    monthIndex*10 + (dayOfMonth - 1)  tenths of a km
--   Boss days     last 2 days of a month: target = the month's final day-of-year,
--                 resting costs 3 skips.
--   Special Event Days 100 / 200 / 300 only: the day number in push-ups for a
--                 flat +3 reserved skips (once per member). Push-ups only — the event
--                 can't be split into pull-ups or squats (the Regular cardio still can).
--   STRENGTH units = pullups*12 + pushups*3 + squats                (points × 3: a squat is exactly
--                 1/3 pt, so 3 squats = 1 pt; points are shown rounded to 2 decimals, e.g. 0.33)
--   CARDIO   units = round(km*10)*180 + plank_seconds*20 + jumps*9  (0.1 km = 9 s = 20 jumps)
--   Cleared at ≥ target×3 (strength) / ≥ target×180 (cardio). No 2× farming: the only ways
--   to earn skips are a Special Event (+3) and Save a Friend (+1, May 1+).
--   Wallets: 4 expiring (EXPIRING) + 1 reserved (stored as BANKED) per month.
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
as $$ select 2 $$;

-- -----------------------------------------------------------------------------
-- 2. Pure rule helpers (Asia/Manila calendar, 2027 = 365 days, never stored)
-- -----------------------------------------------------------------------------
create or replace function public.he_today()
returns date language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Manila')::date $$;

create or replace function public.he_day_type(p_date date)
returns text language sql immutable set search_path = ''
as $$ select case when extract(doy from p_date)::int % 2 = 1 then 'STRENGTH' else 'CARDIO_CORE' end $$;

create or replace function public.he_days_in_month(p_date date)
returns int language sql immutable set search_path = ''
as $$
  select (date_trunc('month', p_date::timestamp) + interval '1 month')::date
       - date_trunc('month', p_date::timestamp)::date
$$;

-- Month-End Boss Days: the last 2 days of every month.
create or replace function public.he_is_boss(p_date date)
returns boolean language sql immutable set search_path = ''
as $$ select extract(day from p_date)::int >= public.he_days_in_month(p_date) - 1 $$;

-- Day-of-year of the month's last day (Jan = 31 … Dec = 365).
create or replace function public.he_doy_month_end(p_date date)
returns int language sql immutable set search_path = ''
as $$ select extract(doy from date_trunc('month', p_date::timestamp) + interval '1 month' - interval '1 day')::int $$;

-- Regular target for the day's own type (push-ups on STRENGTH, tenths on CARDIO_CORE).
create or replace function public.he_regular_target(p_date date)
returns int language sql immutable set search_path = ''
as $$
  select case
    when public.he_is_boss(p_date) then public.he_doy_month_end(p_date)
    when public.he_day_type(p_date) = 'STRENGTH'
      then (extract(month from p_date)::int - 1) * 10 + extract(day from p_date)::int
    else (extract(month from p_date)::int - 1) * 10 + extract(day from p_date)::int - 1
  end
$$;

-- Days 100 / 200 / 300 — the only days that can earn the +3 reserved skips.
create or replace function public.he_is_special_event(p_date date)
returns boolean language sql immutable set search_path = ''
as $$ select extract(doy from p_date)::int in (100, 200, 300) $$;

-- Boss days cost 3 skips; Days 100/200/300 (never month-end in 2027) and normal days cost 1.
create or replace function public.he_skip_cost(p_date date)
returns int language sql immutable set search_path = ''
as $$ select case when public.he_is_special_event(p_date) then 1 when public.he_is_boss(p_date) then 3 else 1 end $$;

-- 1× target of a mode: REGULAR = he_regular_target, SPECIAL_EVENT = the day number.
create or replace function public.he_mission_target(p_date date, p_mode text)
returns int language sql immutable set search_path = ''
as $$
  select case when p_mode = 'SPECIAL_EVENT' then extract(doy from p_date)::int
              else public.he_regular_target(p_date) end
$$;

-- Exercise family that scores a log: REGULAR → the date's odd/even type;
-- SPECIAL_EVENT → STRENGTH (CARDIO_CORE only with the cardio-alt policy and cardio-only values).
create or replace function public.he_mission_family(p_date date, p_mode text, p_strength_units int, p_cardio_units int)
returns text language sql stable set search_path = ''
as $$
  select case
    when p_mode is distinct from 'SPECIAL_EVENT' then public.he_day_type(p_date)
    when public.he_policy_special_cardio_alt() and p_strength_units = 0 and p_cardio_units > 0 then 'CARDIO_CORE'
    else 'STRENGTH'
  end
$$;

-- STRENGTH units = points × 3: pull-up 4 pts (12), push-up 1 pt (3), squat 1/3 pt (1).
create or replace function public.he_strength_units(p_pullups int, p_pushups int, p_squats int)
returns int language sql immutable set search_path = ''
as $$ select coalesce(p_pullups, 0) * 12 + coalesce(p_pushups, 0) * 3 + coalesce(p_squats, 0) $$;

-- CARDIO units (LCM 180): 0.1 km = 180, 1 s plank = 20, 1 jump = 9.
create or replace function public.he_cardio_units(p_distance_km numeric, p_plank_seconds int, p_jumps int)
returns int language sql immutable set search_path = ''
as $$
  select round(coalesce(p_distance_km, 0) * 10)::int * 180
       + coalesce(p_plank_seconds, 0) * 20 + coalesce(p_jumps, 0) * 9
$$;

create or replace function public.he_units(
  p_family text, p_pullups int, p_pushups int, p_squats int, p_distance_km numeric, p_plank_seconds int, p_jumps int)
returns int language sql immutable set search_path = ''
as $$
  select case when p_family = 'STRENGTH' then public.he_strength_units(p_pullups, p_pushups, p_squats)
              else public.he_cardio_units(p_distance_km, p_plank_seconds, p_jumps) end
$$;

-- 1× requirement in units for a mode + scoring family.
create or replace function public.he_mission_units(p_date date, p_mode text, p_family text)
returns int language sql immutable set search_path = ''
as $$ select public.he_mission_target(p_date, p_mode) * case when p_family = 'STRENGTH' then 3 else 180 end $$;

-- Regular 1× requirement (rescue loads always use this).
create or replace function public.he_required_units(p_date date)
returns int language sql immutable set search_path = ''
as $$ select public.he_mission_units(p_date, 'REGULAR', public.he_day_type(p_date)) $$;

-- Units → "15.33 pts" / "0.25 km" (error messages).
create or replace function public.he_fmt_units(p_day_type text, p_units int)
returns text language sql immutable set search_path = ''
as $$
  select case when p_day_type = 'STRENGTH'
    then (case when p_units % 3 = 0 then (p_units / 3)::text else to_char(p_units / 3.0, 'FM9999990.00') end) || ' pts'
    else to_char(p_units / 1800.0, case when p_units % 180 = 0 then 'FM9999990.0' else 'FM9999990.00' end) || ' km'
  end
$$;

create or replace function public.he_status_word(p_status text)
returns text language sql immutable set search_path = ''
as $$
  select case p_status when 'SPECIAL_CLEARED' then 'cleared as a Special Event'
                       else lower(p_status) end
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

-- -----------------------------------------------------------------------------
-- 3. Tables
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  display_name      text not null default 'Friend' check (char_length(display_name) between 1 and 40),
  avatar_emoji      text not null default '🐶' check (char_length(avatar_emoji) between 1 and 16),
  avatar_color      text not null default '#FFE27A' check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  role              text not null default 'member' check (role in ('member', 'admin')),
  created_at        timestamptz not null default now()
);
-- The Sept gift is now idempotent through the ledger (reason SEPT_MIDWAY_GIFT).
alter table public.profiles drop column if exists sept_gift_claimed;

-- Friend groups. Each one is its own game (see group_players).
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

-- One person's game in one group. The row outlives the membership: leaving and joining again
-- brings back the same skips and the same ELIMINATED status, so it can't be used as a reset.
create table if not exists public.group_players (
  group_id          uuid not null references public.groups (id) on delete cascade,
  user_id           uuid not null references public.profiles (id) on delete cascade,
  status            text not null default 'ACTIVE' check (status in ('ACTIVE', 'ELIMINATED')),
  eliminated_date   date,
  eliminated_reason text,
  banked_skips      int not null default 0 check (banked_skips >= 0), -- "Reserved" skips in the app
  joined_at         timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- group_id on the next three tables is part of the key; section 4 fills it in on older databases.
create table if not exists public.monthly_wallets (
  group_id            uuid not null references public.groups (id) on delete cascade,
  user_id             uuid not null references public.profiles (id) on delete cascade,
  year_month          text not null check (year_month ~ '^2027-(0[1-9]|1[0-2])$'),
  expiring_skips_left int not null default 4 check (expiring_skips_left between 0 and 4),
  banked_granted      boolean not null default false,
  created_at          timestamptz not null default now(),
  primary key (group_id, user_id, year_month)
);
alter table public.monthly_wallets add column if not exists group_id uuid references public.groups (id) on delete cascade;

create table if not exists public.daily_logs (
  group_id             uuid not null references public.groups (id) on delete cascade,
  user_id              uuid not null references public.profiles (id) on delete cascade,
  log_date             date not null check (log_date between date '2027-01-01' and date '2027-12-31'),
  day_type             text not null check (day_type in ('STRENGTH', 'CARDIO_CORE')),
  mode                 text not null default 'REGULAR',
  -- targets of the chosen mode, computed by trigger from (log_date, mode)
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
  missed_video_reason  text check (char_length(missed_video_reason) <= 280),
  expiring_skips_used  int not null default 0 check (expiring_skips_used between 0 and 4),
  banked_skips_used    int not null default 0 check (banked_skips_used >= 0),
  -- load already committed to carrying friends (Save a Friend)
  rescue_carry_units   int not null default 0 check (rescue_carry_units >= 0),
  finished_at          timestamptz,
  updated_at           timestamptz not null default now(),
  primary key (group_id, user_id, log_date)
);
-- Upgrade a daily_logs table created by an earlier version.
alter table public.daily_logs add column if not exists group_id uuid references public.groups (id) on delete cascade;
alter table public.daily_logs add column if not exists skip_planned boolean not null default false;
alter table public.daily_logs add column if not exists mode text not null default 'REGULAR';
alter table public.daily_logs add column if not exists target_pushups int not null default 0;
alter table public.daily_logs add column if not exists target_tenths int not null default 0;
alter table public.daily_logs add column if not exists jumps int not null default 0;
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

create table if not exists public.rescue_requests (
  id                   uuid primary key default gen_random_uuid(),
  request_date         date not null check (request_date between date '2027-05-01' and date '2027-12-31'),
  target_user_id       uuid not null references public.profiles (id) on delete cascade,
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
  completed_at         timestamptz,
  check (savior_1_id is distinct from target_user_id),
  check (savior_2_id is distinct from target_user_id),
  check (savior_2_id is null or savior_2_id <> savior_1_id)
);
create index if not exists rescue_requests_by_date on public.rescue_requests (request_date);
-- The group an SOS was posted in: only that group's members see it, and it only settles that game.
alter table public.rescue_requests add column if not exists group_id uuid references public.groups (id) on delete cascade;
create index if not exists rescue_requests_by_group on public.rescue_requests (group_id);
-- One live rescue per person per day in each group.
drop index if exists public.rescue_requests_one_live_per_day;
create unique index if not exists rescue_requests_one_live_per_group_day
  on public.rescue_requests (group_id, target_user_id, request_date) where status in ('OPEN', 'COMPLETED');

-- Append-only skip ledger. Reasons: MONTHLY_EXPIRING, MONTHLY_BANKED, SPECIAL_EVENT_BONUS,
-- RESCUE_SOLO, RESCUE_COOP, SKIP_DAY[_AUTO], SKIP_BOSS_DAY[_AUTO], SEPT_MIDWAY_GIFT
-- (and FARMED_2X rows from the retired 2× farming rule, if any were ever granted).
create table if not exists public.skip_transactions (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  log_date   date,
  bucket     text not null check (bucket in ('EXPIRING', 'BANKED')),
  delta      int not null check (delta <> 0),
  reason     text not null,
  ref_id     uuid,
  created_at timestamptz not null default now()
);
alter table public.skip_transactions add column if not exists group_id uuid references public.groups (id) on delete cascade;
create index if not exists skip_transactions_by_user on public.skip_transactions (user_id, id desc);
create index if not exists skip_transactions_by_reason on public.skip_transactions (user_id, reason, log_date);
create index if not exists skip_transactions_by_group on public.skip_transactions (group_id);

-- single-row app config
create table if not exists public.app_config (
  id                  boolean primary key default true check (id),
  preview_mode        boolean not null default false,
  -- strength units per point: 3 since squats became 1/3 pt (a database from the 0.5-pt squat era
  -- gets 2 here, and section 4 converts its stored loads once)
  strength_unit_scale int not null default 3
);
alter table public.app_config add column if not exists strength_unit_scale int not null default 2;
insert into public.app_config (id) values (true) on conflict (id) do nothing;

-- which past days have been settled (statuses at midnight, videos after the grace day)
create table if not exists public.day_closures (
  log_date           date primary key,
  statuses_closed_at timestamptz,
  videos_closed_at   timestamptz
);

-- Row helpers: which family scores a stored log, and how many units it holds.
create or replace function public.he_log_family(l public.daily_logs)
returns text language sql stable set search_path = ''
as $$
  select public.he_mission_family(l.log_date, l.mode,
           public.he_strength_units(l.pullups, l.pushups, l.squats),
           public.he_cardio_units(l.distance_km, l.plank_seconds, l.jumps))
$$;

-- A Special Event done as strength counts push-ups only (it can't be split into pull-ups or squats).
create or replace function public.he_log_units(l public.daily_logs)
returns int language sql stable set search_path = ''
as $$
  select case when l.mode = 'SPECIAL_EVENT' and public.he_log_family(l) = 'STRENGTH'
              then public.he_strength_units(0, l.pushups, 0)
              else public.he_units(public.he_log_family(l), l.pullups, l.pushups, l.squats, l.distance_km, l.plank_seconds, l.jumps)
         end
$$;

-- -----------------------------------------------------------------------------
-- 4. Triggers
-- -----------------------------------------------------------------------------
-- Targets are always computed server-side from (date, mode): clients can't spoof them.
create or replace function public.he_daily_logs_defaults()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_family text;
  v_target int;
begin
  new.day_type := public.he_day_type(new.log_date);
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
    -- Solo 2T → 3T; co-op T + T → ceil(3T/2) + floor(3T/2), exactly what claim_rescue now assigns.
    update public.rescue_requests
       set savior_1_share_units = (savior_1_share_units * 3 + 1) / 2,
           savior_2_share_units = savior_2_share_units * 3 / 2
     where public.he_day_type(request_date) = 'STRENGTH';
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

create or replace function public.he_ledger_append_only()
returns trigger language plpgsql set search_path = ''
as $$
begin
  -- Deleting a whole group or account takes its ledger along (a foreign-key cascade, not a direct delete).
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'skip_transactions is append-only';
end $$;
drop trigger if exists skip_transactions_append_only on public.skip_transactions;
create trigger skip_transactions_append_only before update or delete on public.skip_transactions
  for each row execute function public.he_ledger_append_only();

-- Joining a group (again) → a game there. An existing one is kept as it was.
create or replace function public.he_add_player()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.group_players (group_id, user_id, joined_at) values (new.group_id, new.user_id, new.joined_at)
  on conflict do nothing;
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
drop trigger if exists on_auth_user_created_harder_everyday on auth.users;
create trigger on_auth_user_created_harder_everyday after insert on auth.users
  for each row execute function public.he_handle_new_user();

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
  insert into public.group_players (group_id, user_id, joined_at)
  select m.group_id, m.user_id, m.joined_at from public.group_members m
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

create or replace function public.he_preview_mode()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select c.preview_mode from public.app_config c where c.id), false) $$;

-- Pre-launch: any 2027 date (testing). From Jan 1, 2027: only today in Manila.
create or replace function public.he_can_log_date(p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_date between date '2027-01-01' and date '2027-12-31'
     and (public.he_today() < date '2027-01-01' or p_date = public.he_today() or public.he_preview_mode())
$$;

-- Planning can be saved for any remaining challenge day; completion actions
-- still use he_can_log_date and remain limited to the active day.
create or replace function public.he_can_plan_date(p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_date between date '2027-01-01' and date '2027-12-31'
     and (public.he_today() < date '2027-01-01' or p_date >= public.he_today() or public.he_preview_mode())
$$;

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
alter table public.day_closures      enable row level security;
alter table public.groups            enable row level security;
alter table public.group_members     enable row level security;
alter table public.group_players     enable row level security;

-- Table-level revokes also drop any column grants left by earlier versions.
revoke all on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
              public.skip_transactions, public.app_config, public.day_closures,
              public.groups, public.group_members, public.group_players from anon;
revoke insert, update, delete, truncate, references, trigger
  on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
     public.skip_transactions, public.app_config, public.day_closures,
     public.groups, public.group_members, public.group_players from authenticated;
grant select on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
                public.skip_transactions, public.app_config, public.day_closures,
                public.groups, public.group_members, public.group_players to authenticated;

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
  for select to authenticated using (group_id in (select public.he_my_groups()));

drop policy if exists "group members read ledger" on public.skip_transactions;
create policy "group members read ledger" on public.skip_transactions
  for select to authenticated using (group_id in (select public.he_my_groups()));

drop policy if exists "members read config" on public.app_config;
create policy "members read config" on public.app_config
  for select to authenticated using (public.he_is_member());

drop policy if exists "members read closures" on public.day_closures;
create policy "members read closures" on public.day_closures
  for select to authenticated using (public.he_is_member());

-- -----------------------------------------------------------------------------
-- 7. Internal helpers (NOT callable by clients — see grants in section 9)
-- -----------------------------------------------------------------------------
create or replace function public.he_me()
returns public.profiles language plpgsql stable security definer set search_path = ''
as $$
declare v public.profiles;
begin
  select * into v from public.profiles where id = (select auth.uid());
  if not found then raise exception 'Not signed in (or profile missing)' using errcode = '42501'; end if;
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

-- The caller's own game in one of their groups.
create or replace function public.he_my_player(p_group_id uuid)
returns public.group_players language plpgsql stable security definer set search_path = ''
as $$
declare v public.group_players;
begin
  perform public.he_me();
  if p_group_id is null or not public.he_in_group(p_group_id, (select auth.uid())) then
    raise exception 'You are not in this group';
  end if;
  select * into v from public.group_players where group_id = p_group_id and user_id = (select auth.uid());
  return v;
end $$;

create or replace function public.he_require_active(p public.group_players)
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if p.status <> 'ACTIVE' then
    raise exception '% is eliminated (owes libre food 🍕)', (select display_name from public.profiles where id = p.user_id);
  end if;
end $$;

create or replace function public.he_eliminate(p_group uuid, p_user uuid, p_date date, p_reason text)
returns void language sql security definer set search_path = ''
as $$
  update public.group_players set status = 'ELIMINATED', eliminated_date = p_date, eliminated_reason = p_reason
  where group_id = p_group and user_id = p_user and status = 'ACTIVE'
$$;

-- Carry shares a savior has claimed in this group's still-OPEN rescues that day.
create or replace function public.he_reserved_units(p_group uuid, p_user uuid, p_date date, p_exclude uuid)
returns int language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(case when r.savior_1_id = p_user then r.savior_1_share_units else 0 end
                    + case when r.savior_2_id = p_user then r.savior_2_share_units else 0 end), 0)::int
    from public.rescue_requests r
   where r.group_id = p_group and r.request_date = p_date and r.status = 'OPEN'
     and (p_exclude is null or r.id <> p_exclude)
     and (r.savior_1_id = p_user or r.savior_2_id = p_user)
$$;

-- Spend a rest day: 3 on Boss days, else 1; expiring burns before reserved (mixing allowed).
create or replace function public.he_spend_skip(p_group uuid, p_user uuid, p_date date, p_auto boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_log    public.daily_logs;
  v_wallet public.monthly_wallets;
  v_player public.group_players;
  v_cost   int := public.he_skip_cost(p_date);
  v_exp    int;
  v_bank   int;
  v_reason text := case when public.he_skip_cost(p_date) > 1 then 'SKIP_BOSS_DAY' else 'SKIP_DAY' end
                   || case when p_auto then '_AUTO' else '' end;
begin
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group, p_user, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = p_group and user_id = p_user and log_date = p_date for update;
  if v_log.status <> 'PENDING' then raise exception 'This day is already %', public.he_status_word(v_log.status); end if;
  select * into v_wallet from public.monthly_wallets
   where group_id = p_group and user_id = p_user and year_month = to_char(p_date, 'YYYY-MM') for update;
  if not found then raise exception 'No skip wallet for %', to_char(p_date, 'YYYY-MM'); end if;
  select * into v_player from public.group_players where group_id = p_group and user_id = p_user for update;
  v_exp := least(v_cost, v_wallet.expiring_skips_left);
  v_bank := v_cost - v_exp;
  if v_bank > v_player.banked_skips then
    raise exception '%', case when v_cost > 1 then format('Month-End Boss Day: resting costs %s skips', v_cost)
                              else 'No skips left' end;
  end if;
  update public.monthly_wallets set expiring_skips_left = expiring_skips_left - v_exp
   where group_id = p_group and user_id = p_user and year_month = v_wallet.year_month;
  update public.group_players set banked_skips = banked_skips - v_bank where group_id = p_group and user_id = p_user;
  update public.daily_logs
     set status = 'SKIPPED', expiring_skips_used = v_exp, banked_skips_used = v_bank, finished_at = now(),
         note = case when p_auto then 'Auto-skip at midnight' else note end
   where group_id = p_group and user_id = p_user and log_date = p_date;
  if v_exp > 0 then
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason) values (p_group, p_user, p_date, 'EXPIRING', -v_exp, v_reason);
  end if;
  if v_bank > 0 then
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason) values (p_group, p_user, p_date, 'BANKED', -v_bank, v_reason);
  end if;
  update public.rescue_requests set status = 'CANCELLED'
   where group_id = p_group and target_user_id = p_user and request_date = p_date and status = 'OPEN';
  return jsonb_build_object('cost', v_cost, 'expiring_used', v_exp, 'banked_used', v_bank);
end $$;

-- Mark a log finished. Only a Special Event pays a bonus — finishing a Regular day earns
-- nothing extra (the other way to earn skips is Save a Friend):
--   SPECIAL_EVENT → SPECIAL_CLEARED, +3 reserved (once per player & day)
--   REGULAR       → CLEARED
-- Callers have validated the load and hold the row lock.
create or replace function public.he_finish_log(p_group uuid, p_user uuid, p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_log    public.daily_logs;
  v_status text := 'CLEARED';
  v_bonus  int := 0;
begin
  select * into v_log from public.daily_logs where group_id = p_group and user_id = p_user and log_date = p_date for update;
  if not found then raise exception 'Nothing logged for %', p_date; end if;
  if v_log.mode = 'SPECIAL_EVENT' then
    if not exists (select 1 from public.skip_transactions t
                    where t.group_id = p_group and t.user_id = p_user and t.log_date = p_date and t.reason = 'SPECIAL_EVENT_BONUS') then
      update public.group_players set banked_skips = banked_skips + 3 where group_id = p_group and user_id = p_user;
      insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
      values (p_group, p_user, p_date, 'BANKED', 3, 'SPECIAL_EVENT_BONUS');
      v_bonus := 3;
    end if;
    v_status := 'SPECIAL_CLEARED';
  end if;
  update public.daily_logs
     set status = v_status, finished_at = coalesce(finished_at, now())
   where group_id = p_group and user_id = p_user and log_date = p_date;
  return jsonb_build_object('status', v_status, 'special_bonus', v_bonus);
end $$;

-- "Also count this for …": copy a finished workout into another of the same person's groups, where
-- it finishes that day too. Only an unsettled day is filled in (a planned skip there is dropped);
-- the video check-in is not copied, since each group has its own chat.
-- Returns the new status, or null with no change when that group's day can't take it.
create or replace function public.he_copy_workout(p_user uuid, p_date date, p_from uuid, p_to uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_src public.daily_logs;
  v_dst public.daily_logs;
begin
  if p_to = p_from or not public.he_in_group(p_to, p_user)
     or not exists (select 1 from public.group_players
                     where group_id = p_to and user_id = p_user and status = 'ACTIVE') then return null; end if;
  select * into v_src from public.daily_logs where group_id = p_from and user_id = p_user and log_date = p_date;
  if not found or v_src.status not in ('CLEARED', 'SPECIAL_CLEARED') then return null; end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_to, p_user, p_date) on conflict do nothing;
  select * into v_dst from public.daily_logs where group_id = p_to and user_id = p_user and log_date = p_date for update;
  if v_dst.status <> 'PENDING' then return null; end if;
  -- Carrying a friend there needs the Regular workout.
  if v_src.mode = 'SPECIAL_EVENT' and public.he_reserved_units(p_to, p_user, p_date, null) > 0 then return null; end if;
  update public.daily_logs
     set mode = v_src.mode, pullups = v_src.pullups, pushups = v_src.pushups, squats = v_src.squats,
         distance_km = v_src.distance_km, plank_seconds = v_src.plank_seconds, jumps = v_src.jumps,
         skip_planned = false
   where group_id = p_to and user_id = p_user and log_date = p_date;
  return public.he_finish_log(p_to, p_user, p_date) ->> 'status';
end $$;

-- Lock a savior's REGULAR log, verify free load (beyond their own 1× and other carries), commit the carry.
create or replace function public.he_commit_carry(p_group uuid, p_savior uuid, p_request_id uuid, p_date date, p_share int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_player   public.group_players;
  v_name     text;
  v_log      public.daily_logs;
  v_you      boolean := p_savior = (select auth.uid());
  v_req      int := public.he_required_units(p_date);
  v_capacity int;
begin
  select display_name into v_name from public.profiles where id = p_savior;
  select * into v_player from public.group_players where group_id = p_group and user_id = p_savior;
  perform public.he_require_active(v_player);
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group, p_savior, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = p_group and user_id = p_savior and log_date = p_date for update;
  if v_log.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception '%', case when v_you then 'You must do your own workout today to carry a friend'
                              else v_name || ' didn''t work out today' end;
  end if;
  if v_log.mode = 'SPECIAL_EVENT' then
    raise exception '%', case when v_you then 'You''re on the Special Event today — rescues use the Regular workout'
                              else v_name || ' is on the Special Event today' end;
  end if;
  v_capacity := public.he_log_units(v_log) - v_req
              - v_log.rescue_carry_units - public.he_reserved_units(p_group, p_savior, p_date, p_request_id);
  if v_capacity < p_share then
    raise exception '% % more to carry this load',
      case when v_you then 'You need' else v_name || ' needs' end,
      public.he_fmt_units(v_log.day_type, p_share - v_capacity); -- includes their own 1× if not done yet
  end if;
  update public.daily_logs
     set rescue_carry_units = rescue_carry_units + p_share,
         status = case when status = 'PENDING' then 'CLEARED' else status end,
         finished_at = coalesce(finished_at, now())
   where group_id = p_group and user_id = p_savior and log_date = p_date;
end $$;

-- Saved players get SAVED on the Regular track — never the +3 Special Event bonus.
create or replace function public.he_mark_saved(p_group uuid, p_target uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group, p_target, p_date) on conflict do nothing;
  update public.daily_logs set status = 'SAVED', mode = 'REGULAR', finished_at = now()
   where group_id = p_group and user_id = p_target and log_date = p_date and status = 'PENDING';
  if not found then raise exception 'Target day is already settled'; end if;
end $$;

-- A savior and the friend they carry must both be in the rescue's group.
create or replace function public.he_require_rescue_mates(p_group_id uuid, p_savior uuid, p_target uuid)
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.he_in_group(p_group_id, p_savior) and public.he_in_group(p_group_id, p_target)) then
    raise exception 'You can only save a friend from this rescue''s group';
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

-- Someone is leaving a group: cancel their open SOS there, and step them out of open rescues they
-- claimed there (their partner is promoted, as in cancel_rescue). Completed rescues are untouched.
create or replace function public.he_exit_group_rescues(p_group_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.rescue_requests set status = 'CANCELLED'
   where group_id = p_group_id and status = 'OPEN' and target_user_id = p_user_id;
  update public.rescue_requests set savior_2_id = null
   where group_id = p_group_id and status = 'OPEN' and savior_2_id = p_user_id;
  update public.rescue_requests
     set savior_1_id = savior_2_id, savior_2_id = null,
         mode = case when savior_2_id is null then 'SOLO' else mode end,
         savior_1_share_units = case when savior_2_id is null then 0 else savior_1_share_units end,
         savior_2_share_units = case when savior_2_id is null then 0 else savior_2_share_units end
   where group_id = p_group_id and status = 'OPEN' and savior_1_id = p_user_id;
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
  v_name text := trim(coalesce(p_name, ''));
  g      public.groups;
begin
  v_me := public.he_me();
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
  return g;
end $$;

-- Joining twice is fine. Spaces, hyphens and lowercase in the code are fine too.
create or replace function public.join_group_by_code(p_invite_code text)
returns public.groups language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  g    public.groups;
begin
  v_me := public.he_me();
  select * into g from public.groups
   where invite_code = upper(regexp_replace(coalesce(p_invite_code, ''), '[[:space:]-]', '', 'g'))
     and personal_of is null
     for update;
  if not found then raise exception 'No group found for that invite code'; end if;
  if public.he_in_group(g.id, v_me.id) then return g; end if;
  perform public.he_require_group_slot(v_me.id);
  insert into public.group_members (group_id, user_id) values (g.id, v_me.id) on conflict do nothing;
  return g;
end $$;

-- The last owner hands over to the earliest-joined member; the last member out deletes the group
-- with everything in it. Otherwise the leaver's game stays, ready for when they join again.
create or replace function public.leave_group(p_group_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  perform 1 from public.groups where id = p_group_id for update;
  if not public.he_in_group(p_group_id, v_me.id) or public.he_is_personal(p_group_id) then
    raise exception 'You are not in this group';
  end if;
  perform public.he_exit_group_rescues(p_group_id, v_me.id);
  delete from public.group_members where group_id = p_group_id and user_id = v_me.id;
  if not exists (select 1 from public.group_members where group_id = p_group_id) then
    delete from public.groups where id = p_group_id;
  elsif not exists (select 1 from public.group_members where group_id = p_group_id and role = 'owner') then
    update public.group_members set role = 'owner'
     where group_id = p_group_id
       and user_id = (select m.user_id from public.group_members m
                       where m.group_id = p_group_id order by m.joined_at, m.user_id limit 1);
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

create or replace function public.remove_group_member(p_group_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.he_require_owner(p_group_id);
  if p_user_id = (select auth.uid()) then raise exception 'Use Leave group to remove yourself'; end if;
  if not public.he_in_group(p_group_id, p_user_id) then raise exception 'That person is not in this group'; end if;
  perform public.he_exit_group_rescues(p_group_id, p_user_id);
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
end $$;

-- ---- Skips, workouts and rescues ----------------------------------------------

-- Idempotently backfills Jan..p_year_month for ACTIVE players, in each of their groups:
-- 4 expiring + 1 reserved (banked) per month.
create or replace function public.ensure_wallets_for_month(p_year_month text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_target int;
  v_ym     text;
  v_first  date;
begin
  perform public.he_me();
  if p_year_month !~ '^2027-(0[1-9]|1[0-2])$' then
    raise exception 'Month must be 2027-01 … 2027-12 (got %)', p_year_month;
  end if;
  v_target := substr(p_year_month, 6, 2)::int;
  for m in 1..v_target loop
    v_ym := '2027-' || lpad(m::text, 2, '0');
    v_first := make_date(2027, m, 1);

    with created as (
      insert into public.monthly_wallets (group_id, user_id, year_month, expiring_skips_left, banked_granted)
      select p.group_id, p.user_id, v_ym, 4, false from public.group_players p
       where p.status = 'ACTIVE'
         and p.joined_at < ((v_first + interval '1 month')::timestamp at time zone 'Asia/Manila')
         and public.he_in_play(p.group_id, p.user_id)
      on conflict (group_id, user_id, year_month) do nothing
      returning group_id, user_id
    )
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
    select group_id, user_id, v_first, 'EXPIRING', 4, 'MONTHLY_EXPIRING' from created;

    with granted as (
      update public.monthly_wallets w set banked_granted = true
        from public.group_players p
       where w.group_id = p.group_id and w.user_id = p.user_id and w.year_month = v_ym
         and not w.banked_granted and p.status = 'ACTIVE'
      returning w.group_id, w.user_id
    ), bumped as (
      update public.group_players p set banked_skips = p.banked_skips + 1
        from granted g where p.group_id = g.group_id and p.user_id = g.user_id
      returning p.group_id, p.user_id
    )
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
    select group_id, user_id, v_first, 'BANKED', 1, 'MONTHLY_BANKED' from bumped;
  end loop;

  -- Sept 1 midway gift (+3 reserved): OFF by default. To enable it, make
  -- he_policy_sept_gift() return true (section 1) AND set ENABLE_SEPT_GIFT = true
  -- in src/lib/harderEveryday.ts. Idempotent through the ledger (one gift per player per group).
  if public.he_policy_sept_gift() and v_target >= 9 then
    perform pg_advisory_xact_lock(hashtext('harder-everyday:sept-gift'));
    with gifted as (
      update public.group_players p set banked_skips = p.banked_skips + 3
       where p.status = 'ACTIVE'
         and public.he_in_play(p.group_id, p.user_id)
         and not exists (select 1 from public.skip_transactions t
                          where t.group_id = p.group_id and t.user_id = p.user_id and t.reason = 'SEPT_MIDWAY_GIFT')
      returning p.group_id, p.user_id
    )
    insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason)
    select group_id, user_id, date '2027-09-01', 'BANKED', 3, 'SEPT_MIDWAY_GIFT' from gifted;
  end if;
end $$;

-- Save progress (p_mark_finished = false keeps PENDING for split sets) or finish the day.
-- p_is_special_event: Days 100/200/300 only — the day number in push-ups (push-ups only,
-- no pull-ups or squats) for a flat +3 reserved skips (once). The mode can change while PENDING and locks once the day is
-- finished. Finishing always needs exactly 1× (plus any friend you carry): no 2× farming.
-- p_also_group_ids: once finished, also count it in these other groups of yours (he_copy_workout).
-- The result lists the ones that took it: also: [{group_id, status}].
create or replace function public.log_workout(
  p_group_id         uuid,
  p_date             date,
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
  v_family    text;
  v_req       int;
  v_units     int;
  v_need      int;
  v_reserved  int;
  v_finishing boolean := coalesce(p_mark_finished, false);
  v_result    jsonb;
  v_also      jsonb := '[]';
  v_to        uuid;
  v_copied    text;
begin
  v_me := public.he_my_player(p_group_id);
  perform public.he_require_active(v_me);
  if not public.he_can_plan_date(p_date) then raise exception 'You can only plan today or a future challenge day'; end if;
  if v_mode = 'SPECIAL_EVENT' and not public.he_is_special_event(p_date) then
    raise exception 'Special Event is only on Days 100, 200 and 300';
  end if;
  if least(v_pull, v_push, v_squat, v_plank, v_jumps) < 0 or v_dist < 0 then raise exception 'Values must be zero or more'; end if;
  if greatest(v_pull, v_push, v_squat, v_plank, v_jumps) > 99999 or v_dist > 9999.9 then
    raise exception 'That is a suspicious amount of exercise';
  end if;

  -- Only the mission's own exercise family counts.
  v_family := public.he_mission_family(p_date, v_mode,
                public.he_strength_units(v_pull, v_push, v_squat),
                public.he_cardio_units(v_dist, v_plank, v_jumps));
  if v_family = 'STRENGTH' then
    v_dist := 0; v_plank := 0; v_jumps := 0;
  else
    v_pull := 0; v_push := 0; v_squat := 0;
  end if;
  -- The Special Event can't be split: push-ups only (refused rather than silently dropped).
  if v_mode = 'SPECIAL_EVENT' and v_family = 'STRENGTH' and (v_pull > 0 or v_squat > 0) then
    raise exception 'The Special Event is push-ups only — no pull-ups or squats';
  end if;
  v_units := public.he_units(v_family, v_pull, v_push, v_squat, v_dist, v_plank, v_jumps);
  v_req := public.he_mission_units(p_date, v_mode, v_family);

  perform public.ensure_wallets_for_month(to_char(p_date, 'YYYY-MM'));
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date for update;
  if v_log.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception 'This day is already %', public.he_status_word(v_log.status);
  end if;
  if v_log.status in ('CLEARED', 'SPECIAL_CLEARED') and v_log.mode <> v_mode then
    raise exception 'You already finished today''s % — that choice is locked',
      case when v_log.mode = 'SPECIAL_EVENT' then 'Special Event' else 'Regular workout' end;
  end if;
  if v_finishing and v_log.skip_planned then
    raise exception 'Untick your scheduled skip before finishing this workout';
  end if;
  if p_date > public.he_today() and public.he_today() >= date '2027-01-01' and not public.he_preview_mode()
     and (v_finishing or p_video_posted is not null or v_log.status <> 'PENDING') then
    raise exception 'Future days can only have workout progress planned';
  end if;
  v_reserved := public.he_reserved_units(p_group_id, v_me.user_id, p_date, null);
  if v_mode = 'SPECIAL_EVENT' and (v_log.rescue_carry_units > 0 or v_reserved > 0) then
    raise exception 'You''re carrying a friend today — rescues use the Regular workout, so the Special Event is off';
  end if;

  v_finishing := v_finishing or v_log.status in ('CLEARED', 'SPECIAL_CLEARED');
  v_need := v_req + v_log.rescue_carry_units;
  if v_finishing and v_units < v_need then
    raise exception 'Not enough yet — % / %', public.he_fmt_units(v_family, v_units), public.he_fmt_units(v_family, v_need);
  end if;

  update public.daily_logs
     set mode = v_mode, pullups = v_pull, pushups = v_push, squats = v_squat,
         distance_km = v_dist, plank_seconds = v_plank, jumps = v_jumps,
         video_posted = coalesce(p_video_posted, video_posted),
         note = case when p_note is null then note else nullif(left(trim(p_note), 280), '') end
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;

  if v_finishing then
    v_result := public.he_finish_log(p_group_id, v_me.user_id, p_date);
    for v_to in select distinct x from unnest(p_also_group_ids) x order by x loop
      v_copied := public.he_copy_workout(v_me.user_id, p_date, p_group_id, v_to);
      if v_copied is not null then
        v_also := v_also || jsonb_build_object('group_id', v_to, 'status', v_copied);
      end if;
    end loop;
  else
    v_result := jsonb_build_object('status', v_log.status, 'special_bonus', 0);
  end if;
  return v_result || jsonb_build_object('units', v_units, 'required', v_req, 'also', v_also);
end $$;

-- "Count it here too": bring a workout you already finished in one group into another one.
create or replace function public.copy_workout(p_date date, p_from_group_id uuid, p_to_group_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.group_players;
  v_status text;
begin
  v_me := public.he_my_player(p_from_group_id);
  v_me := public.he_my_player(p_to_group_id);
  perform public.he_require_active(v_me);
  if not public.he_can_log_date(p_date) then raise exception 'You can only finish today''s workout (Asia/Manila)'; end if;
  v_status := public.he_copy_workout(v_me.user_id, p_date, p_from_group_id, p_to_group_id);
  if v_status is null then raise exception 'That workout can''t be counted here — log it instead'; end if;
  return v_status;
end $$;

-- Rest day: 3 skips on Boss days, 1 on Days 100/200/300 and normal days; expiring first.
create or replace function public.use_skip(p_group_id uuid, p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id);
  perform public.he_require_active(v_me);
  if not public.he_can_log_date(p_date) then raise exception 'You can only skip today (Asia/Manila)'; end if;
  perform public.ensure_wallets_for_month(to_char(p_date, 'YYYY-MM'));
  return public.he_spend_skip(p_group_id, v_me.user_id, p_date, false);
end $$;

create or replace function public.set_skip_planned(p_group_id uuid, p_date date, p_planned boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id);
  perform public.he_require_active(v_me);
  if not public.he_can_plan_date(p_date) then raise exception 'You can only plan a skip for today or a future challenge day'; end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  update public.daily_logs
     set skip_planned = coalesce(p_planned, false)
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date and status = 'PENDING';
  if not found then raise exception 'This day is already settled'; end if;
end $$;

create or replace function public.set_video_posted(p_group_id uuid, p_date date, p_posted boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id);
  perform public.he_require_active(v_me);
  if not public.he_can_log_date(p_date) then raise exception 'The GC video check-in closes at midnight (Asia/Manila)'; end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  update public.daily_logs set video_posted = coalesce(p_posted, false)
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date and status <> 'MISSED';
  if not found then raise exception 'This day was missed'; end if;
end $$;

-- A forgotten video can be explained until the end of the following day.
create or replace function public.set_missed_video_reason(p_group_id uuid, p_date date, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.group_players;
begin
  v_me := public.he_my_player(p_group_id);
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write a short reason'; end if;
  if not (public.he_can_log_date(p_date) or p_date between public.he_today() - 1 and public.he_today()) then
    raise exception 'Too late to explain this video';
  end if;
  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, v_me.user_id, p_date) on conflict do nothing;
  update public.daily_logs set missed_video_reason = left(trim(p_reason), 280)
   where group_id = p_group_id and user_id = v_me.user_id and log_date = p_date;
end $$;

-- Open an SOS, in one of your groups, for a friend there (or yourself) who can't afford today's
-- skip (0 skips on a normal day, fewer than 3 on a Boss day). May 1+.
-- A friend has at most one live rescue a day in each group; asking again returns the same one.
drop function if exists public.request_rescue(uuid, date); -- had no group: would bypass the checks below
create or replace function public.request_rescue(p_target_user_id uuid, p_date date, p_group_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.group_players;
  v_target public.group_players;
  v_name   text;
  v_log    public.daily_logs;
  r        public.rescue_requests;
  v_exp    int;
  v_id     uuid;
begin
  if p_group_id is null or public.he_is_personal(p_group_id) then raise exception 'Pick a group to post this SOS in'; end if;
  v_me := public.he_my_player(p_group_id);
  perform public.he_require_active(v_me);
  if not public.he_in_group(p_group_id, p_target_user_id) then raise exception 'That friend is not in this group'; end if;
  if not public.he_can_log_date(p_date) then raise exception 'Rescues happen on the day itself'; end if;
  if p_date < date '2027-05-01' then raise exception 'Save a Friend unlocks May 1, 2027'; end if;
  select display_name into v_name from public.profiles where id = p_target_user_id;
  perform public.ensure_wallets_for_month(to_char(p_date, 'YYYY-MM'));
  select * into v_target from public.group_players where group_id = p_group_id and user_id = p_target_user_id;
  perform public.he_require_active(v_target);

  insert into public.daily_logs (group_id, user_id, log_date) values (p_group_id, p_target_user_id, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where group_id = p_group_id and user_id = p_target_user_id and log_date = p_date for update;
  select * into r from public.rescue_requests
   where group_id = p_group_id and target_user_id = p_target_user_id and request_date = p_date and status in ('OPEN', 'COMPLETED')
     for update;
  if found then return r.id; end if;
  if v_log.status <> 'PENDING' then
    raise exception '%''s day is already %', v_name, public.he_status_word(v_log.status);
  end if;
  select coalesce(max(w.expiring_skips_left), 0) into v_exp from public.monthly_wallets w
   where w.group_id = p_group_id and w.user_id = p_target_user_id and w.year_month = to_char(p_date, 'YYYY-MM');
  if v_exp + v_target.banked_skips >= public.he_skip_cost(p_date) then
    raise exception '% still has enough skips — no rescue needed', v_name;
  end if;
  insert into public.rescue_requests (request_date, target_user_id, group_id) values (p_date, p_target_user_id, p_group_id)
  returning id into v_id;
  return v_id;
end $$;

-- First savior picks SOLO (carries the full 1×) or COOP (splits it); a 2nd savior turns it COOP.
-- Rescue loads always use the REGULAR mission; a savior on the Special Event can't carry.
create or replace function public.claim_rescue(p_request_id uuid, p_mode text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me   public.group_players;
  r      public.rescue_requests;
  v_own  public.daily_logs;
  v_req  int;
  v_half int;
begin
  perform public.he_me();
  if p_mode not in ('SOLO', 'COOP') then raise exception 'Mode must be SOLO or COOP'; end if;
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'OPEN' then raise exception 'This rescue is closed'; end if;
  if not public.he_can_log_date(r.request_date) then raise exception 'Rescues happen on the day itself'; end if;
  if r.target_user_id = (select auth.uid()) then raise exception 'You can''t carry yourself'; end if;
  perform public.he_require_rescue_mates(r.group_id, (select auth.uid()), r.target_user_id);
  v_me := public.he_my_player(r.group_id);
  perform public.he_require_active(v_me);
  select * into v_own from public.daily_logs where group_id = r.group_id and user_id = v_me.user_id and log_date = r.request_date;
  if found and v_own.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception 'You must do your own workout today to carry a friend';
  end if;
  if found and v_own.mode = 'SPECIAL_EVENT' then
    raise exception 'You''re on the Special Event today — rescues use the Regular workout';
  end if;
  v_req := public.he_required_units(r.request_date);
  v_half := v_req / 2;
  if r.savior_1_id is null or r.savior_1_id = v_me.user_id then
    if p_mode = 'SOLO' and r.savior_2_id is null then
      update public.rescue_requests
         set savior_1_id = v_me.user_id, mode = 'SOLO', savior_1_share_units = v_req, savior_2_share_units = 0
       where id = r.id;
    else
      update public.rescue_requests
         set savior_1_id = v_me.user_id, mode = 'COOP', savior_1_share_units = v_req - v_half, savior_2_share_units = v_half
       where id = r.id;
    end if;
  elsif r.savior_2_id is null then
    update public.rescue_requests
       set savior_2_id = v_me.user_id, mode = 'COOP', savior_1_share_units = v_req - v_half, savior_2_share_units = v_half
     where id = r.id;
  else
    raise exception 'This rescue already has two saviors';
  end if;
end $$;

-- Target cancels the SOS; a savior steps out (their partner is promoted).
create or replace function public.cancel_rescue(p_request_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  r    public.rescue_requests;
begin
  v_me := public.he_me();
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'OPEN' then raise exception 'This rescue is closed'; end if;
  if v_me.id = r.target_user_id then
    update public.rescue_requests set status = 'CANCELLED' where id = r.id;
  elsif v_me.id = r.savior_2_id then
    update public.rescue_requests set savior_2_id = null where id = r.id;
  elsif v_me.id = r.savior_1_id then
    update public.rescue_requests
       set savior_1_id = r.savior_2_id, savior_2_id = null,
           mode = case when r.savior_2_id is null then 'SOLO' else r.mode end,
           savior_1_share_units = case when r.savior_2_id is null then 0 else r.savior_1_share_units end,
           savior_2_share_units = case when r.savior_2_id is null then 0 else r.savior_2_share_units end
     where id = r.id;
  else
    raise exception 'You are not part of this rescue';
  end if;
end $$;

-- Solo: savior did own 1× + target's 1× (2× total) → target SAVED, savior strictly +1 reserved.
create or replace function public.complete_rescue_solo(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  r    public.rescue_requests;
begin
  v_me := public.he_me();
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'OPEN' or r.mode <> 'SOLO' or r.savior_1_id is null then
    raise exception 'Rescue is not ready';
  end if;
  if v_me.id <> r.target_user_id and v_me.id is distinct from r.savior_1_id then
    raise exception 'You are not part of this rescue';
  end if;
  if r.request_date < date '2027-05-01' then raise exception 'Save a Friend unlocks May 1, 2027'; end if;
  if not public.he_can_log_date(r.request_date) then raise exception 'Rescues must be completed before midnight'; end if;

  perform public.he_require_rescue_mates(r.group_id, r.savior_1_id, r.target_user_id);
  perform public.he_commit_carry(r.group_id, r.savior_1_id, r.id, r.request_date, r.savior_1_share_units);
  perform public.he_mark_saved(r.group_id, r.target_user_id, r.request_date);
  update public.group_players set banked_skips = banked_skips + 1 where group_id = r.group_id and user_id = r.savior_1_id;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, ref_id)
  values (r.group_id, r.savior_1_id, r.request_date, 'BANKED', 1, 'RESCUE_SOLO', r.id);
  update public.rescue_requests
     set status = 'COMPLETED', completed_at = now(), skip_recipient_id = r.savior_1_id
   where id = r.id;
  return jsonb_build_object('awarded_to', r.savior_1_id);
end $$;

-- Co-op: both saviors did own 1× + their share → target SAVED. The single +1 waits for award_coop_skip.
create or replace function public.complete_rescue_coop(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  r    public.rescue_requests;
begin
  v_me := public.he_me();
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'OPEN' or r.mode <> 'COOP' or r.savior_1_id is null or r.savior_2_id is null then
    raise exception 'Co-op rescue needs two saviors';
  end if;
  if v_me.id <> r.target_user_id and v_me.id <> r.savior_1_id and v_me.id <> r.savior_2_id then
    raise exception 'You are not part of this rescue';
  end if;
  if r.request_date < date '2027-05-01' then raise exception 'Save a Friend unlocks May 1, 2027'; end if;
  if not public.he_can_log_date(r.request_date) then raise exception 'Rescues must be completed before midnight'; end if;

  perform public.he_require_rescue_mates(r.group_id, r.savior_1_id, r.target_user_id);
  perform public.he_require_rescue_mates(r.group_id, r.savior_2_id, r.target_user_id);
  perform public.he_commit_carry(r.group_id, r.savior_1_id, r.id, r.request_date, r.savior_1_share_units);
  perform public.he_commit_carry(r.group_id, r.savior_2_id, r.id, r.request_date, r.savior_2_share_units);
  perform public.he_mark_saved(r.group_id, r.target_user_id, r.request_date);
  update public.rescue_requests set status = 'COMPLETED', completed_at = now() where id = r.id;
  return jsonb_build_object('awaiting_pick', true);
end $$;

-- Saved friend picks which co-op savior receives the single +1 reserved skip
-- (strictly +1 total, even on Boss days; the rescued friend never gets the +3).
-- Both saviors were checked against the group when the rescue completed, so one who has since left
-- the group can still be picked: the load was carried.
create or replace function public.award_coop_skip(p_request_id uuid, p_recipient_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  r    public.rescue_requests;
begin
  v_me := public.he_me();
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'COMPLETED' or r.mode <> 'COOP' then raise exception 'Rescue is not a completed co-op'; end if;
  if r.request_date < date '2027-05-01' then raise exception 'Save a Friend unlocks May 1, 2027'; end if;
  if r.skip_recipient_id is not null then raise exception 'The skip was already awarded'; end if;
  if v_me.id <> r.target_user_id then raise exception 'Only the saved friend picks'; end if;
  if p_recipient_id is distinct from r.savior_1_id and p_recipient_id is distinct from r.savior_2_id then
    raise exception 'Pick one of the saviors';
  end if;
  update public.rescue_requests set skip_recipient_id = p_recipient_id where id = r.id;
  update public.group_players set banked_skips = banked_skips + 1 where group_id = r.group_id and user_id = p_recipient_id;
  insert into public.skip_transactions (group_id, user_id, log_date, bucket, delta, reason, ref_id)
  values (r.group_id, p_recipient_id, r.request_date, 'BANKED', 1, 'RESCUE_COOP', r.id);
end $$;

-- Thank-you tax: the saved friend confirms public Stories on Facebook AND Instagram.
create or replace function public.confirm_thank_you(p_request_id uuid, p_fb boolean, p_ig boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.rescue_requests set fb_story_posted = coalesce(p_fb, false), ig_story_posted = coalesce(p_ig, false)
   where id = p_request_id and target_user_id = (select auth.uid()) and status = 'COMPLETED';
  if not found then raise exception 'Only the saved friend can confirm, after the rescue completes'; end if;
end $$;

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

-- Settle a past day for every player in every group (idempotent; anyone signed in may call):
--  • planned skip (if affordable) → SKIPPED
--  • saved progress that meets the target → finished exactly as tapping FINISHED
--    (a Special Event still pays +3)
--  • else auto-skip if affordable, else MISSED → ELIMINATED (libre food)
--  • after the grace day: settled day without video and without reason → ELIMINATED
-- "Just me" has no group chat and nobody to buy food for: days are settled, but nobody is eliminated.
create or replace function public.close_day(p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_c      public.day_closures;
  v_log    public.daily_logs;
  v_player public.group_players;
  v_exp    int;
  v_afford boolean;
  v_need   int;
  v_label  text := to_char(p_date, 'Mon FMDD');
  rec      record;
begin
  perform public.he_me();
  if p_date < date '2027-01-01' or p_date > date '2027-12-31' or p_date >= public.he_today() then
    return jsonb_build_object('closed', false);
  end if;
  insert into public.day_closures (log_date) values (p_date) on conflict do nothing;
  select * into v_c from public.day_closures where log_date = p_date for update;

  if v_c.statuses_closed_at is null then
    perform public.ensure_wallets_for_month(to_char(p_date, 'YYYY-MM'));
    update public.rescue_requests set status = 'CANCELLED' where request_date = p_date and status = 'OPEN';
    for rec in
      select p.group_id, p.user_id, public.he_is_personal(p.group_id) as solo from public.group_players p
       where p.status = 'ACTIVE'
         and p.joined_at < ((p_date + 1)::timestamp at time zone 'Asia/Manila')
         and public.he_in_play(p.group_id, p.user_id)
       order by p.group_id, p.user_id
    loop
      insert into public.daily_logs (group_id, user_id, log_date) values (rec.group_id, rec.user_id, p_date) on conflict do nothing;
      select * into v_log from public.daily_logs where group_id = rec.group_id and user_id = rec.user_id and log_date = p_date for update;
      continue when v_log.status <> 'PENDING';
      select * into v_player from public.group_players where group_id = rec.group_id and user_id = rec.user_id;
      select coalesce(max(w.expiring_skips_left), 0) into v_exp from public.monthly_wallets w
       where w.group_id = rec.group_id and w.user_id = rec.user_id and w.year_month = to_char(p_date, 'YYYY-MM');
      v_afford := v_exp + v_player.banked_skips >= public.he_skip_cost(p_date);
      if v_log.skip_planned and v_afford then
        perform public.he_spend_skip(rec.group_id, rec.user_id, p_date, true);
        continue;
      end if;
      v_need := public.he_mission_units(p_date, v_log.mode, public.he_log_family(v_log)) + v_log.rescue_carry_units;
      if public.he_log_units(v_log) >= v_need then
        perform public.he_finish_log(rec.group_id, rec.user_id, p_date);
      elsif v_afford then
        perform public.he_spend_skip(rec.group_id, rec.user_id, p_date, true);
      else
        update public.daily_logs set status = 'MISSED' where group_id = rec.group_id and user_id = rec.user_id and log_date = p_date;
        if not rec.solo then
          perform public.he_eliminate(rec.group_id, rec.user_id, p_date,
            format('Missed %s with no skips left & no rescue — owes libre food 🍕', v_label));
        end if;
      end if;
    end loop;
    update public.day_closures set statuses_closed_at = now() where log_date = p_date;
  end if;

  if v_c.videos_closed_at is null and p_date <= public.he_today() - 2 then
    for rec in
      select l.group_id, l.user_id
        from public.daily_logs l
        join public.group_players p on p.group_id = l.group_id and p.user_id = l.user_id
       where l.log_date = p_date and p.status = 'ACTIVE'
         and public.he_in_group(l.group_id, l.user_id) and not public.he_is_personal(l.group_id)
         and l.status in ('CLEARED', 'SPECIAL_CLEARED', 'SKIPPED', 'SAVED')
         and not l.video_posted and coalesce(trim(l.missed_video_reason), '') = ''
    loop
      perform public.he_eliminate(rec.group_id, rec.user_id, p_date,
        format('No GC video or explanation for %s — owes libre food 🍕', v_label));
    end loop;
    update public.day_closures set videos_closed_at = now() where log_date = p_date;
  end if;
  return jsonb_build_object('closed', true);
end $$;

-- Closes every past 2027 day that is not fully closed yet, oldest first. Every
-- member's app calls this on open, so days still close (auto-skip / MISSED /
-- video check) even after the whole group took a multi-day break from the app.
create or replace function public.close_overdue_days()
returns int language plpgsql security definer set search_path = ''
as $$
declare
  d date;
  n int := 0;
begin
  perform public.he_me();
  for d in
    select g::date
      from generate_series(timestamp '2027-01-01',
                           least(public.he_today() - 1, date '2027-12-31')::timestamp,
                           interval '1 day') g
     where not exists (
       select 1 from public.day_closures c
        where c.log_date = g::date and c.statuses_closed_at is not null and c.videos_closed_at is not null)
     order by 1
  loop
    perform public.close_day(d);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Escape hatch for the group's owner (or an app admin in that group): reinstate someone after a
-- glitch, or eliminate by group vote. Only counts in this group.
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
  update public.group_players
     set status = p_status,
         eliminated_date = case when p_status = 'ACTIVE' then null else coalesce(eliminated_date, public.he_today()) end,
         eliminated_reason = case when p_status = 'ACTIVE' then null else coalesce(eliminated_reason, 'Set by the group owner') end
   where group_id = p_group_id and user_id = p_user_id;
end $$;

-- -----------------------------------------------------------------------------
-- 9. Function privileges: internal helpers are private; RPCs are for signed-in members.
-- -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.he_me()',
    'public.he_my_player(uuid)',
    'public.he_require_active(public.group_players)',
    'public.he_eliminate(uuid, uuid, date, text)',
    'public.he_reserved_units(uuid, uuid, date, uuid)',
    'public.he_spend_skip(uuid, uuid, date, boolean)',
    'public.he_finish_log(uuid, uuid, date)',
    'public.he_copy_workout(uuid, date, uuid, uuid)',
    'public.he_commit_carry(uuid, uuid, uuid, date, integer)',
    'public.he_mark_saved(uuid, uuid, date)',
    'public.he_handle_new_user()',
    'public.he_ledger_append_only()',
    'public.he_add_player()',
    'public.he_ensure_personal(uuid)',
    'public.he_in_group(uuid, uuid)',
    'public.he_is_personal(uuid)',
    'public.he_group_count(uuid)',
    'public.he_in_play(uuid, uuid)',
    'public.he_require_group_slot(uuid)',
    'public.he_require_rescue_mates(uuid, uuid, uuid)',
    'public.he_new_invite_code()',
    'public.he_require_owner(uuid)',
    'public.he_exit_group_rescues(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;

  foreach f in array array[
    'public.ensure_wallets_for_month(text)',
    'public.log_workout(uuid, date, integer, integer, integer, numeric, integer, integer, boolean, boolean, text, boolean, uuid[])',
    'public.copy_workout(date, uuid, uuid)',
    'public.use_skip(uuid, date)',
    'public.set_skip_planned(uuid, date, boolean)',
    'public.set_video_posted(uuid, date, boolean)',
    'public.set_missed_video_reason(uuid, date, text)',
    'public.create_group(text, text)',
    'public.join_group_by_code(text)',
    'public.leave_group(uuid)',
    'public.rename_group(uuid, text, text)',
    'public.regenerate_invite_code(uuid)',
    'public.remove_group_member(uuid, uuid)',
    'public.request_rescue(uuid, date, uuid)',
    'public.claim_rescue(uuid, text)',
    'public.cancel_rescue(uuid)',
    'public.complete_rescue_solo(uuid)',
    'public.complete_rescue_coop(uuid)',
    'public.award_coop_skip(uuid, uuid)',
    'public.confirm_thank_you(uuid, boolean, boolean)',
    'public.update_profile(text, text, text)',
    'public.close_day(date)',
    'public.close_overdue_days()',
    'public.admin_set_member_status(uuid, uuid, text)',
    'public.he_is_member()',
    'public.he_is_group_member(uuid)',
    'public.he_my_groups()',
    'public.he_shares_group(uuid)',
    'public.he_preview_mode()',
    'public.he_can_log_date(date)',
    'public.he_can_plan_date(date)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 10. Realtime: push group changes to every open app
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['daily_logs', 'profiles', 'monthly_wallets', 'rescue_requests', 'groups', 'group_members', 'group_players'] loop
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
-- RESET TEST DATA — run manually before Jan 1, 2027 after pre-launch testing:
--
--   truncate public.skip_transactions, public.rescue_requests, public.daily_logs,
--            public.monthly_wallets, public.day_closures;
--   update public.group_players
--      set banked_skips = 0, status = 'ACTIVE', eliminated_date = null, eliminated_reason = null;
--
-- That KEEPS your groups and who is in them, which is what you want if your real friend circles are
-- already set up: nobody has to re-join. If the groups were only test groups too, also run this
-- (it deletes them with everything in them; "Just me" spaces stay, and old invite links stop working):
--
--   delete from public.groups where personal_of is null;
-- -----------------------------------------------------------------------------
