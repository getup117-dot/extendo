-- ============================================================
-- 称号・二つ名（2026-12-03 追加）
-- 何度実行しても大丈夫。本番の画面には影響しない（列と表を足すだけ）
-- ============================================================

-- 1) 名前の横に付ける称号（キーだけ保存。取れているかは画面側で対戦記録から判定し、取れていなければ表示しない）
alter table public.profiles add column if not exists title text;
alter table public.profiles drop constraint if exists profiles_title_check;
alter table public.profiles add constraint profiles_title_check check (title is null or title ~ '^[a-z0-9_]{2,24}$');
grant select (title) on public.profiles to anon, authenticated;
grant update (title) on public.profiles to authenticated;

-- 2) フリバスペースの登録・修正の記録（開拓者・現地調査員の判定用）
create table if not exists public.bspot_edits (
  id bigserial primary key,
  spot_id uuid not null references public.battle_spots(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('create','edit')),
  at timestamptz not null default now()
);
create index if not exists bspot_edits_user_idx on public.bspot_edits(user_id);
alter table public.bspot_edits enable row level security;
drop policy if exists "bspot_edits_read" on public.bspot_edits;
create policy "bspot_edits_read" on public.bspot_edits for select to anon, authenticated using (true);
revoke insert, update, delete on public.bspot_edits from anon, authenticated;
grant select on public.bspot_edits to anon, authenticated;

create or replace function public.bspot_log_edit() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  if auth.uid() is not null then
    insert into public.bspot_edits(spot_id, user_id, kind)
    values (new.id, auth.uid(), case when tg_op = 'INSERT' then 'create' else 'edit' end);
  end if;
  return null;
end $$;
revoke all on function public.bspot_log_edit() from public, anon, authenticated;
drop trigger if exists bspot_log_edit on public.battle_spots;
create trigger bspot_log_edit after insert or update on public.battle_spots
  for each row execute function public.bspot_log_edit();

-- これまでの登録分（登録者だけは分かるので create として入れる）
insert into public.bspot_edits(spot_id, user_id, kind, at)
select s.id, s.created_by, 'create', s.created_at from public.battle_spots s
 where s.created_by is not null
   and not exists (select 1 from public.bspot_edits e where e.spot_id = s.id and e.kind = 'create');
