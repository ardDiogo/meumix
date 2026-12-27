-- Regra que cria o perfil no cadastro (on_auth_user_created, da 0002). Em 26/12 ela tinha
-- ficado para trás na mudança do banco para a VPS: fica aqui de novo, idempotente, para
-- qualquer banco novo ou restaurado. Só recria a regra e cria perfis que faltam (sem liga);
-- não apaga nem altera nada.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, display_name, full_name, gc_level, elo, level)
select
  u.id,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), split_part(u.email, '@', 1)),
  nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
  case when nullif(u.raw_user_meta_data ->> 'gc_level', '')::int between 0 and 20
    then nullif(u.raw_user_meta_data ->> 'gc_level', '')::int end,
  public.initial_elo_from_gc(nullif(u.raw_user_meta_data ->> 'gc_level', '')::int),
  public.level_for_elo(public.initial_elo_from_gc(nullif(u.raw_user_meta_data ->> 'gc_level', '')::int))
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null;
