-- 会員の入れ替わりデモ（オンライン教室）：会員、その授業レポート、停止・再開・メール変更の履歴。
-- 捨ててよいプロジェクトの SQL Editor で実行する。

-- 1) テーブル。auth.users への外部キーは "on delete restrict"：レポートを書いた人の削除は断られるので、
--    その人のレポートがうっかり消えることはない（howto/03-fk-modes.sql を参照）。
create table if not exists public.lc_members (
  user_id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null,
  role text not null check (role in ('office','tutor')),
  joined_on date not null default current_date,
  -- この時刻より前に始まったセッションは、データのポリシーが受け付けない（停止のときに入れる）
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

-- 2) 補助の関数。API に公開しないスキーマに置く
create schema if not exists lc_private;
revoke all on schema lc_private from public, anon, authenticated;
grant usage on schema lc_private to authenticated;

-- 呼んだ人が「会員で、今は停止（ban）されておらず、最後の停止より後に始まったセッションを使っている」なら true。
-- ban だけでは、もう発行済みのアクセストークンは止まらない（期限が切れるまで有効）し、
-- セッションも終わらない。だから両方を確かめる。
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

-- Auth は「このアドレスは別のアカウントが使っている」を、中身のない 500 で返す。だから関数で先に聞く。
-- 呼べるのはサーバー（secret key）だけ。ブラウザからアドレスを探れてはいけない。
create or replace function public.lc_email_in_use(e text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users where lower(email) = lower(trim(e)));
$$;
revoke all on function public.lc_email_in_use(text) from public, anon, authenticated;
grant execute on function public.lc_email_in_use(text) to service_role;

-- 3) ポリシー：読めるのは利用中の会員だけ。講師は自分のレポートを書く。履歴を読むのは事務局
drop policy if exists "active members read members" on public.lc_members;
drop policy if exists "active members read reports" on public.lc_reports;
drop policy if exists "active members write own reports" on public.lc_reports;
drop policy if exists "office reads history" on public.lc_history;
drop policy if exists "signed-in can read reports" on public.lc_reports; -- howto/01 の実験用ポリシー
create policy "active members read members" on public.lc_members for select to authenticated
  using ((select lc_private.is_active_member()));
create policy "active members read reports" on public.lc_reports for select to authenticated
  using ((select lc_private.is_active_member()));
create policy "active members write own reports" on public.lc_reports for insert to authenticated
  with check ((select lc_private.is_active_member()) and author_id = (select auth.uid()));
create policy "office reads history" on public.lc_history for select to authenticated
  using ((select lc_private.is_office()));

-- 会員と履歴はブラウザからは誰も変えない。member-admin 関数が secret key で変える
revoke insert, update, delete, truncate on public.lc_members, public.lc_history from anon, authenticated;
revoke update, delete, truncate on public.lc_reports from anon, authenticated;

select 'schema ready' as done;
