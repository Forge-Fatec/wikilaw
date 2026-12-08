\set ON_ERROR_STOP on

\echo 'Jurisprudência — busca textual por dois termos'
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM decisao_judicial
WHERE ativo
  AND (lower(titulo) LIKE '%negativação%' OR lower(ementa) LIKE '%negativação%'
    OR lower(decisao) LIKE '%negativação%' OR lower(numero_processo) LIKE '%negativação%'
    OR lower(relator) LIKE '%negativação%' OR lower(orgao_julgador) LIKE '%negativação%'
    OR lower(titulo) LIKE '%decadência%' OR lower(ementa) LIKE '%decadência%'
    OR lower(decisao) LIKE '%decadência%' OR lower(numero_processo) LIKE '%decadência%'
    OR lower(relator) LIKE '%decadência%' OR lower(orgao_julgador) LIKE '%decadência%')
ORDER BY data_julgamento DESC NULLS LAST, id_decisao DESC
LIMIT 100;

\echo 'Jurisprudência — fonte, tribunal e período'
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM decisao_judicial
WHERE ativo
  AND id_fonte = (SELECT id_fonte FROM fonte_dados WHERE sigla = 'TJDFT')
  AND id_tribunal = (SELECT id_tribunal FROM tribunal WHERE sigla = 'TJDFT')
  AND data_julgamento BETWEEN DATE '2022-01-01' AND DATE '2025-12-31'
ORDER BY data_julgamento DESC NULLS LAST, id_decisao DESC
LIMIT 100;

\echo 'Doutrina — busca textual incluindo palavras-chave'
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM documento_doutrinario
WHERE ativo
  AND (lower(titulo) LIKE '%difuso%' OR lower(resumo) LIKE '%difuso%'
    OR lower(autores) LIKE '%difuso%' OR lower(palavras_chave) LIKE '%difuso%')
ORDER BY id_documento DESC
LIMIT 100;
