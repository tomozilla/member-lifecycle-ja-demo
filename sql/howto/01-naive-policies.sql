-- Experiment only: policies that check nothing but "signed in". With these, a banned person's
-- access token that was issued before the ban still reads every report until it expires.
-- Run 01-schema.sql again afterwards to put the real policies back.
drop policy if exists "active members read reports" on public.lc_reports;
drop policy if exists "signed-in can read reports" on public.lc_reports;
create policy "signed-in can read reports" on public.lc_reports for select to authenticated using (true);
select 'naive policy in place (experiment)' as done;
