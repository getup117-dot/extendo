-- フリバスペースに公式サイトのURL欄を追加（2026-12-03 Supabaseで実行済み）
alter table public.battle_spots add column if not exists url text not null default '';
alter table public.battle_spots add constraint battle_spots_url_check check (url = '' or (url ~* '^https?://[^\s<>"'']+$' and char_length(url) <= 300));
grant select (url) on public.battle_spots to anon, authenticated;
grant insert (url) on public.battle_spots to authenticated;
grant update (url) on public.battle_spots to authenticated;
