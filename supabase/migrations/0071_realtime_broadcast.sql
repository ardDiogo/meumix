-- Fase 2 (incidente de 21/12): tempo real por Broadcast em vez de Postgres Changes.
--
-- Antes, cada navegador aberto assinava mudanças de ~20 tabelas e o Supabase lia o log do
-- banco sem parar para atender cada assinatura (a consulta mais pesada do banco). Agora o
-- próprio banco manda um aviso curto ("mudou", sem dados) num canal, por gatilho, uma vez por
-- comando: a tela de quem está olhando recarrega pelo caminho normal, que já respeita as
-- permissões de cada liga. Como é por gatilho, nenhuma gravação fica sem aviso (nem as feitas
-- no painel do Supabase).
--
-- Não apaga nem altera dados. Seguro rodar mais de uma vez. Uma falha no aviso nunca impede a
-- gravação (inscrição, voto, PICK...): o erro é ignorado.
--
-- Canais (privados: só o banco envia; quem assiste só recebe):
--   mix:<schedule_id>         inscrições, votos, PICK, desempate, sugestão, cancelamento do mix
--   geral                     agendas, votos do desempate, mapas, liga/desliga, pulos de data
--   config                    liga/desliga e configurações (música de fundo)
--   campeonato:<id>           draft do campeonato
--   calendario:<id>           calendário do campeonato

-- Sem o realtime.send (Realtime antigo ou desligado) os avisos nunca sairiam e as telas
-- ficariam paradas sem ninguém perceber: para aqui, sem mudar nada.
do $$
begin
  if to_regprocedure('realtime.send(jsonb, text, text, boolean)') is null then
    raise exception 'realtime.send não existe neste banco: ative o Realtime antes de rodar a 0071';
  end if;
end;
$$;

-- Envia um aviso (sem dados) ignorando qualquer erro: o tempo real nunca bloqueia uma gravação.
create or replace function public.meumix_aviso(p_topic text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send('{}'::jsonb, 'mudou', p_topic, true);
exception when others then
  null;
end;
$$;
revoke all on function public.meumix_aviso(text) from public, anon, authenticated;

-- Canal fixo (tabelas sem coluna útil para separar): um aviso por comando.
create or replace function public.meumix_aviso_fixo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text;
begin
  foreach t in array tg_argv loop
    perform public.meumix_aviso(t);
  end loop;
  return null;
end;
$$;

-- Canal por linha (prefixo + valor de uma coluna, ex.: mix:<schedule_id>): um aviso por
-- comando e por canal, mesmo quando o comando mexe em várias linhas.
-- tg_argv[0] = prefixo, tg_argv[1] = coluna. Usa as tabelas de transição (novas e antigas).
create or replace function public.meumix_aviso_linhas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text;
begin
  if tg_op = 'INSERT' then
    for t in select distinct to_jsonb(r) ->> tg_argv[1] from novas r loop
      if t is not null then perform public.meumix_aviso(tg_argv[0] || t); end if;
    end loop;
  elsif tg_op = 'DELETE' then
    for t in select distinct to_jsonb(r) ->> tg_argv[1] from antigas r loop
      if t is not null then perform public.meumix_aviso(tg_argv[0] || t); end if;
    end loop;
  else
    for t in
      select to_jsonb(r) ->> tg_argv[1] from novas r
      union
      select to_jsonb(r) ->> tg_argv[1] from antigas r
    loop
      if t is not null then perform public.meumix_aviso(tg_argv[0] || t); end if;
    end loop;
  end if;
  return null;
end;
$$;

revoke all on function public.meumix_aviso_fixo() from public, anon, authenticated;
revoke all on function public.meumix_aviso_linhas() from public, anon, authenticated;

-- Gatilhos por linha (3 por tabela: o Postgres não aceita tabelas de transição num gatilho
-- de vários eventos).
do $$
declare
  spec text[];
  specs text[][] := array[
    array['mix_registrations', 'mix:', 'schedule_id'],
    array['map_votes', 'mix:', 'schedule_id'],
    array['captain_votes', 'mix:', 'schedule_id'],
    array['mix_draft_state', 'mix:', 'schedule_id'],
    array['map_tiebreaker_rounds', 'mix:', 'schedule_id'],
    array['mix_team_suggestions', 'mix:', 'schedule_id'],
    array['mix_team_suggestion_votes', 'mix:', 'schedule_id'],
    array['mix_cancellations', 'mix:', 'schedule_id'],
    array['championship_drafts', 'campeonato:', 'championship_id'],
    array['championship_adedonha_rounds', 'campeonato:', 'championship_id'],
    array['championship_picks', 'campeonato:', 'championship_id'],
    array['championship_matches', 'calendario:', 'championship_id'],
    array['championship_match_proposals', 'calendario:', 'championship_id']
  ];
begin
  foreach spec slice 1 in array specs loop
    if to_regclass('public.' || spec[1]) is null then
      continue;
    end if;
    execute format('drop trigger if exists meumix_aviso_ins on public.%I', spec[1]);
    execute format('drop trigger if exists meumix_aviso_upd on public.%I', spec[1]);
    execute format('drop trigger if exists meumix_aviso_del on public.%I', spec[1]);
    execute format(
      'create trigger meumix_aviso_ins after insert on public.%I referencing new table as novas '
      'for each statement execute function public.meumix_aviso_linhas(%L, %L)', spec[1], spec[2], spec[3]);
    execute format(
      'create trigger meumix_aviso_upd after update on public.%I referencing old table as antigas new table as novas '
      'for each statement execute function public.meumix_aviso_linhas(%L, %L)', spec[1], spec[2], spec[3]);
    execute format(
      'create trigger meumix_aviso_del after delete on public.%I referencing old table as antigas '
      'for each statement execute function public.meumix_aviso_linhas(%L, %L)', spec[1], spec[2], spec[3]);
  end loop;
end;
$$;

-- Gatilhos de canal fixo (as mesmas tabelas que antes atualizavam qualquer painel).
do $$
declare
  spec text[];
  specs text[][] := array[
    array['mix_schedules', 'geral', null],
    array['map_tiebreaker_votes', 'geral', null],
    array['maps', 'geral', null],
    array['mix_skips', 'geral', null],
    array['feature_settings', 'geral', 'config'],
    array['app_settings', 'config', null]
  ];
begin
  foreach spec slice 1 in array specs loop
    if to_regclass('public.' || spec[1]) is null then
      continue;
    end if;
    execute format('drop trigger if exists meumix_aviso on public.%I', spec[1]);
    if spec[3] is null then
      execute format(
        'create trigger meumix_aviso after insert or update or delete on public.%I '
        'for each statement execute function public.meumix_aviso_fixo(%L)', spec[1], spec[2]);
    else
      execute format(
        'create trigger meumix_aviso after insert or update or delete on public.%I '
        'for each statement execute function public.meumix_aviso_fixo(%L, %L)', spec[1], spec[2], spec[3]);
    end if;
  end loop;
end;
$$;

-- Quem pode receber os avisos dos canais privados: qualquer visitante, só nos canais do
-- MeuMix (o aviso não traz dados; os dados vêm depois pelo caminho normal, com as permissões).
-- Sem política de INSERT: ninguém de fora consegue enviar avisos falsos.
do $$
begin
  if to_regclass('realtime.messages') is null then
    return;
  end if;
  execute 'drop policy if exists "meumix recebe avisos" on realtime.messages';
  execute $p$
    create policy "meumix recebe avisos" on realtime.messages
      for select to anon, authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and (
          (select realtime.topic()) in ('geral', 'config')
          or (select realtime.topic()) like 'mix:%'
          or (select realtime.topic()) like 'campeonato:%'
          or (select realtime.topic()) like 'calendario:%'
        )
      )
  $p$;
end;
$$;
