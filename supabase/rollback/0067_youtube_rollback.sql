-- Desfaz 0067_youtube.sql. ATENÇÃO: apaga os canais do YouTube cadastrados.
revoke select (youtube_channel_id, youtube_handle) on public.profiles from anon, authenticated;
drop index if exists public.profiles_youtube_channel_key;
alter table public.profiles drop constraint if exists profiles_youtube_handle_format;
alter table public.profiles drop constraint if exists profiles_youtube_channel_format;
alter table public.profiles drop column if exists youtube_handle;
alter table public.profiles drop column if exists youtube_channel_id;
