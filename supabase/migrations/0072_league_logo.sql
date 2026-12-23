-- Foto (capa) de cada liga, enviada em Admin → Ligas e mostrada no seletor do topo.
-- Só acrescenta colunas: nada é apagado nem alterado.
-- A imagem é reduzida no navegador (PNG quadrado, 256 px, em base64) e servida por
-- /api/ligas/<id>/foto; logo_updated_at muda a URL quando a foto é trocada.
alter table public.communities
  add column if not exists logo text check (logo is null or char_length(logo) <= 400000),
  add column if not exists logo_updated_at timestamptz;
