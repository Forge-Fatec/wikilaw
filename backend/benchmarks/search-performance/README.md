# Desempenho da pesquisa jurídica — SCRUM-301

## Gargalo e otimização

A listagem por palavras-chave combina padrões `lower(campo) LIKE '%termo%'`
com `OR`. Nos planos de referência, PostgreSQL fazia varredura paralela de
jurisprudência e doutrina para avaliar esses padrões. A consulta de
jurisprudência por fonte, tribunal e período também varria e ordenava muitos
registros antes de devolver a primeira página.

A migration V17 adiciona índices GIN parciais com `pg_trgm` nos campos que essas
duas buscas consultam. O PostgreSQL pode combinar os índices com `BitmapOr`.
Os precedentes reaproveitam os índices da V6. Um índice B-tree parcial atende à
igualdade em fonte e tribunal, ao intervalo de julgamento e à ordenação
descendente da página. A V17 preserva tokenização, comparações, filtros,
ordenação e paginação. [PostgreSQL — índices com pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html)

## Como reproduzir

1. Suba o backend da revisão base `37b65c5` com um PostgreSQL descartável, sem
   importação ou atualização automática. Use o mesmo ambiente e acervo nas
   duas medições. O fixture cria 180.000 decisões, 30.000 precedentes e 90.000
   documentos de doutrina, incluindo documentos inativos, datas nulas e
   termos com frequências diferentes.
2. A partir da raiz do repositório, use o PowerShell 7 para popular o banco e
   registrar a linha de base. `WIKILAW_BENCH_DSN` aponta para o banco descartável.

   ```powershell
   psql $env:WIKILAW_BENCH_DSN -X -f backend/benchmarks/search-performance/seed.sql
   $credencial = Get-Credential
   ./backend/benchmarks/search-performance/benchmark.ps1 -BaseUrl http://localhost:8080 -Credential $credencial -OutputPath baseline.json -Warmup 10 -Samples 30
   psql $env:WIKILAW_BENCH_DSN -X -f backend/benchmarks/search-performance/plans.sql
   ```

3. Suba a versão otimizada para aplicar a V17, atualize as estatísticas das
   tabelas e repita exatamente as mesmas consultas.

   ```powershell
   psql $env:WIKILAW_BENCH_DSN -X -c 'ANALYZE decisao_judicial; ANALYZE documento_doutrinario;'
   ./backend/benchmarks/search-performance/benchmark.ps1 -BaseUrl http://localhost:8080 -Credential $credencial -OutputPath otimizado.json -BaselinePath baseline.json -Warmup 10 -Samples 30
   psql $env:WIKILAW_BENCH_DSN -X -f backend/benchmarks/search-performance/plans.sql
   ```

O benchmark usa a API autenticada e mede tempo HTTP até receber o corpo. O
SHA-256 é calculado sobre o corpo completo de cada resposta, incluindo totais,
ordem e campos dos itens paginados. O script falha se uma resposta divergir
ou se ultrapassar o p95 informado por `-MaxP95Ms`. A história fornecida não
informa um valor numérico para esse limite.

A V17 cria os índices em uma transação e bloqueia escritas nas tabelas afetadas
durante a criação. O tempo de aplicação depende do tamanho do acervo.

Na integração com a sprint, aplique primeiro a V16 da SCRUM-302. A migration
de índices foi numerada como V17 para respeitar essa ordem no Flyway.

## Resultado medido

PostgreSQL 18.6 em Windows, Intel Core i5-13420H, Java 25 e o mesmo processo do
backend antes e depois da V17. Foram 300.000 documentos sintéticos, 10 rodadas
de aquecimento e 30 amostras por consulta em cada fase, com uma requisição por
vez. Os 11 índices novos somaram 112 MB nesse acervo.

| Consulta | Total | p50 antes → depois (ms) | p95 antes → depois (ms) |
| --- | ---: | ---: | ---: |
| Decisões, busca seletiva | 1.798 | 282,91 → 18,41 | 355,38 → 21,40 |
| Decisões, busca ampla, segunda página | 5.360 | 278,55 → 24,42 | 349,21 → 27,42 |
| Decisões, termo e recorte | 1.277 | 104,22 → 19,77 | 261,49 → 28,05 |
| Decisões, recorte sem termo | 39.504 | 82,03 → 21,33 | 175,34 → 28,85 |
| Precedentes | 155 | 8,28 → 7,65 | 10,78 → 10,10 |
| Doutrina | 435 | 127,11 → 60,31 | 190,15 → 64,80 |
| Sem resultados | 0 | 84,39 → 4,94 | 131,28 → 6,23 |

As sete respostas HTTP foram idênticas por SHA-256. A variação em precedentes
serve como referência, pois a V17 não cria índices nessa tabela.

No `EXPLAIN (ANALYZE, BUFFERS)`, a consulta textual de jurisprudência passou
de varredura paralela para `BitmapOr` (196,71 → 16,32 ms). A de doutrina fez a
mesma transição (146,37 → 1,57 ms). Com fonte, tribunal e período sem termo,
o PostgreSQL passou a percorrer o índice na ordem da página (54,09 → 0,43 ms).
Esses tempos referem-se aos planos SQL isolados e não incluem a API ou a
contagem de paginação.
