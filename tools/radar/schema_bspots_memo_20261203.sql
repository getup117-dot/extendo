-- フリバスペースに「ひとことメモ」欄を追加（2026-12-03 Supabaseで実行済み）
alter table public.battle_spots add column if not exists memo text not null default '';
alter table public.battle_spots add constraint battle_spots_memo_check check (char_length(memo) <= 60);
grant select (memo) on public.battle_spots to anon, authenticated;
grant insert (memo) on public.battle_spots to authenticated;
grant update (memo) on public.battle_spots to authenticated;
update public.battle_spots set memo = status_note, status_note = '' where status = 'open' and status_note <> '';
