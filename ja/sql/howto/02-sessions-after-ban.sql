-- 停止（ban）のあと、その人のセッションはまだ残っている？（私の実行では残っていた。ban はトークンの
-- 更新を断るだけで、セッションは消さない）
select u.email, u.banned_until,
       (select count(*) from auth.sessions s where s.user_id = u.id) as sessions,
       (select count(*) from auth.refresh_tokens r where r.user_id::uuid = u.id and not r.revoked) as live_refresh_tokens
from auth.users u
where u.email like 'demo-%'
order by u.email;
