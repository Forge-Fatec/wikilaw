# Dashboard da pesquisa

## Visão geral

O dashboard resume as decisões judiciais (jurisprudência) que entram no recorte
da pesquisa ativa. Os cálculos são feitos no backend, a partir do mesmo filtro
usado por `GET /api/documentos/decisoes`, para que os números acompanhem a
busca.

Só jurisprudência entra nas agregações: em precedentes o campo `decisao` traz a
tese firmada, não o resultado do recurso; doutrina não tem decisão.

## Estados do dashboard — SCRUM-299

- **Carregando (SCRUM-311):** indicadores e gráficos informam que a consulta
  está em andamento. Os valores aguardam a resposta do recorte atual.
- **Sem decisões (SCRUM-312):** o painel explica o recorte vazio e mostra zero
  decisões analisadas. A aderência aparece como `—` quando não pode ser calculada.
- **Erro (SCRUM-313):** o painel informa a falha. Se a consulta do dashboard
  falhar, **Tentar novamente** recarrega o mesmo recorte e mantém os resultados
  da pesquisa na tela.

Os cenários são cobertos por `npm run test:e2e -- dashboard.spec.ts` no `frontend`.

## Critérios de aceitação — SCRUM-193

- **CA01 — Indicadores principais:** DADO que a pesquisa possui decisões, QUANDO o
  usuário visualizar o dashboard, ENTÃO verá a aderência (%) e o total de
  decisões analisadas no recorte atual.
- **CA02 — Distribuição do mérito:** DADO que há decisões com resultado
  classificado, QUANDO o usuário visualizar o dashboard, ENTÃO verá um gráfico
  de barras com a quantidade por resultado do recurso: provido, parcialmente
  provido, desprovido e não identificado, conforme os dados disponíveis.
- **CA03 — Distribuição por Câmaras/Turmas:** DADO que há decisões com órgão
  julgador informado, QUANDO o usuário visualizar o dashboard, ENTÃO verá um
  gráfico de barras com a quantidade por Câmara ou Turma.
- **CA04 — Distribuição temporal:** DADO que há decisões julgadas em diferentes
  anos, QUANDO o usuário visualizar o dashboard, ENTÃO verá um gráfico de barras
  com a quantidade de decisões por ano de julgamento. Decisões sem data aparecem
  na categoria `Sem data` quando existirem.
- **CA05 — Pesquisa ativa:** DADO que o usuário pesquisou um termo ou aplicou
  filtros, QUANDO visualizar o dashboard, ENTÃO os indicadores e gráficos
  refletirão o recorte ativo da pesquisa.

## Visualização dos gráficos — SCRUM-298

Os gráficos usam a legenda **Decisões judiciais** para identificar a série.
Os rótulos longos podem quebrar linha, com a categoria completa disponível
no tooltip. O gráfico de resultados usa barras horizontais nos cartões mais
estreitos, e a evolução anual mantém os anos no eixo horizontal, espaçando
as marcas para evitar sobreposição. O tooltip exibe a contagem exata.

## Endpoints

| Endpoint | Retorno |
| --- | --- |
| `GET /api/dashboard` | Resumo completo, com todas as agregações abaixo |
| `GET /api/dashboard/indicadores` | Aderência e totais |
| `GET /api/dashboard/distribuicao-merito` | Decisões por resultado do recurso |
| `GET /api/dashboard/distribuicao-camara-turma` | Decisões por órgão julgador |
| `GET /api/dashboard/distribuicao-tribunal` | Decisões por tribunal |
| `GET /api/dashboard/evolucao-anual` | Decisões por ano de julgamento |

Use o resumo quando a tela exibe várias agregações: ele consulta o banco uma
vez só. Os endpoints separados servem a quem precisa de uma agregação isolada.

## Filtros

Todos os endpoints aceitam os mesmos parâmetros opcionais da busca:

| Parâmetro | Formato | Observação |
| --- | --- | --- |
| `termo` | texto, até 300 caracteres | Mesma busca por palavras-chave da jurisprudência |
| `fonte` | sigla, até 30 caracteres | Não diferencia maiúsculas |
| `tribunal` | sigla, até 20 caracteres | Não diferencia maiúsculas |
| `dataDe` | `AAAA-MM-DD` | Data de julgamento inicial |
| `dataAte` | `AAAA-MM-DD` | Data de julgamento final |

Respostas de erro:

- `dataDe` posterior a `dataAte` retorna `400`;
- data fora do formato ou texto acima do limite retorna `400` com o campo em
  `details`.

Fonte ou tribunal sem cadastro **não** é erro: o recorte fica vazio. A tela monta
essas opções a partir de todas as categorias, então pode oferecer uma fonte que
só tem precedentes (como o STJ).

## Formato das respostas

```json
{
  "indicadores": {
    "totalDecisoes": 49,
    "classificadas": 26,
    "favoraveis": 10,
    "aderencia": 38
  },
  "distribuicaoMerito": [
    { "categoria": "Provido", "quantidade": 3 },
    { "categoria": "Parcialmente provido", "quantidade": 7 },
    { "categoria": "Desprovido", "quantidade": 16 },
    { "categoria": "Não identificado", "quantidade": 23 }
  ],
  "distribuicaoCamaraTurma": [
    { "categoria": "Presidência do Tribunal", "quantidade": 8 },
    { "categoria": "Outros", "quantidade": 16 }
  ],
  "distribuicaoTribunal": [
    { "categoria": "TJDFT", "quantidade": 49 }
  ],
  "evolucaoAnual": [
    { "categoria": "2025", "quantidade": 12 },
    { "categoria": "2026", "quantidade": 37 }
  ]
}
```

Os endpoints separados devolvem só o trecho correspondente: um objeto de
indicadores ou uma lista de `{ categoria, quantidade }`.

## Regras de cálculo

- **Resultado do recurso:** classificado pelo texto da decisão em Provido,
  Parcialmente provido, Desprovido ou Não identificado
  (`ResultadoDecisao`). Expressões negativas são verificadas primeiro, porque
  "desprovido" e "improcedente" contêm "provido" e "procedente".
  A classificação fica gravada na coluna `decisao_judicial.resultado`
  (migration `V16__resultado_decisao`) e é refeita pela entidade sempre que a
  decisão é salva.
- **Aderência:** favoráveis (provido + parcialmente provido) sobre as decisões
  classificadas, de 0 a 100. É `null` quando nenhuma decisão foi classificada.
- **Distribuição de mérito:** sempre as quatro categorias, na mesma ordem,
  inclusive com quantidade zero.
- **Órgão julgador e tribunal:** ordenados por quantidade (decrescente) e nome.
  No máximo 8 categorias; acima disso, as menores são somadas em `Outros`.
  Nome vazio vira `Não informado`, e espaços repetidos são normalizados.
- **Evolução anual:** anos em ordem cronológica; decisões sem data de
  julgamento ficam em `Sem data`, no fim.
- O filtro de período usa a **data de julgamento** tanto no dashboard quanto
  para a jurisprudência da lista, inclusive na busca por similaridade. Decisões
  sem essa data ficam de fora quando há um período. A ordenação por publicação
  da lista continua independente do filtro.

## Sincronização da pesquisa — SCRUM-300

- O painel usa o termo e as fontes da pesquisa carregada. Limpar as fontes
  reaplica a última consulta textual com todas as fontes. Na busca por
  similaridade, reaproveita os candidatos já carregados.
- Os indicadores e a evolução anual refletem todos os filtros ativos sobre
  jurisprudência. Cada gráfico interativo ignora a própria seleção, mantendo
  as opções de filtro visíveis, e respeita a seleção do outro gráfico.
- Enquanto a pesquisa carrega ou o recorte muda, o painel aguarda a resposta
  correspondente. Se a lista de decisões falhar, o painel sinaliza a falha
  mesmo que precedentes ou doutrina ainda possam ser exibidos.

## Exemplos

```powershell
$base = 'http://localhost:8080'
Invoke-RestMethod "$base/api/dashboard?termo=dano%20moral"
Invoke-RestMethod "$base/api/dashboard/distribuicao-tribunal?dataDe=2025-01-01"
Invoke-RestMethod "$base/api/dashboard/evolucao-anual?fonte=TJDFT"
```

## Desempenho — SCRUM-302

### Back-end (SCRUM-320)

O dashboard agrega no banco: uma consulta com `GROUP BY` por resultado, órgão
julgador, tribunal e ano devolve só as contagens, e o Java monta os gráficos a
partir desses grupos. Antes, cada consulta trazia todas as decisões do recorte,
com o texto da decisão, e aplicava as expressões de `ResultadoDecisao` linha
a linha. Para isso o resultado passou a ser gravado em
`decisao_judicial.resultado`:

- a migration Java `V16__resultado_decisao` cria a coluna, classifica as
  decisões existentes em lotes de 1.000 usando o mesmo `ResultadoDecisao` da
  aplicação e depois torna a coluna obrigatória;
- novas decisões e decisões alteradas são classificadas pela entidade
  (`@PrePersist`/`@PreUpdate`), então a coluna não tem setter.

### Front-end (SCRUM-321)

`useDashboard` evita consultas repetidas:

- **Espera de 250 ms** antes de consultar: várias mudanças seguidas no filtro
  geram uma consulta só, a do último valor.
- **Respostas guardadas** por 5 minutos, até 30 recortes: voltar a um recorte
  já visto (tirar e recolocar um filtro, remover um chip) não consulta de novo.
- **Consultas iguais em andamento são compartilhadas** e a consulta que ficou
  para trás é **cancelada** (`AbortController`) quando o recorte muda.

### Medições (SCRUM-322)

Banco local PostgreSQL 16 com 200.000 decisões sintéticas
(`backend/benchmark/dashboard-seed.sql`), `GET /api/dashboard` medido com
`backend/benchmark/dashboard-bench.sh`, mediana de 10 chamadas após uma de
aquecimento. As respostas antes e depois foram comparadas e são idênticas.

| Recorte | Decisões | Antes | Depois |
|---|---:|---:|---:|
| Sem termo (acervo inteiro) | 200.000 | 10.040 ms | 136 ms |
| Termo "consumidor" | 40.000 | 2.687 ms | 515 ms |
| Termo + tribunal TJSP | 8.248 | 565 ms | 143 ms |
| Termo + período 2020–2022 | 10.950 | 748 ms | 174 ms |
| Sem termo + clique em "Provido" | 43.478 | 15.947 ms | 136 ms |

Numa sessão típica de filtros (ajustar as datas de início e fim, tirar e
recolocar cada uma), o front-end fez **12** consultas ao dashboard antes e
**4** depois.

A migration V16 levou 10,4 s para classificar as 200.000 decisões; roda uma vez
só, na subida do back-end. Com termo de busca, o tempo restante vem
principalmente do `lower(campo) LIKE` sobre o texto; índices `pg_trgm` seriam o
próximo passo, fora do escopo desta história.

### Como repetir

```bash
# banco local com as migrations aplicadas (suba o back-end uma vez antes)
psql -h localhost -U wikilaw -d wikilaw -v quantidade=200000 -f backend/benchmark/dashboard-seed.sql
SENHA='senha-do-admin' backend/benchmark/dashboard-bench.sh
# para limpar a massa
psql -h localhost -U wikilaw -d wikilaw -c "delete from decisao_judicial where identificador_externo like 'bench-%'"
```

Não rode o seed em produção nem no banco compartilhado.
