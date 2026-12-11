-- If you ban someone from the dashboard (Authentication -> Users -> Ban user), also run this.
-- The ban does not end their sessions; without the cutoff, "Unban" later would bring an old,
-- forgotten session (a lost laptop, a shared PC) straight back to the data.
update public.lc_members
set sessions_valid_after = now()
where user_id = (select id from auth.users where email = 'demo-tutor03@example.com')
returning display_name, sessions_valid_after;
