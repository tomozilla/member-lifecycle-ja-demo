-- Remove everything this demo created (then delete the demo users in Authentication -> Users,
-- and the member-admin Edge Function).
drop table if exists public.lc_history, public.lc_reports, public.lc_members cascade;
drop function if exists public.lc_email_in_use(text);
drop schema if exists lc_private cascade;
select (select count(*) from pg_tables where schemaname = 'public' and tablename like 'lc\_%') as tables_left,
       (select count(*) from pg_namespace where nspname = 'lc_private') as schema_left;
