-- ダッシュボードで停止した（Authentication -> Users -> Ban user）ときは、これも実行する。
-- ban はセッションを終わらせない。区切りの時刻がないと、あとで「Unban」したときに、忘れられた古い
-- セッション（なくしたノートPC、共用のPC）がそのままデータに戻ってきてしまう。
update public.lc_members
set sessions_valid_after = now()
where user_id = (select id from auth.users where email = 'demo-tutor03@example.com')
returning display_name, sessions_valid_after;
