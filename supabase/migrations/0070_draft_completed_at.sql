-- MeuMix — Bolão: guarda o horário real em que os times foram fechados (PICK concluído ou
-- sugestão aceita). O bolão fecha 15 minutos depois disso (nunca antes do horário do mix + 15).
-- Só acrescenta uma coluna e um gatilho: nenhum dado é alterado. Pode ser executado mais de uma vez.
-- Trocas de jogador depois do fechamento não mudam o status, então não reiniciam o prazo.
-- Rollback: supabase/rollback/0070_draft_completed_at_rollback.sql

alter table public.mix_draft_state
  add column if not exists completed_at timestamptz;

create or replace function public.mix_draft_state_completed_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status is distinct from 'completed' then
      new.completed_at := coalesce(new.completed_at, now());
    else
      -- Já estava fechado: mantém o horário original (não reinicia o prazo).
      new.completed_at := coalesce(old.completed_at, new.completed_at);
    end if;
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists mix_draft_state_completed_at on public.mix_draft_state;
create trigger mix_draft_state_completed_at
  before insert or update on public.mix_draft_state
  for each row execute function public.mix_draft_state_completed_at();
