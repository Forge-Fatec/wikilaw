import { expect, test, type Page } from '@playwright/test'
import { abrirEPesquisar, abrirFiltros, pesquisar } from './helpers/test-helper'

const EMPTY_RESPONSE = {
  itens: [],
  pagina: 0,
  tamanho: 100,
  total: 0,
  totalPaginas: 0,
}

function printStep(cenario: string, etapa: string): void {
  console.info(`[dashboard][${cenario}] ${etapa}`)
}

function item(id: number, categoria: string, tribunal: string) {
  return {
    id,
    fonte: 'TJDFT',
    categoria,
    titulo: `Documento ${id}`,
    tipoDocumento: null,
    numeroProcessoOuTema: null,
    autoresOuRelator: null,
    resumoOuEmenta: null,
    decisao: null,
    tribunal,
    orgaoJulgador: null,
    dataJulgamento: null,
    dataPublicacao: `2024-01-${String(id).padStart(2, '0')}`,
    dataOriginal: null,
    urlOriginal: null,
    idRegistroBruto: null,
  }
}

const DECISOES = [
  item(1, 'decisoes', 'TJSP'),
  item(2, 'decisoes', 'TJRJ'),
]

function dashboard(
  totalDecisoes: number,
  classificadas: number,
  favoraveis: number,
  aderencia: number | null,
) {
  return {
    indicadores: { totalDecisoes, classificadas, favoraveis, aderencia },
    distribuicaoMerito: [
      { categoria: 'Provido', quantidade: favoraveis },
      { categoria: 'Parcialmente provido', quantidade: 0 },
      { categoria: 'Desprovido', quantidade: classificadas - favoraveis },
      { categoria: 'Não identificado', quantidade: totalDecisoes - classificadas },
    ],
    distribuicaoCamaraTurma: totalDecisoes
      ? [{ categoria: '1ª Turma Cível', quantidade: totalDecisoes }]
      : [],
  }
}

// O back responde por recorte; o mock devolve números diferentes por tribunal
// para provar que a tela repassa os filtros e exibe o que o back calculou.
const POR_TRIBUNAL: Record<string, ReturnType<typeof dashboard>> = {
  '': dashboard(6, 4, 2, 50),
  TJRJ: dashboard(2, 2, 0, 0),
  TJSP: dashboard(4, 2, 2, 100),
}

async function mockarApi(page: Page) {
  const consultas: URLSearchParams[] = []

  await page.route('**/api/documentos/**', async (route) => {
    const itens = route.request().url().includes('/decisoes') ? DECISOES : []
    await route.fulfill({
      json: { ...EMPTY_RESPONSE, itens, total: itens.length, totalPaginas: 1 },
    })
  })
  await page.route('**/api/dashboard*', async (route) => {
    const params = new URL(route.request().url()).searchParams
    consultas.push(params)
    await route.fulfill({ json: POR_TRIBUNAL[params.get('tribunal') ?? ''] })
  })

  return consultas
}

function indicador(page: Page, rotulo: string) {
  return page
    .getByRole('region', { name: 'Indicadores da pesquisa' })
    .locator('.indicador')
    .filter({ hasText: rotulo })
}

function valor(page: Page, rotulo: string) {
  return indicador(page, rotulo).locator('.indicador-valor')
}

// O painel de filtros começa fechado.

function grafico(page: Page, titulo: string) {
  return page.locator('.chart-container').filter({ hasText: titulo })
}

test.describe('dashboard integrado à pesquisa ativa', () => {
  test('exibe os indicadores e gráficos calculados pelo back', async ({ page }) => {
    const cenario = 'pesquisa inicial'

    printStep(cenario, 'Configurando mock da API')
    await mockarApi(page)

    printStep(cenario, 'Abrindo o frontend e pesquisando')
    await abrirEPesquisar(page)

    printStep(cenario, 'Validando os indicadores')
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('50%')
    await expect(indicador(page, 'ADERÊNCIA')).toContainText(
      '2 de 4 decisões favoráveis ao recurso',
    )
    await expect(valor(page, 'DECISÕES ANALISADAS')).toHaveText('6')
    await expect(indicador(page, 'DECISÕES ANALISADAS')).toContainText(
      '4 com resultado identificado',
    )

    printStep(cenario, 'Validando os gráficos')
    await expect(grafico(page, 'Resultado dos recursos')).toContainText('Desprovido')
    await expect(grafico(page, 'Decisões por órgão julgador')).toContainText(
      '1ª Turma Cível',
    )
  })

  test('envia o termo pesquisado ao dashboard', async ({ page }) => {
    const cenario = 'pesquisa por termo'

    printStep(cenario, 'Configurando mock da API')
    const consultas = await mockarApi(page)

    printStep(cenario, 'Pesquisando')
    await abrirEPesquisar(page, 'outro caso')
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('50%')
    await pesquisar(page, 'dano moral')

    printStep(cenario, 'Validando a consulta enviada')
    await expect
      .poll(() => consultas.at(-1)?.get('termo'))
      .toBe('dano moral')
  })

  test('recalcula o dashboard ao aplicar filtros', async ({ page }) => {
    const cenario = 'filtro por tribunal'

    printStep(cenario, 'Configurando mock da API')
    const consultas = await mockarApi(page)

    printStep(cenario, 'Abrindo o frontend e pesquisando')
    await abrirEPesquisar(page)
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('50%')

    printStep(cenario, 'Filtrando por TJRJ')
    await abrirFiltros(page)
    await page.locator('#filtro-tribunal').selectOption('TJRJ')
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('0%')
    await expect(valor(page, 'DECISÕES ANALISADAS')).toHaveText('2')

    printStep(cenario, 'Filtrando por TJSP e período')
    await page.locator('#filtro-tribunal').selectOption('TJSP')
    await page.locator('.date-input').first().fill('2024-01-01')
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('100%')
    await expect(valor(page, 'DECISÕES ANALISADAS')).toHaveText('4')
    await expect
      .poll(() => consultas.at(-1)?.toString())
      .toBe('termo=dano+moral&tribunal=TJSP&dataDe=2024-01-01')
  })

  test('indica ausência de decisões sem consultar o back', async ({ page }) => {
    const cenario = 'sem jurisprudência'

    printStep(cenario, 'Configurando mock da API')
    const consultas = await mockarApi(page)

    printStep(cenario, 'Abrindo o frontend e pesquisando')
    await abrirEPesquisar(page)
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('50%')
    const consultasAntes = consultas.length

    printStep(cenario, 'Removendo jurisprudência dos filtros')
    await abrirFiltros(page)
    await page.getByLabel('Jurisprudência').uncheck()

    printStep(cenario, 'Validando o dashboard vazio')
    await expect(page.getByRole('region', { name: 'Indicadores da pesquisa' }).getByRole('status'))
      .toHaveText('Ative o filtro Jurisprudência para ver as decisões analisadas.')
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('—')
    await expect(indicador(page, 'ADERÊNCIA')).toContainText(
      'Nenhuma decisão com resultado identificado',
    )
    await expect(valor(page, 'DECISÕES ANALISADAS')).toHaveText('0')
    await expect(grafico(page, 'Resultado dos recursos')).toContainText(
      'Nenhuma decisão na pesquisa atual.',
    )
    expect(consultas.length).toBe(consultasAntes)
  })

  test('mostra carregamento até a API confirmar que o recorte está vazio', async ({ page }) => {
    await mockarApi(page)
    const resposta = Promise.withResolvers<void>()
    await page.route('**/api/dashboard*', async (route) => {
      await resposta.promise
      await route.fulfill({ json: dashboard(0, 0, 0, null) })
    })

    await abrirEPesquisar(page)
    const indicadores = page.getByRole('region', { name: 'Indicadores da pesquisa' })
    const merito = grafico(page, 'Resultado dos recursos')

    try {
      await expect(indicadores.getByRole('status')).toHaveText('Carregando indicadores...')
      await expect(merito).toContainText('Carregando gráfico...')
      await expect(indicadores.locator('.indicador-valor')).toHaveCount(0)
    } finally {
      resposta.resolve()
    }

    await expect(indicadores.getByRole('status')).toHaveText('Nenhuma decisão encontrada para os filtros atuais.')
    await expect(valor(page, 'DECISÕES ANALISADAS')).toHaveText('0')
    await expect(merito).toContainText('Nenhuma decisão na pesquisa atual.')
  })

  test('mostra erro e permite recarregar o dashboard sem refazer a pesquisa', async ({ page }) => {
    await mockarApi(page)
    const consultas: string[] = []
    await page.route('**/api/dashboard*', (route) => {
      consultas.push(route.request().url())
      return consultas.length === 1
        ? route.fulfill({ status: 500 })
        : route.fulfill({ json: POR_TRIBUNAL[''] })
    })

    await abrirEPesquisar(page)
    const indicadores = page.getByRole('region', { name: 'Indicadores da pesquisa' })

    await expect(indicadores.getByRole('alert')).toHaveText(
      'Não foi possível carregar o dashboard da pesquisa.',
    )
    await expect(indicadores.locator('.indicador-valor')).toHaveCount(0)
    await expect(grafico(page, 'Resultado dos recursos')).toContainText('Gráfico indisponível.')
    await expect(page.getByText('2 documentos encontrados')).toBeVisible()

    await indicadores.getByRole('button', { name: 'Tentar novamente' }).click()
    await expect(indicadores.getByRole('alert')).toHaveCount(0)
    await expect(valor(page, 'ADERÊNCIA')).toHaveText('50%')
    await expect(grafico(page, 'Resultado dos recursos')).toContainText('Provido')
    expect(consultas).toEqual([consultas[0], consultas[0]])
  })

    test('exibe o panorama geral do tribunal selecionado, sem o termo', async ({ page }) => {
    const cenario = 'panorama do tribunal'

    printStep(cenario, 'Configurando mock da API')
    const consultas = await mockarApi(page)

    printStep(cenario, 'Abrindo o frontend e alternando para o panorama')
    await abrirEPesquisar(page)
    await page.getByRole('button', { name: 'Panorama do tribunal' }).click()
    const panorama = page.getByRole('region', { name: 'Panorama geral do tribunal' })
    await expect(panorama).toContainText('Selecione um tribunal nos filtros')

    printStep(cenario, 'Pesquisando e filtrando por TJSP')
    await pesquisar(page, 'dano moral')
    await abrirFiltros(page)
    await page.locator('#filtro-tribunal').selectOption('TJSP')

    printStep(cenario, 'Validando o panorama exibido')
    await expect(panorama.getByRole('heading', { name: 'TJSP' })).toBeVisible()
    const indicadoresTribunal = panorama.getByRole('region', { name: 'Indicadores do tribunal' })
    await expect(
      indicadoresTribunal.locator('.indicador').filter({ hasText: 'ADERÊNCIA' }).locator('.indicador-valor'),
    ).toHaveText('100%')
    await expect(panorama).toContainText('Desprovido')

    printStep(cenario, 'Validando que o panorama não envia o termo')
    expect(consultas.some((c) => c.toString() === 'tribunal=TJSP')).toBe(true)
  })
})
