-- Massa sintética para medir o dashboard (SCRUM-322). Só para banco LOCAL de testes.
-- Usa as fontes 2, 3 e 7 e os tribunais 1 a 5 criados pelas migrations.
-- Uso: psql -h localhost -U wikilaw -d wikilaw -v quantidade=200000 -f dashboard-seed.sql
-- Para remover: delete from decisao_judicial where identificador_externo like 'bench-%';
\set ON_ERROR_STOP on
delete from decisao_judicial where identificador_externo like 'bench-%';
insert into carga_dados(id_fonte, data_inicio, status) values (2, now(), 'CONCLUIDA');
insert into registro_bruto(id_fonte, id_carga, formato_payload, data_coleta, hash_conteudo, payload_texto)
values (2, (select max(id_carga) from carga_dados), 'JSON', now(), 'bench', '{}');
insert into decisao_judicial(id_fonte, id_registro_bruto, identificador_externo, titulo, atualizado_em, ementa,
                             orgao_julgador, data_julgamento, decisao, id_tribunal, ativo)
select (array[2, 3, 7])[1 + g % 3],
       (select max(id_registro_bruto) from registro_bruto),
       'bench-' || g,
       'Acórdão ' || g || ' sobre ' || tema,
       now(),
       repeat('Ementa: responsabilidade civil, ' || tema || ', indenização e recurso. ', 12),
       (array['Primeira Turma', 'Segunda Turma', 'Terceira Turma', 'Quarta Turma', '1ª Câmara Cível',
              '2ª Câmara Cível', '3ª Câmara de Direito Privado', '5ª Turma Cível', 'Corte Especial',
              'Sexta Turma', null])[1 + (g * 13 % 89) % 11],
       date '2014-01-01' + (g * 37 % 4000),
       repeat('Vistos, relatados e discutidos estes autos, acordam os julgadores. ', 5)
           || (array['Recurso desprovido.', 'Deram provimento ao recurso.', 'Recurso parcialmente provido.',
                     'Negaram provimento ao agravo.', 'Julgamento convertido em diligência.'])[1 + (g * 17 % 23) % 5]
           || repeat(' Decisão unânime, nos termos do voto do relator.', 4),
       1 + (g * 31 % 97) % 5,
       true
from generate_series(1, :quantidade) g,
     lateral (select (array['dano moral', 'consumidor', 'contrato bancário', 'plano de saúde', 'usucapião'])[1 + g % 5] as tema) t;
analyze decisao_judicial;
