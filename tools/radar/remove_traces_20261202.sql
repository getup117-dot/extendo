-- Beybe Radar：気配（traces）の廃止 2026-12-02（実行済み）
-- 新しい記録を止め、管理者（しょうたエクステンド）以外の過去の記録を消した。
drop trigger if exists positions_log_trace on public.positions;
drop function if exists public.log_trace();
delete from public.traces where user_id <> '8df0a8bd-f414-4375-92b3-4bb5efdde9e6';
-- 共有が終わった（期限切れ・更新なし）位置の行も消す
delete from public.positions where expires_at < now() or (kind = 'live' and updated_at < now() - interval '10 minutes');
-- 残した記録は本人だけが読める（実行済み）
drop policy if exists "traces_read_recent" on public.traces;
drop policy if exists "traces_read_own" on public.traces;
create policy "traces_read_own" on public.traces for select to authenticated using (user_id = (select auth.uid()));
revoke select on public.traces from anon;
