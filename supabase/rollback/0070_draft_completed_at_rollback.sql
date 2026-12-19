-- Desfaz 0070_draft_completed_at.sql. O bolão volta a usar o horário do mix + 15 min.
drop trigger if exists mix_draft_state_completed_at on public.mix_draft_state;
drop function if exists public.mix_draft_state_completed_at();
alter table public.mix_draft_state drop column if exists completed_at;
