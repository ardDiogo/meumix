-- MeuMix — ROLLBACK da 0065 (isolamento das ligas).
-- Recria EXATAMENTE as políticas de leitura que existiam antes da 0065 (guardadas por ela
-- em rls_policy_backup_0065: nome, tipo, papéis e regra), remove as políticas "liga: …"
-- e as funções. Não abre nenhuma tabela que antes era privada: só restaura o que foi salvo.
-- Para a execução se a cópia não existir (assim não deixa as tabelas sem política nenhuma).

do $$
declare r record; n int;
begin
  if to_regclass('public.rls_policy_backup_0065') is null then
    raise exception 'Cópia rls_policy_backup_0065 não encontrada: nada foi alterado.';
  end if;
  select count(*) into n from public.rls_policy_backup_0065;
  if n = 0 then
    raise exception 'Cópia rls_policy_backup_0065 vazia: nada foi alterado.';
  end if;

  -- Tira as políticas novas.
  for r in select tablename, policyname from pg_policies
            where schemaname = 'public' and policyname = 'liga: membros leem' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;

  -- Recria as antigas, como estavam.
  for r in select * from public.rls_policy_backup_0065 order by tablename, policyname loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
    execute format('create policy %I on public.%I as %s for %s to %s%s%s',
      r.policyname, r.tablename, r.permissive, r.cmd,
      (select string_agg(case when x = 'public' then 'public' else quote_ident(x) end, ', ') from unnest(r.roles) x),
      case when r.qual is not null then format(' using (%s)', r.qual) else '' end,
      case when r.with_check is not null then format(' with check (%s)', r.with_check) else '' end);
  end loop;
  raise notice 'Restauradas % políticas.', n;
end $$;

drop function if exists public.can_read_tiebreak_round(uuid);
drop function if exists public.can_read_schedule(uuid);
drop function if exists public.can_read_match(uuid);
drop function if exists public.can_read_league(uuid);
drop function if exists public.is_platform_admin();
-- A cópia fica (é só leitura do servidor); apague depois de conferir:
--   drop table public.rls_policy_backup_0065;
