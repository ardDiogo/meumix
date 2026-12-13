-- MeuMix — canal do YouTube de cada jogador (ao vivo e gravações das lives nos mixes).
-- Só acrescenta colunas: nenhum dado é alterado. Pode ser executado mais de uma vez.
-- Rollback: supabase/rollback/0067_youtube_rollback.sql

alter table public.profiles add column if not exists youtube_channel_id text;
alter table public.profiles add column if not exists youtube_handle text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_youtube_channel_format') then
    alter table public.profiles
      add constraint profiles_youtube_channel_format
      check (youtube_channel_id is null or youtube_channel_id ~ '^UC[A-Za-z0-9_-]{22}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_youtube_handle_format') then
    alter table public.profiles
      add constraint profiles_youtube_handle_format
      check (youtube_handle is null or youtube_handle ~ '^[a-z0-9._-]{3,30}$');
  end if;
end $$;

-- Um canal por jogador.
create unique index if not exists profiles_youtube_channel_key
  on public.profiles (youtube_channel_id) where youtube_channel_id is not null;

-- Públicas como o canal da Twitch (0023: coluna nova em profiles só é lida pela API com grant).
grant select (youtube_channel_id, youtube_handle) on public.profiles to anon, authenticated;
