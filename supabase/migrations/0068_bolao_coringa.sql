-- MeuMix — Coringa no bolão: quem vai jogar mais acima da própria média (+2 pontos).
-- Só acrescenta uma coluna aos palpites: nenhum dado é alterado. Pode ser executado mais de uma vez.
-- O resultado do Coringa não é gravado: sai das estatísticas do mix (média dos mixes anteriores).
-- Rollback: supabase/rollback/0068_bolao_coringa_rollback.sql

alter table public.mix_predictions
  add column if not exists coringa_id uuid references public.profiles (id) on delete set null;
