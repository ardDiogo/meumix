-- MeuMix — quantidade de mapas por mix
-- Executar depois de 0075. Pode ser executado mais de uma vez. Não apaga nada.
--
-- • Cada agenda de mix escolhe de 2 a 10 mapas (map_count). Cada jogador vota em
--   exatamente essa quantidade e entram os mais votados até ela. Padrão: 4 (como antes).
-- • Ao criar a coluna, os mixes fixos de terça-feira já existentes ficam com 3 mapas
--   (os outros, com 4). Rodar de novo não mexe no que o admin escolheu depois.
-- • Estatísticas da GC por mapa: aceita até o 10º mapa (antes, até o 5º).

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'mix_schedules' and column_name = 'map_count'
  ) then
    alter table public.mix_schedules
      add column map_count smallint not null default 4 check (map_count between 2 and 10);
    update public.mix_schedules
    set map_count = 3
    where recurrence_kind = 'weekly' and weekday = 2;
  end if;
end $$;

do $$
declare
  c text;
begin
  for c in
    select con.conname
    from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
    where con.conrelid = 'public.match_gc_maps'::regclass
      and con.contype = 'c'
      and att.attname = 'map_order'
  loop
    execute format('alter table public.match_gc_maps drop constraint %I', c);
  end loop;
  alter table public.match_gc_maps
    add constraint match_gc_maps_map_order_check check (map_order between 1 and 10);
end $$;

notify pgrst, 'reload schema';
