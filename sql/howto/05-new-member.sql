-- After the leaver's address was changed and a new user was created with the freed address:
-- register the newcomer and check who owns which reports.
insert into public.lc_members (user_id, display_name, role)
select id, '講師 森（新任）', 'tutor' from auth.users where email = 'demo-tutor03@example.com'
on conflict do nothing;

select u.email, i.identity_data ->> 'email' as login_identity_email, m.display_name,
       (select count(*) from public.lc_reports r where r.author_id = u.id) as reports
from auth.users u
left join auth.identities i on i.user_id = u.id and i.provider = 'email'
left join public.lc_members m on m.user_id = u.id
where u.email like '%tutor03%'
order by u.created_at;
