-- MeuMix — atraso silencioso (punição que o jogador não vê)
-- Executar depois de 0073. Pode ser executado mais de uma vez. Não apaga nada.
--
-- • silent = true: o jogador vê a contagem e o botão como todo mundo; ao clicar na
--   abertura, o servidor segura a inscrição pelos segundos do atraso (parece lentidão) e
--   ela entra com a hora de chegada depois do atraso. Só o super admin vê.
-- • Atrasos passam a aceitar de 1 s (antes: 30 s); o silencioso vai até 10 s.

alter table public.user_penalties add column if not exists silent boolean not null default false;

alter table public.user_penalties drop constraint if exists user_penalties_delay_seconds_check;
alter table public.user_penalties
  add constraint user_penalties_delay_seconds_check check (delay_seconds between 1 and 3600);

alter table public.user_penalties drop constraint if exists user_penalties_silent_max_check;
alter table public.user_penalties
  add constraint user_penalties_silent_max_check check (not silent or delay_seconds <= 10);

notify pgrst, 'reload schema';
