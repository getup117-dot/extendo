-- 対戦記録は「勝った人が登録→負けた人が承認」だけにする（メモは除く）
create or replace function public.battles_winner_only() returns trigger language plpgsql as $$
begin
  if new.status <> 'memo' and new.result <> 'win' then
    raise exception '対戦は勝った人が記録してください';
  end if;
  return new;
end $$;
drop trigger if exists battles_winner_only on public.battles;
create trigger battles_winner_only before insert on public.battles for each row execute function public.battles_winner_only();
