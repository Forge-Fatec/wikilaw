-- Testes pgTAP da coluna decisao_judicial.resultado (V16) e da agregação do dashboard (SCRUM-320).
-- Rodam num banco com as migrations aplicadas e desfazem tudo no fim (ROLLBACK).
-- Uso: pg_prove -h localhost -U postgres -d wikilaw backend/src/test/pgtap/*.sql
-- A extensão pgtap precisa estar instalada no servidor (pacote postgresql-16-pgtap).
\set ON_ERROR_STOP on
\set QUIET on
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(16);

-- 1. Estrutura criada pela V16 ------------------------------------------------
SELECT has_column('decisao_judicial', 'resultado', 'decisao_judicial tem a coluna resultado');
SELECT col_type_is('decisao_judicial', 'resultado', 'character varying(20)', 'resultado é varchar(20)');
SELECT col_not_null('decisao_judicial', 'resultado', 'resultado é obrigatório');
SELECT col_hasnt_default('decisao_judicial', 'resultado',
    'resultado não tem default: a classificação vem da aplicação (ResultadoDecisao)');
SELECT is(
    col_description('decisao_judicial'::regclass,
        (SELECT attnum FROM pg_attribute WHERE attrelid = 'decisao_judicial'::regclass AND attname = 'resultado')),
    'Resultado do recurso classificado a partir de decisao (ResultadoDecisao)',
    'resultado tem o comentário de documentação');
SELECT results_eq(
    $$ SELECT success FROM flyway_schema_history WHERE version = '16' $$,
    $$ VALUES (true) $$,
    'a migration V16 foi aplicada com sucesso');

-- 2. Integridade dos dados -----------------------------------------------------
SELECT is_empty(
    $$ SELECT id_decisao FROM decisao_judicial
       WHERE resultado NOT IN ('PROVIDO', 'DESPROVIDO', 'PARCIAL', 'INDEFINIDO') $$,
    'todas as decisões têm um resultado válido do enum ResultadoDecisao');

-- Massa própria do teste: cinco decisões de um registro bruto criado aqui.
INSERT INTO carga_dados (id_fonte, data_inicio, status) VALUES (2, now(), 'CONCLUIDA');
INSERT INTO registro_bruto (id_fonte, id_carga, formato_payload, data_coleta, hash_conteudo, payload_texto)
VALUES (2, currval(pg_get_serial_sequence('carga_dados', 'id_carga')), 'JSON', now(), 'pgtap', '{}');

CREATE TEMP TABLE massa ON COMMIT DROP AS
SELECT * FROM (VALUES
    ('pgtap-1', 'PROVIDO',    'Primeira Turma', 1, DATE '2021-03-10'),
    ('pgtap-2', 'PROVIDO',    'Primeira Turma', 1, DATE '2021-08-02'),
    ('pgtap-3', 'DESPROVIDO', 'Primeira Turma', 1, DATE '2022-01-15'),
    ('pgtap-4', 'PARCIAL',    NULL,             2, DATE '2022-05-20'),
    ('pgtap-5', 'INDEFINIDO', 'Segunda Turma',  2, NULL)
) AS m (identificador, resultado, orgao, tribunal, julgamento);

INSERT INTO decisao_judicial (id_fonte, id_registro_bruto, identificador_externo, titulo, atualizado_em,
                              orgao_julgador, id_tribunal, data_julgamento, resultado)
SELECT 2, currval(pg_get_serial_sequence('registro_bruto', 'id_registro_bruto')), identificador,
       'Decisão ' || identificador, now(), orgao, tribunal, julgamento, resultado
FROM massa;

SELECT throws_ok(
    $$ INSERT INTO decisao_judicial (id_fonte, id_registro_bruto, identificador_externo, titulo, atualizado_em)
       SELECT 2, currval(pg_get_serial_sequence('registro_bruto', 'id_registro_bruto')), 'pgtap-sem-resultado',
              'Sem resultado', now() $$,
    '23502', NULL,
    'inserir uma decisão sem resultado é recusado pelo banco');

-- 3. Agregação do dashboard ----------------------------------------------------
-- Mesmo agrupamento que DashboardService.consultar() gera: resultado, órgão,
-- tribunal e ano de julgamento, com a contagem de cada grupo.
CREATE TEMP VIEW grupos AS
SELECT resultado, orgao_julgador, id_tribunal,
       CAST(EXTRACT(YEAR FROM data_julgamento) AS integer) AS ano, COUNT(*) AS quantidade
FROM decisao_judicial
WHERE identificador_externo LIKE 'pgtap-%'
GROUP BY resultado, orgao_julgador, id_tribunal, CAST(EXTRACT(YEAR FROM data_julgamento) AS integer);

SELECT set_eq(
    $$ SELECT resultado, orgao_julgador, id_tribunal, ano, quantidade FROM grupos $$,
    $$ VALUES ('PROVIDO'::varchar,    'Primeira Turma'::text, 1::bigint, 2021, 2::bigint),
              ('DESPROVIDO'::varchar, 'Primeira Turma'::text, 1::bigint, 2022, 1::bigint),
              ('PARCIAL'::varchar,    NULL::text,             2::bigint, 2022, 1::bigint),
              ('INDEFINIDO'::varchar, 'Segunda Turma'::text,  2::bigint, NULL, 1::bigint) $$,
    'agrupa por resultado, órgão julgador, tribunal e ano, contando cada grupo');

SELECT results_eq(
    $$ SELECT SUM(quantidade)::bigint FROM grupos $$,
    $$ SELECT COUNT(*) FROM decisao_judicial WHERE identificador_externo LIKE 'pgtap-%' $$,
    'a soma dos grupos é igual ao total de decisões do recorte');

SELECT is(
    (SELECT COUNT(*) FROM grupos)::integer, 4,
    'devolve uma linha por grupo, não uma por decisão');

SELECT results_eq(
    $$ SELECT quantidade FROM grupos WHERE ano IS NULL $$,
    $$ VALUES (1::bigint) $$,
    'decisão sem data de julgamento fica num grupo de ano nulo (exibido como "Sem data")');

SELECT results_eq(
    $$ SELECT quantidade FROM grupos WHERE orgao_julgador IS NULL $$,
    $$ VALUES (1::bigint) $$,
    'decisão sem órgão julgador fica num grupo próprio (exibido como "Não informado")');

SELECT results_eq(
    $$ SELECT resultado, SUM(quantidade)::bigint FROM grupos GROUP BY resultado ORDER BY resultado $$,
    $$ VALUES ('DESPROVIDO'::varchar, 1::bigint), ('INDEFINIDO'::varchar, 1::bigint),
              ('PARCIAL'::varchar, 1::bigint), ('PROVIDO'::varchar, 2::bigint) $$,
    'a distribuição de mérito sai direto da coluna resultado');

SELECT results_eq(
    $$ SELECT SUM(quantidade)::bigint FROM grupos WHERE resultado = 'PROVIDO' $$,
    $$ VALUES (2::bigint) $$,
    'clicar em "Provido" no gráfico filtra pela coluna, sem ler o texto da decisão');

UPDATE decisao_judicial SET resultado = 'DESPROVIDO' WHERE identificador_externo = 'pgtap-1';
SELECT results_eq(
    $$ SELECT quantidade FROM grupos WHERE resultado = 'PROVIDO' $$,
    $$ VALUES (1::bigint) $$,
    'reclassificar uma decisão muda a contagem na consulta seguinte');

SELECT * FROM finish();
ROLLBACK;
