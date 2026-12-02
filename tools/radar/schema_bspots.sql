-- Beybe Radar：フリバスペース（スタジアムがあって遊べる場所）（2026-12-02）
-- 人とは切り離した「場所」の情報。見るのは誰でも、登録・更新はニックネーム登録した人。登録者は画面に出さない。
-- 「なくなってた」が最後の確認より後に2人分たまると地図から消える。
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
  confirmed_at timestamptz not null default now(),
  gone_count int not null default 0
);
create table if not exists public.battle_spot_checks (
  spot_id uuid not null references public.battle_spots(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ok boolean not null,
  created_at timestamptz not null default now(),
  primary key (spot_id, user_id)
);
alter table public.battle_spots enable row level security;
alter table public.battle_spot_checks enable row level security;

drop policy if exists "bspots_read" on public.battle_spots;
create policy "bspots_read" on public.battle_spots for select to anon, authenticated
  using (gone_count < 2 and not public.is_hidden('battle_spot', id::text));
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
grant select (id, name, lat, lng, equipment, paid, price_note, created_at, confirmed_at, gone_count) on public.battle_spots to anon, authenticated;
grant insert (name, lat, lng, equipment, paid, price_note) on public.battle_spots to authenticated;
grant update (name, equipment, paid, price_note) on public.battle_spots to authenticated;
grant delete on public.battle_spots to authenticated;

drop policy if exists "bspot_checks_own" on public.battle_spot_checks;
create policy "bspot_checks_own" on public.battle_spot_checks for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.battle_spot_checks to authenticated;

create or replace function public.bspot_recount() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.spot_id, old.spot_id); conf timestamptz;
begin
  select greatest(s.created_at, coalesce((select max(c.created_at) from battle_spot_checks c where c.spot_id = sid and c.ok), s.created_at))
    into conf from battle_spots s where s.id = sid;
  update battle_spots set confirmed_at = conf,
    gone_count = (select count(*) from battle_spot_checks c where c.spot_id = sid and not c.ok and c.created_at > conf)
  where id = sid;
  return null;
end $$;
drop trigger if exists bspot_checks_recount on public.battle_spot_checks;
create trigger bspot_checks_recount after insert or update or delete on public.battle_spot_checks
  for each row execute function public.bspot_recount();
