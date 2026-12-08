\set ON_ERROR_STOP on

-- Execute em um banco descartável, com as migrations da versão em teste.
-- Os termos variam em seletividade e aparecem em campos diferentes.
BEGIN;
INSERT INTO registro_bruto
    (id_fonte, identificador_externo, formato_payload, data_coleta, hash_conteudo)
SELECT id_fonte, 'bench-scrum-301', 'JSON', CURRENT_TIMESTAMP, md5(sigla)
FROM fonte_dados
WHERE sigla IN ('STJ', 'TJDFT', 'BDJUR');

WITH fontes AS (
    SELECT f.sigla, f.id_fonte, r.id_registro_bruto
    FROM fonte_dados f
    JOIN registro_bruto r USING (id_fonte)
    WHERE r.identificador_externo = 'bench-scrum-301' AND f.sigla IN ('STJ', 'TJDFT')
)
INSERT INTO decisao_judicial (
    id_fonte, id_registro_bruto, identificador_externo, titulo, ementa, decisao,
    numero_processo, relator, orgao_julgador, id_tribunal, data_julgamento, data_publicacao,
    atualizado_em, possui_inteiro_teor, ativo
)
SELECT f.id_fonte, f.id_registro_bruto, 'bench-d-' || i,
       CASE WHEN i % 31 = 0 THEN 'Dano moral ' ELSE 'Acórdão ' END || md5(i::text),
       repeat(md5((i * 37)::text) || ' ', 6)
           || CASE WHEN i % 197 = 0 THEN ' negativação indevida' ELSE '' END,
       CASE WHEN i % 173 = 0 THEN 'Decadência reconhecida' ELSE 'Pedido analisado' END,
       'NUM-' || i, 'Relator ' || i % 103, 'Turma ' || i % 29, t.id_tribunal,
       CASE WHEN i % 23 <> 0 THEN DATE '2018-01-01' + i % 2920 END,
       DATE '2018-01-02' + i % 2920, CURRENT_TIMESTAMP, false, i % 13 <> 0
FROM generate_series(1, 180000) AS serie(i)
JOIN fontes f ON f.sigla = CASE WHEN i % 2 = 0 THEN 'STJ' ELSE 'TJDFT' END
JOIN tribunal t ON t.sigla = f.sigla;

INSERT INTO precedente (
    id_fonte, id_registro_bruto, identificador_externo, titulo, numero_tema, tipo_precedente,
    questao_juridica, tese, situacao, data_julgamento, id_tribunal, atualizado_em, ativo
)
SELECT f.id_fonte, r.id_registro_bruto, 'bench-p-' || i, 'Precedente ' || md5(i::text),
       i::text, 'Repetitivo', repeat(md5((i * 29)::text) || ' ', 4),
       CASE WHEN i % 179 = 0 THEN 'Imprescritibilidade' ELSE 'Tese repetitiva' END,
       CASE WHEN i % 3 = 0 THEN 'Julgado' ELSE 'Afetado' END,
       DATE '2018-01-01' + i % 2920, t.id_tribunal, CURRENT_TIMESTAMP, i % 13 <> 0
FROM generate_series(1, 30000) AS serie(i)
CROSS JOIN fonte_dados f
JOIN registro_bruto r USING (id_fonte)
JOIN tribunal t ON t.sigla = f.sigla
WHERE f.sigla = 'STJ' AND r.identificador_externo = 'bench-scrum-301';

INSERT INTO documento_doutrinario (
    id_fonte, id_registro_bruto, identificador_externo, titulo, resumo, autores,
    palavras_chave, data_publicacao, atualizado_em, ativo
)
SELECT f.id_fonte, r.id_registro_bruto, 'bench-a-' || i, 'Artigo ' || md5(i::text),
       repeat(md5((i * 41)::text) || ' ', 6), 'Autor ' || i % 113,
       CASE WHEN i % 191 = 0 THEN 'controle difuso' ELSE 'doutrina jurídica' END,
       DATE '2018-01-01' + i % 2920, CURRENT_TIMESTAMP, i % 13 <> 0
FROM generate_series(1, 90000) AS serie(i)
CROSS JOIN fonte_dados f
JOIN registro_bruto r USING (id_fonte)
WHERE f.sigla = 'BDJUR' AND r.identificador_externo = 'bench-scrum-301';
COMMIT;

VACUUM (ANALYZE) decisao_judicial;
VACUUM (ANALYZE) precedente;
VACUUM (ANALYZE) documento_doutrinario;
