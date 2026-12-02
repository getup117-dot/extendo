-- Beybe Radar：気配（traces）の廃止 2026-12-02
-- 位置共有をやめたら何も残さないため、記録の仕組みと過去の記録を消す。
drop trigger if exists positions_log_trace on public.positions;
drop function if exists public.log_trace();
drop table if exists public.traces;
-- 共有が終わった（期限切れ・5分以上更新なし）位置の行も消す
delete from public.positions where expires_at < now() or (kind = 'live' and updated_at < now() - interval '10 minutes');
