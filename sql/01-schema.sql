-- Member lifecycle demo (online class): members, their lesson reports, and a history of
-- suspend / resume / email changes. Run in the SQL Editor of a throwaway project.

-- 1) tables. Foreign keys to auth.users use "on delete restrict": deleting a person who wrote
--    reports is refused, so their reports can never vanish by accident (see howto/03-fk-modes.sql).
create table if not exists public.lc_members (
  user_id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null,
  role text not null check (role in ('office','tutor')),
  joined_on date not null default current_date,
  -- sessions started before this time are not accepted by the data policies (set on suspend)
  sessions_valid_after timestamptz not null default '-infinity'
);
create table if not exists public.lc_reports (
  id bigint generated always as identity primary key,
  author_id uuid not null references auth.users(id) on delete restrict,
  student text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.lc_history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid not null references public.lc_members(user_id) on delete restrict,
  target_id uuid not null references public.lc_members(user_id) on delete restrict,
  action text not null check (action in ('suspend','resume','change_email')),
  reason text not null,
  detail jsonb not null default '{}'
);
alter table public.lc_members enable row level security;
alter table public.lc_reports enable row level security;
alter table public.lc_history enable row level security;

-- 2) helper functions in a schema the API does not expose
create schema if not exists lc_private;
revoke all on schema lc_private from public, anon, authenticated;
grant usage on schema lc_private to authenticated;

-- true when the caller: is a member, is not banned right now, and uses a session that started
-- after their last suspension. A ban alone does not stop an access token that was already issued
-- (it stays valid until it expires), and it does not end sessions: both checks are needed.
create or replace function lc_private.is_active_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.users u
    join public.lc_members m on m.user_id = u.id
    join auth.sessions s on s.id = nullif((select auth.jwt()) ->> 'session_id', '')::uuid and s.user_id = u.id
    where u.id = (select auth.uid())
      and (u.banned_until is null or u.banned_until <= now())
      and s.created_at >= m.sessions_valid_after
  );
$$;
create or replace function lc_private.is_office()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select lc_private.is_active_member())
     and exists (select 1 from public.lc_members where user_id = (select auth.uid()) and role = 'office');
$$;
revoke all on function lc_private.is_active_member(), lc_private.is_office() from public, anon;
grant execute on function lc_private.is_active_member(), lc_private.is_office() to authenticated;

-- Auth answers "this address is used by another account" with a bare 500, so the function asks first.
-- Only the server (secret key) may call it: a browser must not be able to probe addresses.
create or replace function public.lc_email_in_use(e text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users where lower(email) = lower(trim(e)));
$$;
revoke all on function public.lc_email_in_use(text) from public, anon, authenticated;
grant execute on function public.lc_email_in_use(text) to service_role;

-- 3) policies: only active members read; tutors write their own reports; office reads history
drop policy if exists "active members read members" on public.lc_members;
drop policy if exists "active members read reports" on public.lc_reports;
drop policy if exists "active members write own reports" on public.lc_reports;
drop policy if exists "office reads history" on public.lc_history;
drop policy if exists "signed-in can read reports" on public.lc_reports; -- the experiment in howto/01
create policy "active members read members" on public.lc_members for select to authenticated
  using ((select lc_private.is_active_member()));
create policy "active members read reports" on public.lc_reports for select to authenticated
  using ((select lc_private.is_active_member()));
create policy "active members write own reports" on public.lc_reports for insert to authenticated
  with check ((select lc_private.is_active_member()) and author_id = (select auth.uid()));
create policy "office reads history" on public.lc_history for select to authenticated
  using ((select lc_private.is_office()));

-- nobody changes members or history from a browser; the member-admin function does it with the secret key
revoke insert, update, delete, truncate on public.lc_members, public.lc_history from anon, authenticated;
revoke update, delete, truncate on public.lc_reports from anon, authenticated;

select 'schema ready' as done;
