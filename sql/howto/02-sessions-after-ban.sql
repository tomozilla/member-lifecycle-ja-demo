-- After a ban: is the person's session still there? (It was, in my run: the ban refuses refreshes,
-- it does not delete the session.)
select u.email, u.banned_until,
       (select count(*) from auth.sessions s where s.user_id = u.id) as sessions,
       (select count(*) from auth.refresh_tokens r where r.user_id::uuid = u.id and not r.revoked) as live_refresh_tokens
from auth.users u
where u.email like 'demo-%'
order by u.email;
