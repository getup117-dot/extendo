-- Beybe Radar：フリバスペース（スタジアムがあって遊べる場所）（2026-12-02、本番DBに実行済み）
-- 人とは切り離した「場所」の情報。見るのは誰でも、登録・更新はニックネーム登録した人。登録者は画面に出さない。
-- 状態：遊べる(open)／休止中(paused、いつまで・理由は任意)／なくなった(gone、1人の登録で「過去にあった場所」へ)。
-- 「情報を直す」で保存すると最終確認日(confirmed_at)が今日になる（内容を変えなくても）。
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
  status text not null default 'open' check (status in ('open','paused','gone')),
  paused_until date,
  status_note text not null default '' check (char_length(status_note) <= 40),
  confirmed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.battle_spots enable row level security;

drop policy if exists "bspots_read" on public.battle_spots;
create policy "bspots_read" on public.battle_spots for select to anon, authenticated
  using (not public.is_hidden('battle_spot', id::text));
drop policy if exists "bspots_insert" on public.battle_spots;
-- 1日10件までの上限。登録者の列は利用者に見せないので、数えるのは関数（security definer）で行う
create or replace function public.bspot_recent_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.battle_spots where created_by = auth.uid() and created_at > now() - interval '1 day'
$$;
revoke all on function public.bspot_recent_count() from public;
grant execute on function public.bspot_recent_count() to authenticated;
create policy "bspots_insert" on public.battle_spots for insert to authenticated
  with check (created_by = auth.uid() and public.bspot_recent_count() < 10);
drop policy if exists "bspots_update" on public.battle_spots;
create policy "bspots_update" on public.battle_spots for update to authenticated using (true) with check (true);
drop policy if exists "bspots_delete" on public.battle_spots;
create policy "bspots_delete" on public.battle_spots for delete to authenticated using (created_by = auth.uid() or public.is_admin());

-- 登録者（created_by）は読めないように列ごとに許可
revoke all on public.battle_spots from anon, authenticated;
grant select (id, name, lat, lng, equipment, paid, price_note, status, paused_until, status_note, created_at, confirmed_at, updated_at) on public.battle_spots to anon, authenticated;
grant insert (name, lat, lng, equipment, paid, price_note, status, paused_until, status_note) on public.battle_spots to authenticated;
grant update (name, equipment, paid, price_note, status, paused_until, status_note) on public.battle_spots to authenticated;
grant delete on public.battle_spots to authenticated;


-- 保存したら最終確認日を今日に
create or replace function public.bspot_touch() returns trigger language plpgsql as $$
begin new.confirmed_at := now(); new.updated_at := now(); return new; end $$;
drop trigger if exists bspot_touch on public.battle_spots;
create trigger bspot_touch before update on public.battle_spots for each row execute function public.bspot_touch();
