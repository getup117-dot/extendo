-- ============================================================
-- データ消去（2026-12-03 追加）。何度実行しても大丈夫
-- 本人が自分のアカウントとデータを全部消す。登録したフリバスペースは残す（登録者だけ空にする）
-- 対戦記録は相手側からも消え、戦闘力は自動で計算し直される（battles_power_after_delete）
-- ============================================================
alter table public.battle_spots alter column created_by drop not null;
alter table public.battle_spots drop constraint if exists battle_spots_created_by_fkey;
alter table public.battle_spots add constraint battle_spots_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;

create or replace function public.delete_my_account() returns void
  language plpgsql security definer set search_path = public, auth as
$$ declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 修正：消去で登録者が空になるときや、消去済みの人の分は、フリバの修正記録に残さない
create or replace function public.bspot_log_edit() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if auth.uid() is null then return null; end if;
  if tg_op = 'UPDATE' and new.created_by is distinct from old.created_by then return null; end if;
  if not exists (select 1 from auth.users where id = auth.uid()) then return null; end if;
  insert into public.bspot_edits(spot_id, user_id, kind)
  values (new.id, auth.uid(), case when tg_op = 'INSERT' then 'create' else 'edit' end);
  return null;
end $$;
revoke all on function public.bspot_log_edit() from public, anon, authenticated;
