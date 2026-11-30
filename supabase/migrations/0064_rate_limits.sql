-- MeuMix — limite de requisições (docs/seguranca, P-03)
-- Executar depois de 0063. Pode ser executado mais de uma vez.
--
-- Contagem por janela fixa (chave + início da janela → quantidade). Só o servidor
-- (service_role) usa: a tabela não tem políticas e a API pública não lê nem escreve.
-- Sem esta migração o site funciona igual, só não limita.
--
-- Rollback (não apaga nenhum dado do MeuMix, só contadores):
--   drop function if exists public.rate_limit_hit(text, int, int);
--   drop table if exists public.rate_limits;

create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

-- Soma 1 na janela atual e diz se ainda está dentro do limite. Atômico: dois
-- pedidos ao mesmo tempo não escapam do limite.
create or replace function public.rate_limit_hit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits int;
begin
  insert into public.rate_limits (key, window_start, hits)
  values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = rate_limits.hits + 1
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;

revoke all on function public.rate_limit_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, int, int) to service_role;

-- Limpeza: janelas com mais de 2 dias (a maior janela usada é de 1 dia).
create or replace function public.purge_rate_limits()
returns int
language sql
security definer
set search_path = public
as $$
  with d as (delete from public.rate_limits where window_start < now() - interval '2 days' returning 1)
  select count(*)::int from d;
$$;

revoke all on function public.purge_rate_limits() from public, anon, authenticated;
grant execute on function public.purge_rate_limits() to service_role;
