-- MeuMix — campeonato por liga
-- Executar depois de 0074. Pode ser executado mais de uma vez. Não apaga nada.
--
-- • Cada campeonato pertence a uma liga: só os membros dela o veem e se inscrevem.
-- • Os campeonatos que já existiam ficam no Mix da Lanterna (liga "principal").
-- • Liga excluída: o campeonato fica sem liga (aparece para todos, como antes).

alter table public.championships
  add column if not exists league_id uuid references public.communities (id) on delete set null;
create index if not exists championships_league_idx on public.championships (league_id);

update public.championships
set league_id = (select id from public.communities where slug = 'principal')
where league_id is null
  and exists (select 1 from public.communities where slug = 'principal');

notify pgrst, 'reload schema';
