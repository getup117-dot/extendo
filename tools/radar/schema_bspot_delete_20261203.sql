-- フリバ情報（常設・期間限定とも）は、ニックネーム登録した人なら誰でも削除できる（2026-12-03）
drop policy if exists "bspots_delete" on public.battle_spots;
create policy "bspots_delete" on public.battle_spots for delete to authenticated using (true);
