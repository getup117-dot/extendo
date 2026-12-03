-- ============================================================
-- 期間限定フリバスペース（2026-12-03 追加）。何度実行しても大丈夫
-- starts_at / ends_at が空なら常設。入っていれば、その時間だけ地図に出す（最長12時間）
-- ============================================================
alter table public.battle_spots add column if not exists starts_at timestamptz;
alter table public.battle_spots add column if not exists ends_at timestamptz;
alter table public.battle_spots drop constraint if exists battle_spots_temp_check;
alter table public.battle_spots add constraint battle_spots_temp_check check (
  (starts_at is null and ends_at is null)
  or (starts_at is not null and ends_at is not null and ends_at > starts_at and ends_at - starts_at <= interval '12 hours')
);
create index if not exists battle_spots_ends_idx on public.battle_spots(ends_at) where ends_at is not null;
grant select (starts_at, ends_at) on public.battle_spots to anon, authenticated;
grant insert (starts_at, ends_at), update (starts_at, ends_at) on public.battle_spots to authenticated;
