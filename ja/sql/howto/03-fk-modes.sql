-- 辞めた人を削除したら、外部キーのルールごとに何が起きる？ どの試しも最後に取り消す
-- （関数がわざとエラーを出すので、関数の中の変更は元に戻る）。
create or replace function pg_temp.try_delete(mode text) returns text language plpgsql as $$
declare res text;
begin
  if mode <> 'restrict' then
    alter table public.lc_reports drop constraint lc_reports_author_id_fkey;
    alter table public.lc_history drop constraint if exists lc_history_actor_id_fkey;
    alter table public.lc_history drop constraint if exists lc_history_target_id_fkey;
    alter table public.lc_members drop constraint lc_members_user_id_fkey;
    alter table public.lc_members add constraint lc_members_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
    if mode = 'cascade' then
      alter table public.lc_reports add constraint lc_reports_author_id_fkey foreign key (author_id) references auth.users(id) on delete cascade;
    else
      alter table public.lc_reports alter column author_id drop not null;
      alter table public.lc_reports add constraint lc_reports_author_id_fkey foreign key (author_id) references auth.users(id) on delete set null;
    end if;
  end if;
  delete from auth.users where email = 'demo-tutor03@example.com';
  select format('reports left %s of 5, without author %s', count(*), count(*) filter (where author_id is null)) into res from public.lc_reports;
  raise exception 'ROLLBACK %', res;
exception when others then
  return sqlerrm;
end $$;
select m as on_delete, pg_temp.try_delete(m) as what_happened from unnest(array['restrict','cascade','set null']) as m;
