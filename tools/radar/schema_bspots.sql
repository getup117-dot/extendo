-- Beybe Radar：フリバスペース（スタジアムがあって遊べる場所）（2026-12-02）
-- 人とは切り離した「場所」の情報。見るのは誰でも、登録・更新はニックネーム登録した人。登録者は画面に出さない。
-- なくなった場所は通報か管理者が消す（まだあった／なくなってたボタンは入れない）。
create table if not exists public.battle_spots (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  lat double precision not null,
  lng double precision not null,
  equipment text not null check (equipment in ('fixture','stadium')),
  paid boolean not null default false,
  price_note text not null default '' check (char_length(price_note) <= 40),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.battle_spots enable row level security;

drop policy if exists "bspots_read" on public.battle_spots;
create policy "bspots_read" on public.battle_spots for select to anon, authenticated
  using (not public.is_hidden('battle_spot', id::text));
drop policy if exists "bspots_insert" on public.battle_spots;
create policy "bspots_insert" on public.battle_spots for insert to authenticated
  with check (created_by = auth.uid()
    and (select count(*) from public.battle_spots s where s.created_by = auth.uid() and s.created_at > now() - interval '1 day') < 10);
drop policy if exists "bspots_update" on public.battle_spots;
create policy "bspots_update" on public.battle_spots for update to authenticated using (true) with check (true);
drop policy if exists "bspots_delete" on public.battle_spots;
create policy "bspots_delete" on public.battle_spots for delete to authenticated using (created_by = auth.uid() or public.is_admin());

-- 登録者（created_by）は読めないように列ごとに許可
revoke all on public.battle_spots from anon, authenticated;
grant select (id, name, lat, lng, equipment, paid, price_note, created_at, updated_at) on public.battle_spots to anon, authenticated;
grant insert (name, lat, lng, equipment, paid, price_note) on public.battle_spots to authenticated;
grant update (name, equipment, paid, price_note) on public.battle_spots to authenticated;
grant delete on public.battle_spots to authenticated;

