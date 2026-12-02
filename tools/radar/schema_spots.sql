-- Beybe Radar：たまり場の「行くかも」（2026-12-02）
-- たまり場（出没エリアが2人以上重なる場所）に、今日〜6日後のどの日に行くかもを1タップで残す。
-- 場所はたまり場の中心座標で保存し、画面側で近い（250m以内）ものをそのたまり場の分として数える。
create table if not exists public.spot_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  place_name text not null default '' check (char_length(place_name) <= 80),
  day date not null,
  created_at timestamptz not null default now()
);
create index if not exists spot_visits_day_idx on public.spot_visits(day);
alter table public.spot_visits enable row level security;

drop policy if exists "spot_visits_read" on public.spot_visits;
create policy "spot_visits_read" on public.spot_visits for select to anon, authenticated
  using (day >= (now() at time zone 'Asia/Tokyo')::date and not public.is_hidden('user', user_id::text));

drop policy if exists "spot_visits_insert_own" on public.spot_visits;
create policy "spot_visits_insert_own" on public.spot_visits for insert to authenticated
  with check (
    user_id = auth.uid()
    and day between (now() at time zone 'Asia/Tokyo')::date and (now() at time zone 'Asia/Tokyo')::date + 6
    and (select count(*) from public.spot_visits v where v.user_id = auth.uid() and v.day >= (now() at time zone 'Asia/Tokyo')::date) < 30
  );

drop policy if exists "spot_visits_delete_own" on public.spot_visits;
create policy "spot_visits_delete_own" on public.spot_visits for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

grant select on public.spot_visits to anon, authenticated;
grant insert, delete on public.spot_visits to authenticated;
