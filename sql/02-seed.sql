-- Sample data. First create three users in Authentication -> Users -> Add user -> Create new user
-- (auto confirm): demo-office@example.com, demo-tutor03@example.com, demo-tutor04@example.com.
insert into public.lc_members (user_id, display_name, role)
select id,
       case email when 'demo-office@example.com' then '事務局 山田' when 'demo-tutor03@example.com' then '講師 佐々木' else '講師 林' end,
       case email when 'demo-office@example.com' then 'office' else 'tutor' end
from auth.users
where email in ('demo-office@example.com', 'demo-tutor03@example.com', 'demo-tutor04@example.com')
on conflict do nothing;

insert into public.lc_reports (author_id, student, body, created_at)
select u.id, r.student, r.body, now() - r.ago
from auth.users u
join (values
  ('demo-tutor03@example.com', '生徒A', '二次関数のグラフで頂点の求め方を復習。次回は文章題。', interval '30 days'),
  ('demo-tutor03@example.com', '生徒B', '英作文：時制のずれが多い。過去完了を宿題に。', interval '21 days'),
  ('demo-tutor03@example.com', '生徒A', '文章題を3問。式は立てられる、計算ミスが課題。', interval '9 days'),
  ('demo-tutor04@example.com', '生徒C', '古文の助動詞「けり」「き」の違いを整理。', interval '12 days'),
  ('demo-tutor04@example.com', '生徒B', '長文読解。段落ごとに要約する練習。', interval '3 days')
) as r(email, student, body, ago) on r.email = u.email;

select (select count(*) from public.lc_members) as members, (select count(*) from public.lc_reports) as reports;
