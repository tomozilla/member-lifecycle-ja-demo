-- 実験用：「ログインしているか」しか見ないポリシー。これだと、停止（ban）された人が停止前にもらった
-- アクセストークンで、期限が切れるまで全レポートを読めてしまう。
-- 終わったら 01-schema.sql をもう一度実行して、本来のポリシーに戻す。
drop policy if exists "active members read reports" on public.lc_reports;
drop policy if exists "signed-in can read reports" on public.lc_reports;
create policy "signed-in can read reports" on public.lc_reports for select to authenticated using (true);
select 'naive policy in place (experiment)' as done;
