-- =============================================================================
-- Harder Everyday — Supabase schema (Postgres 15+). Idempotent: safe to re-run.
-- =============================================================================
-- ONE-TIME SETUP
--  1. Create a Supabase project (free tier is plenty: the app stores 0 MB of
--     media — proof videos stay in your group chat, never in Storage).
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
--  4. Project Settings → API (or the "Connect" button): copy the Project URL and
--     the anon / publishable key into .env.local at the repo root:
--         VITE_SUPABASE_URL=https://<project-ref>.supabase.co
--         VITE_SUPABASE_ANON_KEY=<anon-or-publishable-key>
--     then restart `npm run dev`. (Empty .env.local = Local Demo Mode.)
--  5. Every friend signs up once; the FIRST account becomes admin. Then
--     Authentication → Settings: disable "Allow new users to sign up".
--
-- PRE-LAUNCH TESTING: until Jan 1, 2027 00:00 Asia/Manila the server accepts any
-- 2027 date (the app's Preview Date), so the group can test with real data.
-- Wipe it before launch with the RESET snippet at the very bottom.
-- After launch only the real Manila date is loggable, unless an admin runs:
--     update public.app_config set preview_mode = true;
--
-- Integer math (mirrors src/lib/harderEveryday.ts exactly):
--   STRENGTH units = pullups*40 + pushups*10 + squats*5      (points × 10)
--   CARDIO   units = round(distance_km*10)::int*6 + plank_s  (seconds; 0.1 km = 6 s)
--   1× when units >= required, 2× (farm) when units >= 2 × required.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Pure rule helpers (Asia/Manila calendar, 2027 = 365 days)
-- -----------------------------------------------------------------------------
create or replace function public.he_today()
returns date language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Manila')::date $$;

create or replace function public.he_day_type(p_date date)
returns text language sql immutable set search_path = ''
as $$ select case when extract(doy from p_date)::int % 2 = 1 then 'STRENGTH' else 'CARDIO_CORE' end $$;

-- monthStart = 15 + monthIndex*5 ; base = monthStart + (dayOfMonth - 1)
create or replace function public.he_base_target(p_date date)
returns int language sql immutable set search_path = ''
as $$ select 15 + (extract(month from p_date)::int - 1) * 5 + (extract(day from p_date)::int - 1) $$;

-- tenths of a km: Jan 2 = 15 (1.5 km), Dec 30 = 100 (10.0 km), otherwise = base
create or replace function public.he_cardio_tenths(p_date date)
returns int language sql immutable set search_path = ''
as $$
  select case p_date when date '2027-01-02' then 15 when date '2027-12-30' then 100
         else public.he_base_target(p_date) end
$$;

create or replace function public.he_days_in_month(p_date date)
returns int language sql immutable set search_path = ''
as $$
  select (date_trunc('month', p_date::timestamp) + interval '1 month')::date
       - date_trunc('month', p_date::timestamp)::date
$$;

-- last 2 days of every month: resting costs 2 skips
create or replace function public.he_is_locked(p_date date)
returns boolean language sql immutable set search_path = ''
as $$ select extract(day from p_date)::int >= public.he_days_in_month(p_date) - 1 $$;

create or replace function public.he_skip_cost(p_date date)
returns int language sql immutable set search_path = ''
as $$ select case when public.he_is_locked(p_date) then 2 else 1 end $$;

create or replace function public.he_required_units(p_date date)
returns int language sql immutable set search_path = ''
as $$
  select case when public.he_day_type(p_date) = 'STRENGTH' then public.he_base_target(p_date) * 10
              else public.he_cardio_tenths(p_date) * 6 end
$$;

create or replace function public.he_units(
  p_day_type text, p_pullups int, p_pushups int, p_squats int, p_distance_km numeric, p_plank_seconds int)
returns int language sql immutable set search_path = ''
as $$
  select case when p_day_type = 'STRENGTH' then p_pullups * 40 + p_pushups * 10 + p_squats * 5
              else round(p_distance_km * 10)::int * 6 + p_plank_seconds end
$$;

create or replace function public.he_fmt_units(p_day_type text, p_units int)
returns text language sql immutable set search_path = ''
as $$
  select case when p_day_type = 'STRENGTH'
    then (case when p_units % 10 = 0 then (p_units / 10)::text else to_char(p_units / 10.0, 'FM999990.0') end) || ' pts'
    else to_char(p_units / 60.0, 'FM99990.0') || ' km' end
$$;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  display_name      text not null default 'Friend' check (char_length(display_name) between 1 and 40),
  avatar_emoji      text not null default '🐶' check (char_length(avatar_emoji) between 1 and 16),
  avatar_color      text not null default '#FFE27A' check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  role              text not null default 'member' check (role in ('member', 'admin')),
  status            text not null default 'ACTIVE' check (status in ('ACTIVE', 'ELIMINATED')),
  eliminated_date   date,
  eliminated_reason text,
  banked_skips      int not null default 0 check (banked_skips >= 0),
  sept_gift_claimed boolean not null default false,
  created_at        timestamptz not null default now()
);

create table if not exists public.monthly_wallets (
  user_id             uuid not null references public.profiles (id) on delete cascade,
  year_month          text not null check (year_month ~ '^2027-(0[1-9]|1[0-2])$'),
  expiring_skips_left int not null default 4 check (expiring_skips_left between 0 and 4),
  banked_granted      boolean not null default false,
  created_at          timestamptz not null default now(),
  primary key (user_id, year_month)
);

create table if not exists public.daily_logs (
  user_id              uuid not null references public.profiles (id) on delete cascade,
  log_date             date not null check (log_date between date '2027-01-01' and date '2027-12-31'),
  day_type             text not null check (day_type in ('STRENGTH', 'CARDIO_CORE')),
  base_target          int not null,
  cardio_target_tenths int not null,
  status               text not null default 'PENDING'
                       check (status in ('PENDING', 'CLEARED', 'FARMED_2X', 'SKIPPED', 'SAVED', 'MISSED')),
  skip_planned         boolean not null default false,
  pullups              int not null default 0 check (pullups between 0 and 99999),
  pushups              int not null default 0 check (pushups between 0 and 99999),
  squats               int not null default 0 check (squats between 0 and 99999),
  distance_km          numeric(5, 1) not null default 0 check (distance_km >= 0),
  plank_seconds        int not null default 0 check (plank_seconds between 0 and 99999),
  video_posted         boolean not null default false,
  note                 text check (char_length(note) <= 280),
  missed_video_reason  text check (char_length(missed_video_reason) <= 280),
  expiring_skips_used  int not null default 0 check (expiring_skips_used between 0 and 4),
  banked_skips_used    int not null default 0 check (banked_skips_used >= 0),
  -- integrity extras: one farm per day, and load already committed to carrying friends
  farm_awarded         boolean not null default false,
  rescue_carry_units   int not null default 0 check (rescue_carry_units >= 0),
  finished_at          timestamptz,
  updated_at           timestamptz not null default now(),
  primary key (user_id, log_date)
);
alter table public.daily_logs add column if not exists skip_planned boolean not null default false;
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
create unique index if not exists rescue_requests_one_live_per_day
  on public.rescue_requests (target_user_id, request_date) where status in ('OPEN', 'COMPLETED');
create index if not exists rescue_requests_by_date on public.rescue_requests (request_date);

-- append-only skip ledger
create table if not exists public.skip_transactions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  log_date   date,
  bucket     text not null check (bucket in ('EXPIRING', 'BANKED')),
  delta      int not null check (delta <> 0),
  reason     text not null,
  ref_id     uuid,
  created_at timestamptz not null default now()
);
create index if not exists skip_transactions_by_user on public.skip_transactions (user_id, id desc);

-- single-row app config
create table if not exists public.app_config (
  id           boolean primary key default true check (id),
  preview_mode boolean not null default false
);
insert into public.app_config (id) values (true) on conflict (id) do nothing;

-- which past days have been settled (statuses at midnight, videos after the grace day)
create table if not exists public.day_closures (
  log_date           date primary key,
  statuses_closed_at timestamptz,
  videos_closed_at   timestamptz
);

-- -----------------------------------------------------------------------------
-- 3. Triggers
-- -----------------------------------------------------------------------------
-- Targets are always computed server-side from the date (clients can't spoof them).
create or replace function public.he_daily_logs_defaults()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.day_type := public.he_day_type(new.log_date);
  new.base_target := public.he_base_target(new.log_date);
  new.cardio_target_tenths := public.he_cardio_tenths(new.log_date);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists daily_logs_defaults on public.daily_logs;
create trigger daily_logs_defaults before insert or update on public.daily_logs
  for each row execute function public.he_daily_logs_defaults();

create or replace function public.he_ledger_append_only()
returns trigger language plpgsql set search_path = ''
as $$ begin raise exception 'skip_transactions is append-only'; end $$;
drop trigger if exists skip_transactions_append_only on public.skip_transactions;
create trigger skip_transactions_append_only before update or delete on public.skip_transactions
  for each row execute function public.he_ledger_append_only();

-- New auth user → profile (first user becomes admin).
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

-- -----------------------------------------------------------------------------
-- 4. Membership & date gates (used by RLS and RPCs)
-- -----------------------------------------------------------------------------
create or replace function public.he_is_member()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles where id = (select auth.uid())) $$;

-- Pre-launch: any 2027 date (testing). From Jan 1, 2027: only today in Manila.
create or replace function public.he_can_log_date(p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_date between date '2027-01-01' and date '2027-12-31'
     and (public.he_today() < date '2027-01-01'
          or p_date = public.he_today()
          or coalesce((select c.preview_mode from public.app_config c where c.id), false))
$$;

-- Planning can be saved for any remaining challenge day; completion actions
-- still use he_can_log_date and remain limited to the active day.
create or replace function public.he_can_plan_date(p_date date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_date between date '2027-01-01' and date '2027-12-31'
     and (public.he_today() < date '2027-01-01'
          or p_date >= public.he_today()
          or coalesce((select c.preview_mode from public.app_config c where c.id), false))
$$;

-- -----------------------------------------------------------------------------
-- 5. Row Level Security — members read everything; writes go through RPCs,
--    except own display info, own PENDING drafts and own thank-you Story boxes.
-- -----------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.monthly_wallets   enable row level security;
alter table public.daily_logs        enable row level security;
alter table public.rescue_requests   enable row level security;
alter table public.skip_transactions enable row level security;
alter table public.app_config        enable row level security;
alter table public.day_closures      enable row level security;

revoke all on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
              public.skip_transactions, public.app_config, public.day_closures from anon;
revoke insert, update, delete, truncate, references, trigger
  on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
     public.skip_transactions, public.app_config, public.day_closures from authenticated;
grant select on public.profiles, public.monthly_wallets, public.daily_logs, public.rescue_requests,
                public.skip_transactions, public.app_config, public.day_closures to authenticated;

drop policy if exists "members read profiles" on public.profiles;
create policy "members read profiles" on public.profiles
  for select to authenticated using (public.he_is_member());
drop policy if exists "update own display info" on public.profiles;
create policy "update own display info" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant update (display_name, avatar_emoji, avatar_color) on public.profiles to authenticated;

drop policy if exists "members read wallets" on public.monthly_wallets;
create policy "members read wallets" on public.monthly_wallets
  for select to authenticated using (public.he_is_member());

drop policy if exists "members read logs" on public.daily_logs;
create policy "members read logs" on public.daily_logs
  for select to authenticated using (public.he_is_member());
drop policy if exists "insert own draft" on public.daily_logs;
create policy "insert own draft" on public.daily_logs
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'PENDING' and public.he_can_plan_date(log_date)
              and (public.he_can_log_date(log_date) or not video_posted));
drop policy if exists "update own draft" on public.daily_logs;
create policy "update own draft" on public.daily_logs
  for update to authenticated
  using (user_id = (select auth.uid()) and status = 'PENDING' and public.he_can_plan_date(log_date))
  with check (user_id = (select auth.uid()) and status = 'PENDING' and public.he_can_plan_date(log_date)
              and (public.he_can_log_date(log_date) or not video_posted));
grant insert (user_id, log_date, pullups, pushups, squats, distance_km, plank_seconds, video_posted, note)
  on public.daily_logs to authenticated;
grant update (pullups, pushups, squats, distance_km, plank_seconds, video_posted, note)
  on public.daily_logs to authenticated;

drop policy if exists "members read rescues" on public.rescue_requests;
create policy "members read rescues" on public.rescue_requests
  for select to authenticated using (public.he_is_member());
drop policy if exists "saved friend confirms stories" on public.rescue_requests;
create policy "saved friend confirms stories" on public.rescue_requests
  for update to authenticated
  using (target_user_id = (select auth.uid()) and status = 'COMPLETED')
  with check (target_user_id = (select auth.uid()) and status = 'COMPLETED');
grant update (fb_story_posted, ig_story_posted) on public.rescue_requests to authenticated;

drop policy if exists "members read ledger" on public.skip_transactions;
create policy "members read ledger" on public.skip_transactions
  for select to authenticated using (public.he_is_member());

drop policy if exists "members read config" on public.app_config;
create policy "members read config" on public.app_config
  for select to authenticated using (public.he_is_member());

drop policy if exists "members read closures" on public.day_closures;
create policy "members read closures" on public.day_closures
  for select to authenticated using (public.he_is_member());

-- -----------------------------------------------------------------------------
-- 6. Internal helpers (NOT callable by clients — see grants in section 8)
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

create or replace function public.he_require_active(p public.profiles)
returns void language plpgsql immutable set search_path = ''
as $$
begin
  if p.status <> 'ACTIVE' then raise exception '% is eliminated (owes libre food 🍕)', p.display_name; end if;
end $$;

create or replace function public.he_eliminate(p_user uuid, p_date date, p_reason text)
returns void language sql security definer set search_path = ''
as $$
  update public.profiles set status = 'ELIMINATED', eliminated_date = p_date, eliminated_reason = p_reason
  where id = p_user and status = 'ACTIVE'
$$;

-- Spend a rest day: cost 2 on locked days, expiring burns before banked.
create or replace function public.he_spend_skip(p_user uuid, p_date date, p_auto boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_log    public.daily_logs;
  v_wallet public.monthly_wallets;
  v_prof   public.profiles;
  v_cost   int := public.he_skip_cost(p_date);
  v_exp    int;
  v_bank   int;
  v_reason text := case when public.he_is_locked(p_date) then 'SKIP_LOCKED_DAY' else 'SKIP_DAY' end
                   || case when p_auto then '_AUTO' else '' end;
begin
  insert into public.daily_logs (user_id, log_date) values (p_user, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where user_id = p_user and log_date = p_date for update;
  if v_log.status <> 'PENDING' then raise exception 'This day is already %', lower(v_log.status); end if;
  select * into v_wallet from public.monthly_wallets
   where user_id = p_user and year_month = to_char(p_date, 'YYYY-MM') for update;
  if not found then raise exception 'No skip wallet for %', to_char(p_date, 'YYYY-MM'); end if;
  select * into v_prof from public.profiles where id = p_user for update;
  v_exp := least(v_cost, v_wallet.expiring_skips_left);
  v_bank := v_cost - v_exp;
  if v_bank > v_prof.banked_skips then
    raise exception '%', case when v_cost = 2 then 'Month-end lock: this rest day costs 2 skips' else 'No skips left' end;
  end if;
  update public.monthly_wallets set expiring_skips_left = expiring_skips_left - v_exp
   where user_id = p_user and year_month = v_wallet.year_month;
  update public.profiles set banked_skips = banked_skips - v_bank where id = p_user;
  update public.daily_logs
     set status = 'SKIPPED', expiring_skips_used = v_exp, banked_skips_used = v_bank, finished_at = now(),
         note = case when p_auto then 'Auto-skip at midnight' else note end
   where user_id = p_user and log_date = p_date;
  if v_exp > 0 then
    insert into public.skip_transactions (user_id, log_date, bucket, delta, reason) values (p_user, p_date, 'EXPIRING', -v_exp, v_reason);
  end if;
  if v_bank > 0 then
    insert into public.skip_transactions (user_id, log_date, bucket, delta, reason) values (p_user, p_date, 'BANKED', -v_bank, v_reason);
  end if;
  update public.rescue_requests set status = 'CANCELLED'
   where target_user_id = p_user and request_date = p_date and status = 'OPEN';
  return jsonb_build_object('cost', v_cost, 'expiring_used', v_exp, 'banked_used', v_bank);
end $$;

-- Lock a savior's log, verify free load (no double-dipping a farm or other carries), commit the carry.
create or replace function public.he_commit_carry(p_savior uuid, p_request_id uuid, p_date date, p_share int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_prof     public.profiles;
  v_log      public.daily_logs;
  v_req      int := public.he_required_units(p_date);
  v_units    int;
  v_reserved int;
  v_capacity int;
begin
  select * into v_prof from public.profiles where id = p_savior;
  perform public.he_require_active(v_prof);
  insert into public.daily_logs (user_id, log_date) values (p_savior, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where user_id = p_savior and log_date = p_date for update;
  if v_log.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception '% didn''t work out today', v_prof.display_name;
  end if;
  v_units := public.he_units(v_log.day_type, v_log.pullups, v_log.pushups, v_log.squats, v_log.distance_km, v_log.plank_seconds);
  select coalesce(sum(case when r.savior_1_id = p_savior then r.savior_1_share_units else 0 end
                    + case when r.savior_2_id = p_savior then r.savior_2_share_units else 0 end), 0)
    into v_reserved
    from public.rescue_requests r
   where r.request_date = p_date and r.status = 'OPEN' and r.id <> p_request_id
     and (r.savior_1_id = p_savior or r.savior_2_id = p_savior);
  v_capacity := v_units - v_req * (case when v_log.farm_awarded then 2 else 1 end) - v_log.rescue_carry_units - v_reserved;
  if v_capacity < p_share then
    raise exception '% needs % more to carry this load', v_prof.display_name,
      public.he_fmt_units(v_log.day_type, p_share - greatest(v_capacity, 0));
  end if;
  update public.daily_logs
     set rescue_carry_units = rescue_carry_units + p_share,
         status = case when status = 'PENDING' then 'CLEARED' else status end,
         finished_at = coalesce(finished_at, now())
   where user_id = p_savior and log_date = p_date;
end $$;

create or replace function public.he_mark_saved(p_target uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.daily_logs (user_id, log_date) values (p_target, p_date) on conflict do nothing;
  update public.daily_logs set status = 'SAVED', finished_at = now()
   where user_id = p_target and log_date = p_date and status = 'PENDING';
  if not found then raise exception 'That day is already settled'; end if;
end $$;

-- -----------------------------------------------------------------------------
-- 7. Client RPCs (SECURITY DEFINER, auth.uid(), FOR UPDATE row locks)
-- -----------------------------------------------------------------------------

-- Idempotently backfills Jan..p_year_month for ACTIVE members: 4 expiring + 1 banked
-- per month, plus the one-time +3 banked Sept 1 midway gift.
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
      insert into public.monthly_wallets (user_id, year_month, expiring_skips_left, banked_granted)
      select p.id, v_ym, 4, false from public.profiles p
       where p.status = 'ACTIVE'
         and p.created_at < ((v_first + interval '1 month')::timestamp at time zone 'Asia/Manila')
      on conflict (user_id, year_month) do nothing
      returning user_id
    )
    insert into public.skip_transactions (user_id, log_date, bucket, delta, reason)
    select user_id, v_first, 'EXPIRING', 4, 'MONTHLY_EXPIRING' from created;

    with granted as (
      update public.monthly_wallets w set banked_granted = true
        from public.profiles p
       where w.user_id = p.id and w.year_month = v_ym and not w.banked_granted and p.status = 'ACTIVE'
      returning w.user_id
    ), bumped as (
      update public.profiles p set banked_skips = p.banked_skips + 1
        from granted g where p.id = g.user_id
      returning p.id
    )
    insert into public.skip_transactions (user_id, log_date, bucket, delta, reason)
    select id, v_first, 'BANKED', 1, 'MONTHLY_BANKED' from bumped;
  end loop;

  if v_target >= 9 then
    with gifted as (
      update public.profiles set banked_skips = banked_skips + 3, sept_gift_claimed = true
       where status = 'ACTIVE' and not sept_gift_claimed
      returning id
    )
    insert into public.skip_transactions (user_id, log_date, bucket, delta, reason)
    select id, date '2027-09-01', 'BANKED', 3, 'SEPT_MIDWAY_GIFT' from gifted;
  end if;
end $$;

-- Save progress (p_mark_finished = false keeps PENDING for split sets) or finish the day.
-- Farming: May 1+, once per day, only on load not committed/reserved for rescues.
create or replace function public.log_workout(
  p_date          date,
  p_pullups       int default 0,
  p_pushups       int default 0,
  p_squats        int default 0,
  p_distance_km   numeric default 0,
  p_plank_seconds int default 0,
  p_video_posted  boolean default null,
  p_note          text default null,
  p_mark_finished boolean default false
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_me        public.profiles;
  v_log       public.daily_logs;
  v_type      text := public.he_day_type(p_date);
  v_req       int := public.he_required_units(p_date);
  v_pull      int := coalesce(p_pullups, 0);
  v_push      int := coalesce(p_pushups, 0);
  v_squat     int := coalesce(p_squats, 0);
  v_dist      numeric(5, 1) := round(coalesce(p_distance_km, 0), 1);
  v_plank     int := coalesce(p_plank_seconds, 0);
  v_units     int;
  v_need      int;
  v_reserved  int;
  v_finishing boolean;
  v_farmed    boolean := false;
begin
  v_me := public.he_me();
  perform public.he_require_active(v_me);
  if not public.he_can_plan_date(p_date) then raise exception 'You can only plan today or a future challenge day'; end if;
  if least(v_pull, v_push, v_squat, v_plank) < 0 or v_dist < 0 then raise exception 'Values must be zero or more'; end if;
  if greatest(v_pull, v_push, v_squat, v_plank) > 99999 or v_dist > 9999 then raise exception 'That is a suspicious amount of exercise'; end if;

  -- only the day's own exercise family counts
  if v_type = 'STRENGTH' then v_dist := 0; v_plank := 0; else v_pull := 0; v_push := 0; v_squat := 0; end if;
  v_units := public.he_units(v_type, v_pull, v_push, v_squat, v_dist, v_plank);

  perform public.ensure_wallets_for_month(to_char(p_date, 'YYYY-MM'));
  insert into public.daily_logs (user_id, log_date) values (v_me.id, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where user_id = v_me.id and log_date = p_date for update;
  if v_log.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception 'This day is already %', lower(v_log.status);
  end if;
  if coalesce(p_mark_finished, false) and v_log.skip_planned then
    raise exception 'Untick your scheduled skip before finishing this workout';
  end if;
  if p_date > public.he_today() and public.he_today() >= date '2027-01-01'
     and not coalesce((select c.preview_mode from public.app_config c where c.id), false)
     and (coalesce(p_mark_finished, false) or p_video_posted is not null or v_log.status in ('CLEARED', 'FARMED_2X')) then
    raise exception 'Future days can only have workout progress planned';
  end if;

  v_finishing := coalesce(p_mark_finished, false) or v_log.status in ('CLEARED', 'FARMED_2X');
  v_need := v_req * (case when v_log.farm_awarded then 2 else 1 end) + v_log.rescue_carry_units;
  if v_finishing and v_units < v_need then
    raise exception 'Not enough yet — % / %', public.he_fmt_units(v_type, v_units), public.he_fmt_units(v_type, v_need);
  end if;

  update public.daily_logs
     set pullups = v_pull, pushups = v_push, squats = v_squat, distance_km = v_dist, plank_seconds = v_plank,
         video_posted = coalesce(p_video_posted, video_posted),
         note = case when p_note is null then note else nullif(left(trim(p_note), 280), '') end
   where user_id = v_me.id and log_date = p_date
  returning * into v_log;

  if v_finishing then
    select coalesce(sum(case when r.savior_1_id = v_me.id then r.savior_1_share_units else 0 end
                      + case when r.savior_2_id = v_me.id then r.savior_2_share_units else 0 end), 0)
      into v_reserved
      from public.rescue_requests r
     where r.request_date = p_date and r.status = 'OPEN' and (r.savior_1_id = v_me.id or r.savior_2_id = v_me.id);

    if p_date >= date '2027-05-01' and not v_log.farm_awarded
       and v_units - v_log.rescue_carry_units - v_reserved >= v_req * 2 then
      update public.profiles set banked_skips = banked_skips + 1 where id = v_me.id;
      insert into public.skip_transactions (user_id, log_date, bucket, delta, reason)
      values (v_me.id, p_date, 'BANKED', 1, 'FARMED_2X');
      v_farmed := true;
      v_log.farm_awarded := true;
    end if;

    update public.daily_logs
       set status = case when v_log.farm_awarded then 'FARMED_2X' else 'CLEARED' end,
           farm_awarded = v_log.farm_awarded,
           finished_at = coalesce(finished_at, now())
     where user_id = v_me.id and log_date = p_date
    returning * into v_log;
  end if;

  return jsonb_build_object('status', v_log.status, 'farmed', v_farmed, 'units', v_units, 'required', v_req);
end $$;

create or replace function public.use_skip(p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  perform public.he_require_active(v_me);
  if not public.he_can_log_date(p_date) then raise exception 'You can only skip today (Asia/Manila)'; end if;
  perform public.ensure_wallets_for_month(to_char(p_date, 'YYYY-MM'));
  return public.he_spend_skip(v_me.id, p_date, false);
end $$;

create or replace function public.set_skip_planned(p_date date, p_planned boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  perform public.he_require_active(v_me);
  if not public.he_can_plan_date(p_date) then raise exception 'You can only plan a skip for today or a future challenge day'; end if;
  insert into public.daily_logs (user_id, log_date) values (v_me.id, p_date) on conflict do nothing;
  update public.daily_logs
     set skip_planned = coalesce(p_planned, false), updated_at = now()
   where user_id = v_me.id and log_date = p_date and status = 'PENDING';
  if not found then raise exception 'This day is already settled'; end if;
end $$;

create or replace function public.set_video_posted(p_date date, p_posted boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  perform public.he_require_active(v_me);
  if not public.he_can_log_date(p_date) then raise exception 'The GC video check-in closes at midnight (Asia/Manila)'; end if;
  insert into public.daily_logs (user_id, log_date) values (v_me.id, p_date) on conflict do nothing;
  update public.daily_logs set video_posted = coalesce(p_posted, false)
   where user_id = v_me.id and log_date = p_date and status <> 'MISSED';
  if not found then raise exception 'This day was missed'; end if;
end $$;

-- A forgotten video can be explained until the end of the following day.
create or replace function public.set_missed_video_reason(p_date date, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write a short reason'; end if;
  if not (public.he_can_log_date(p_date) or p_date between public.he_today() - 1 and public.he_today()) then
    raise exception 'Too late to explain this video';
  end if;
  insert into public.daily_logs (user_id, log_date) values (v_me.id, p_date) on conflict do nothing;
  update public.daily_logs set missed_video_reason = left(trim(p_reason), 280)
   where user_id = v_me.id and log_date = p_date;
end $$;

-- Open an SOS for a friend (or yourself) who can't afford today's skip. May 1+.
create or replace function public.request_rescue(p_target_user_id uuid, p_date date)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.profiles;
  v_target public.profiles;
  v_log    public.daily_logs;
  v_exp    int;
  v_id     uuid;
begin
  v_me := public.he_me();
  perform public.he_require_active(v_me);
  if not public.he_can_log_date(p_date) then raise exception 'Rescues happen on the day itself'; end if;
  if p_date < date '2027-05-01' then raise exception 'Save a Friend unlocks May 1, 2027'; end if;
  select * into v_target from public.profiles where id = p_target_user_id;
  if not found then raise exception 'Friend not found'; end if;
  perform public.he_require_active(v_target);
  perform public.ensure_wallets_for_month(to_char(p_date, 'YYYY-MM'));

  insert into public.daily_logs (user_id, log_date) values (p_target_user_id, p_date) on conflict do nothing;
  select * into v_log from public.daily_logs where user_id = p_target_user_id and log_date = p_date for update;
  select id into v_id from public.rescue_requests
   where target_user_id = p_target_user_id and request_date = p_date and status in ('OPEN', 'COMPLETED');
  if found then return v_id; end if;
  if v_log.status <> 'PENDING' then
    raise exception '%''s day is already %', v_target.display_name, lower(v_log.status);
  end if;
  select coalesce(max(w.expiring_skips_left), 0) into v_exp from public.monthly_wallets w
   where w.user_id = p_target_user_id and w.year_month = to_char(p_date, 'YYYY-MM');
  if v_exp + v_target.banked_skips >= public.he_skip_cost(p_date) then
    raise exception '% still has enough skips — no rescue needed', v_target.display_name;
  end if;
  insert into public.rescue_requests (request_date, target_user_id) values (p_date, p_target_user_id)
  returning id into v_id;
  return v_id;
end $$;

-- First savior picks SOLO (carries the full 1×) or COOP (splits it); a 2nd savior turns it COOP.
create or replace function public.claim_rescue(p_request_id uuid, p_mode text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_me   public.profiles;
  r      public.rescue_requests;
  v_own  public.daily_logs;
  v_req  int;
  v_half int;
begin
  v_me := public.he_me();
  perform public.he_require_active(v_me);
  if p_mode not in ('SOLO', 'COOP') then raise exception 'Mode must be SOLO or COOP'; end if;
  select * into r from public.rescue_requests where id = p_request_id for update;
  if not found or r.status <> 'OPEN' then raise exception 'This rescue is closed'; end if;
  if not public.he_can_log_date(r.request_date) then raise exception 'Rescues happen on the day itself'; end if;
  if r.target_user_id = v_me.id then raise exception 'You can''t carry yourself'; end if;
  select * into v_own from public.daily_logs where user_id = v_me.id and log_date = r.request_date;
  if found and v_own.status in ('SKIPPED', 'SAVED', 'MISSED') then
    raise exception 'You must do your own workout today to carry a friend';
  end if;
  v_req := public.he_required_units(r.request_date);
  v_half := v_req / 2;
  if r.savior_1_id is null or r.savior_1_id = v_me.id then
    if p_mode = 'SOLO' and r.savior_2_id is null then
      update public.rescue_requests
         set savior_1_id = v_me.id, mode = 'SOLO', savior_1_share_units = v_req, savior_2_share_units = 0
       where id = r.id;
    else
      update public.rescue_requests
         set savior_1_id = v_me.id, mode = 'COOP', savior_1_share_units = v_req - v_half, savior_2_share_units = v_half
       where id = r.id;
    end if;
  elsif r.savior_2_id is null then
    update public.rescue_requests
       set savior_2_id = v_me.id, mode = 'COOP', savior_1_share_units = v_req - v_half, savior_2_share_units = v_half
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

-- Solo: savior did own 1× + target's 1× (2× total) → target SAVED, savior +1 banked.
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

  perform public.he_commit_carry(r.savior_1_id, r.id, r.request_date, r.savior_1_share_units);
  perform public.he_mark_saved(r.target_user_id, r.request_date);
  update public.profiles set banked_skips = banked_skips + 1 where id = r.savior_1_id;
  insert into public.skip_transactions (user_id, log_date, bucket, delta, reason, ref_id)
  values (r.savior_1_id, r.request_date, 'BANKED', 1, 'RESCUE_SOLO', r.id);
  update public.rescue_requests
     set status = 'COMPLETED', completed_at = now(), skip_recipient_id = r.savior_1_id
   where id = r.id;
  return jsonb_build_object('awarded_to', r.savior_1_id);
end $$;

-- Co-op: both saviors did own 1× + their share → target SAVED. The +1 waits for award_coop_skip.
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

  perform public.he_commit_carry(r.savior_1_id, r.id, r.request_date, r.savior_1_share_units);
  perform public.he_commit_carry(r.savior_2_id, r.id, r.request_date, r.savior_2_share_units);
  perform public.he_mark_saved(r.target_user_id, r.request_date);
  update public.rescue_requests set status = 'COMPLETED', completed_at = now() where id = r.id;
  return jsonb_build_object('awaiting_pick', true);
end $$;

-- Saved friend picks which co-op savior receives the single +1 banked skip.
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
  if r.skip_recipient_id is not null then raise exception 'The skip was already awarded'; end if;
  if v_me.id <> r.target_user_id then raise exception 'Only the saved friend picks'; end if;
  if p_recipient_id is distinct from r.savior_1_id and p_recipient_id is distinct from r.savior_2_id then
    raise exception 'Pick one of the saviors';
  end if;
  update public.rescue_requests set skip_recipient_id = p_recipient_id where id = r.id;
  update public.profiles set banked_skips = banked_skips + 1 where id = p_recipient_id;
  insert into public.skip_transactions (user_id, log_date, bucket, delta, reason, ref_id)
  values (p_recipient_id, r.request_date, 'BANKED', 1, 'RESCUE_COOP', r.id);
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

-- Settle a past day for the whole group (idempotent; any member may call):
--  • PENDING with enough load → CLEARED (finished late)
--  • else auto-skip if affordable, else MISSED → ELIMINATED (libre food)
--  • after the grace day: settled day without video and without reason → ELIMINATED
create or replace function public.close_day(p_date date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_c      public.day_closures;
  v_log    public.daily_logs;
  v_prof   public.profiles;
  v_exp    int;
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
      select p.id from public.profiles p
       where p.status = 'ACTIVE'
         and p.created_at < ((p_date + 1)::timestamp at time zone 'Asia/Manila')
       order by p.id
    loop
      insert into public.daily_logs (user_id, log_date) values (rec.id, p_date) on conflict do nothing;
      select * into v_log from public.daily_logs where user_id = rec.id and log_date = p_date for update;
      continue when v_log.status <> 'PENDING';
      select * into v_prof from public.profiles where id = rec.id;
      select coalesce(max(w.expiring_skips_left), 0) into v_exp from public.monthly_wallets w
       where w.user_id = rec.id and w.year_month = to_char(p_date, 'YYYY-MM');
      if v_log.skip_planned and v_exp + v_prof.banked_skips >= public.he_skip_cost(p_date) then
        perform public.he_spend_skip(rec.id, p_date, true);
        continue;
      end if;
      if public.he_units(v_log.day_type, v_log.pullups, v_log.pushups, v_log.squats, v_log.distance_km, v_log.plank_seconds)
         >= public.he_required_units(p_date) + v_log.rescue_carry_units then
        update public.daily_logs set status = 'CLEARED', finished_at = now()
         where user_id = rec.id and log_date = p_date;
      else
        if v_exp + v_prof.banked_skips >= public.he_skip_cost(p_date) then
          perform public.he_spend_skip(rec.id, p_date, true);
        else
          update public.daily_logs set status = 'MISSED' where user_id = rec.id and log_date = p_date;
          perform public.he_eliminate(rec.id, p_date,
            format('Missed %s with no skips left & no rescue — owes libre food 🍕', v_label));
        end if;
      end if;
    end loop;
    update public.day_closures set statuses_closed_at = now() where log_date = p_date;
  end if;

  if v_c.videos_closed_at is null and p_date <= public.he_today() - 2 then
    for rec in
      select l.user_id from public.daily_logs l join public.profiles p on p.id = l.user_id
       where l.log_date = p_date and p.status = 'ACTIVE'
         and l.status in ('CLEARED', 'FARMED_2X', 'SKIPPED', 'SAVED')
         and not l.video_posted and coalesce(trim(l.missed_video_reason), '') = ''
    loop
      perform public.he_eliminate(rec.user_id, p_date,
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

-- Admin escape hatch: reinstate after a glitch, or eliminate by group vote.
create or replace function public.admin_set_member_status(p_user_id uuid, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_me public.profiles;
begin
  v_me := public.he_me();
  if v_me.role <> 'admin' then raise exception 'Admins only'; end if;
  if p_status not in ('ACTIVE', 'ELIMINATED') then raise exception 'Status must be ACTIVE or ELIMINATED'; end if;
  update public.profiles
     set status = p_status,
         eliminated_date = case when p_status = 'ACTIVE' then null else coalesce(eliminated_date, public.he_today()) end,
         eliminated_reason = case when p_status = 'ACTIVE' then null else coalesce(eliminated_reason, 'Set by admin') end
   where id = p_user_id;
  if not found then raise exception 'Member not found'; end if;
end $$;

-- -----------------------------------------------------------------------------
-- 8. Function privileges: internal helpers are private; RPCs are for signed-in members.
-- -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.he_me()',
    'public.he_require_active(public.profiles)',
    'public.he_eliminate(uuid, date, text)',
    'public.he_spend_skip(uuid, date, boolean)',
    'public.he_commit_carry(uuid, uuid, date, integer)',
    'public.he_mark_saved(uuid, date)',
    'public.he_handle_new_user()',
    'public.he_ledger_append_only()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;

  foreach f in array array[
    'public.ensure_wallets_for_month(text)',
    'public.log_workout(date, integer, integer, integer, numeric, integer, boolean, text, boolean)',
    'public.use_skip(date)',
    'public.set_skip_planned(date, boolean)',
    'public.set_video_posted(date, boolean)',
    'public.set_missed_video_reason(date, text)',
    'public.request_rescue(uuid, date)',
    'public.claim_rescue(uuid, text)',
    'public.cancel_rescue(uuid)',
    'public.complete_rescue_solo(uuid)',
    'public.complete_rescue_coop(uuid)',
    'public.award_coop_skip(uuid, uuid)',
    'public.confirm_thank_you(uuid, boolean, boolean)',
    'public.close_day(date)',
    'public.close_overdue_days()',
    'public.admin_set_member_status(uuid, text)',
    'public.he_is_member()',
    'public.he_can_log_date(date)',
    'public.he_can_plan_date(date)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 9. Realtime: push group changes to every open app
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['daily_logs', 'profiles', 'monthly_wallets', 'rescue_requests'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- RESET TEST DATA — run manually before Jan 1, 2027 after pre-launch testing:
--
--   truncate public.skip_transactions, public.rescue_requests, public.daily_logs,
--            public.monthly_wallets, public.day_closures;
--   update public.profiles
--      set banked_skips = 0, sept_gift_claimed = false, status = 'ACTIVE',
--          eliminated_date = null, eliminated_reason = null;
-- -----------------------------------------------------------------------------
