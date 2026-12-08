import { expect, test, type Page } from '@playwright/test'
import { abrirEPesquisar, abrirFiltros, abrirFrontend, pesquisar } from './helpers/test-helper'

const DOCUMENTOS = [
  { id: 1, titulo: 'Julgado no período', fonte: 'TJDFT', dataJulgamento: '2024-06-15', dataPublicacao: '2025-01-01', resultado: 'Provido' },
  { id: 2, titulo: 'Publicado no período', fonte: 'STJ', dataJulgamento: '2023-12-31', dataPublicacao: '2024-07-01', resultado: 'Desprovido' },
  { id: 3, titulo: 'Sem data de julgamento', fonte: 'TJDFT', dataJulgamento: null, dataPublicacao: '2024-09-01', resultado: 'Desprovido' },
].map((doc) => ({
  ...doc, categoria: 'decisoes', tribunal: doc.fonte, orgaoJulgador: '1ª Turma',
}))

function indicadores(page: Page) {
  return page.getByRole('region', { name: 'Indicadores da pesquisa' }).locator('.indicador-valor')
}

function titulos(page: Page) {
  return page.locator('article.card h3')
}

function pagina<T>(itens: T[]) {
  return { itens, pagina: 0, tamanho: 100, total: itens.length, totalPaginas: Number(itens.length > 0) }
}

function dashboard(decisoes: typeof DOCUMENTOS) {
  const favoraveis = decisoes.filter((doc) => doc.resultado === 'Provido').length
  const total = decisoes.length
  return {
    indicadores: {
      totalDecisoes: total, classificadas: total, favoraveis,
      aderencia: total ? Math.round(favoraveis * 100 / total) : null,
    },
    distribuicaoMerito: [
      { categoria: 'Provido', quantidade: favoraveis },
      { categoria: 'Desprovido', quantidade: total - favoraveis },
    ],
    distribuicaoCamaraTurma: total ? [{ categoria: '1ª Turma', quantidade: total }] : [],
    evolucaoAnual: [
      { categoria: '2024', quantidade: decisoes.filter((doc) => doc.dataJulgamento?.startsWith('2024')).length },
    ],
  }
}

async function filtrarEm2024(page: Page) {
  await abrirFiltros(page)
  await page.locator('#filtro-data-de').fill('2024-01-01')
  await page.locator('#filtro-data-ate').fill('2024-12-31')
}

test.describe('SCRUM-300 — sincronização do dashboard', () => {
  test('filtra jurisprudência pela data de julgamento e restaura o recorte ao limpar', async ({ page }) => {
    await page.route('**/api/documentos/**', (route) => route.fulfill({
      json: pagina(new URL(route.request().url()).pathname.endsWith('/decisoes') ? DOCUMENTOS : []),
    }))
    await page.route('**/api/dashboard?*', (route) => {
      const params = new URL(route.request().url()).searchParams
      const de = params.get('dataDe') ?? ''
      const ate = params.get('dataAte') ?? ''
      const decisoes = DOCUMENTOS.filter(({ dataJulgamento }) => {
        if (!de && !ate) return true
        return dataJulgamento && (!de || dataJulgamento >= de) && (!ate || dataJulgamento <= ate)
      })
      return route.fulfill({ json: dashboard(decisoes) })
    })
    await abrirEPesquisar(page)
    await expect(indicadores(page)).toHaveText(['33%', '3'])

    await filtrarEm2024(page)
    await expect(titulos(page)).toHaveText(['Julgado no período'])
    await expect(indicadores(page)).toHaveText(['100%', '1'])
    await expect(page.getByText('1 documentos encontrados')).toBeVisible()

    await page.getByRole('button', { name: 'Limpar filtros' }).click()
    await expect(titulos(page)).toHaveCount(3)
    await expect(indicadores(page)).toHaveText(['33%', '3'])
  })

  test('remover fontes aplicadas refaz a última consulta e aguarda os resultados', async ({ page }) => {
    const liberar = Promise.withResolvers<void>()
    const consultasDashboard: URLSearchParams[] = []
    await page.route('**/api/documentos/**', async (route) => {
      const url = new URL(route.request().url())
      const fontes = url.searchParams.getAll('fonte')
      if (!fontes.length) await liberar.promise
      const itens = url.pathname.endsWith('/decisoes')
        ? DOCUMENTOS.filter((doc) => !fontes.length || fontes.includes(doc.fonte)) : []
      await route.fulfill({ json: pagina(itens) })
    })
    await page.route('**/api/dashboard?*', (route) => {
      const params = new URL(route.request().url()).searchParams
      consultasDashboard.push(params)
      const fontes = params.getAll('fonte')
      return route.fulfill({ json: dashboard(DOCUMENTOS.filter((doc) => !fontes.length || fontes.includes(doc.fonte))) })
    })
    await abrirFrontend(page)
    await abrirFiltros(page)
    await page.getByRole('checkbox', { name: 'STJ', exact: true }).uncheck()
    await page.getByRole('checkbox', { name: 'BDJUR', exact: true }).uncheck()
    await pesquisar(page)
    await expect(indicadores(page)).toHaveText(['50%', '2'])

    try {
      await page.getByRole('button', { name: 'Remover filtro Fontes: TJDFT' }).click()
      await expect(page.locator('.results-count')).toHaveText('Buscando...')
      await expect(indicadores(page)).toHaveCount(0)
      expect(consultasDashboard.at(-1)?.getAll('fonte')).toEqual(['TJDFT'])
    } finally {
      liberar.resolve()
    }

    await expect(titulos(page)).toHaveCount(3)
    await expect(indicadores(page)).toHaveText(['33%', '3'])
    expect(consultasDashboard.at(-1)?.get('termo')).toBe('dano moral')
    expect(consultasDashboard.at(-1)?.has('fonte')).toBe(false)
  })

  test('envia ao dashboard os IDs do mesmo recorte na busca por similaridade', async ({ page }) => {
    const recortes: number[][] = []
    await page.route('**/api/pesquisas/similaridade/status', (route) => route.fulfill({
      json: { habilitada: true, indexados: DOCUMENTOS.length, pendentes: 0 },
    }))
    await page.route('**/api/pesquisas/semantica', (route) => route.fulfill({
      json: { resultados: DOCUMENTOS.map((documento) => ({
        documento, similaridade: 0.8, percentual: 80,
        trechoRelevante: { secao: 'EMENTA', texto: documento.titulo },
        justificativa: 'Ementa semelhante.',
      })) },
    }))
    await page.route('**/api/dashboard/resultados', (route) => {
      const { idsDecisoes } = route.request().postDataJSON() as { idsDecisoes: number[] }
      recortes.push(idsDecisoes)
      return route.fulfill({ json: dashboard(DOCUMENTOS.filter((doc) => idsDecisoes.includes(doc.id))) })
    })
    await abrirFrontend(page)
    await expect(page.locator('.hero').getByRole('radio', { name: 'Similaridade', exact: true })).toBeChecked()
    await pesquisar(page, 'Pesquisa de dano moral por negativação indevida')
    await expect(indicadores(page)).toHaveText(['33%', '3'])

    await filtrarEm2024(page)
    await expect(titulos(page)).toHaveText(['Julgado no período'])
    await expect(indicadores(page)).toHaveText(['100%', '1'])
    expect(recortes.at(-1)).toEqual([1])
  })

  test('não exibe totais de jurisprudência quando a listagem de decisões falha', async ({ page }) => {
    let consultasDashboard = 0
    await page.route('**/api/documentos/**', (route) => {
      const rota = new URL(route.request().url()).pathname
      if (rota.endsWith('/decisoes')) return route.fulfill({ status: 500 })
      const itens = rota.endsWith('/precedentes')
        ? [{ id: 1, fonte: 'STJ', titulo: 'Precedente disponível' }] : []
      return route.fulfill({ json: pagina(itens) })
    })
    await page.route('**/api/dashboard?*', (route) => {
      consultasDashboard += 1
      return route.fulfill({ json: dashboard(DOCUMENTOS) })
    })

    await abrirEPesquisar(page)
    await expect(titulos(page)).toHaveText(['Precedente disponível'])
    const painel = page.getByRole('region', { name: 'Indicadores da pesquisa' })
    await expect(painel.getByRole('alert'))
      .toHaveText('Não foi possível carregar as decisões da pesquisa para montar o dashboard.')
    await expect(painel.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(0)
    await expect(indicadores(page)).toHaveCount(0)
    expect(consultasDashboard).toBe(0)
  })
})
