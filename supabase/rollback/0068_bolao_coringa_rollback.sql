-- Desfaz 0068_bolao_coringa.sql. ATENÇÃO: apaga os palpites de Coringa já feitos.
alter table public.mix_predictions drop column if exists coringa_id;
