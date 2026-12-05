import { expect, test, type Page, type Request } from '@playwright/test'
import { abrirEPesquisar, abrirFiltros } from './helpers/test-helper'

// SCRUM-321: o dashboard só consulta o back quando o recorte muda de verdade.

const DASHBOARD = {
  indicadores: { totalDecisoes: 2, classificadas: 2, favoraveis: 1, aderencia: 50 },
  distribuicaoMerito: [
    { categoria: 'Provido', quantidade: 1 },
    { categoria: 'Parcialmente provido', quantidade: 0 },
    { categoria: 'Desprovido', quantidade: 1 },
    { categoria: 'Não identificado', quantidade: 0 },
  ],
  distribuicaoCamaraTurma: [{ categoria: '1ª Turma Cível', quantidade: 2 }],
  distribuicaoTribunal: [{ categoria: 'TJDFT', quantidade: 2 }],
  evolucaoAnual: [{ categoria: '2024', quantidade: 2 }],
}

const DECISOES = [1, 2].map((id) => ({
  id,
  fonte: 'TJDFT',
  categoria: 'decisoes',
  titulo: `Documento ${id}`,
  tribunal: 'TJDFT',
  orgaoJulgador: '1ª Turma Cível',
  resultado: id === 1 ? 'Provido' : 'Desprovido',
  dataJulgamento: '2024-03-01',
  dataPublicacao: '2024-03-02',
}))

interface Opcoes {
  // Consultas com este dataDe ficam sem resposta, como um back lento.
  pendenteEm?: string
}

async function mockarApi(page: Page, { pendenteEm }: Opcoes = {}) {
  const consultas: URLSearchParams[] = []
  await page.route('**/api/documentos/**', async (route) => {
    const decisoes = new URL(route.request().url()).pathname.endsWith('/decisoes')
    const itens = decisoes ? DECISOES : []
    await route.fulfill({
      json: { itens, pagina: 0, tamanho: 100, total: itens.length, totalPaginas: 1 },
    })
  })
  await page.route('**/api/dashboard?*', async (route) => {
    const params = new URL(route.request().url()).searchParams
    consultas.push(params)
    if (pendenteEm && params.get('dataDe') === pendenteEm) return
    await route.fulfill({ json: DASHBOARD })
  })
  return consultas
}

function indicadorDecisoes(page: Page) {
  return page
    .getByRole('region', { name: 'Indicadores da pesquisa' })
    .locator('.indicador-valor')
    .last()
}

const campoDataDe = (page: Page) => page.locator('#filtro-data-de')

test.describe('SCRUM-321: menos consultas repetidas ao dashboard', () => {
  test('mudanças seguidas no filtro geram uma consulta só, a do último valor', async ({ page }) => {
    const consultas = await mockarApi(page)
    await abrirEPesquisar(page)
    await expect(indicadorDecisoes(page)).toHaveText('2')
    await abrirFiltros(page)
    const antes = consultas.length

    // Como alguém ajustando o ano: três valores em sequência rápida.
    await campoDataDe(page).fill('2020-01-01')
    await campoDataDe(page).fill('2021-01-01')
    await campoDataDe(page).fill('2022-01-01')

    await expect.poll(() => consultas.length).toBe(antes + 1)
    expect(consultas.at(-1)?.get('dataDe')).toBe('2022-01-01')
    // Depois de assentar, nenhuma consulta atrasada dos valores intermediários.
    await page.waitForTimeout(600)
    expect(consultas.slice(antes).map((params) => params.get('dataDe'))).toEqual(['2022-01-01'])
  })

  test('voltar a um recorte já consultado usa a resposta guardada', async ({ page }) => {
    const consultas = await mockarApi(page)
    await abrirEPesquisar(page)
    await expect(indicadorDecisoes(page)).toHaveText('2')
    await abrirFiltros(page)

    await campoDataDe(page).fill('2023-01-01')
    await expect.poll(() => consultas.at(-1)?.get('dataDe')).toBe('2023-01-01')
    await expect(indicadorDecisoes(page)).toHaveText('2')
    const consultasFeitas = consultas.length

    // Remove a data (volta à pesquisa inicial) e aplica de novo: as duas já foram vistas.
    await campoDataDe(page).fill('')
    await expect(indicadorDecisoes(page)).toHaveText('2')
    await campoDataDe(page).fill('2023-01-01')
    await expect(indicadorDecisoes(page)).toHaveText('2')
    await page.waitForTimeout(600)

    expect(consultas).toHaveLength(consultasFeitas)
  })

  test('trocar o filtro cancela a consulta que ainda não respondeu', async ({ page }) => {
    const consultas = await mockarApi(page, { pendenteEm: '2020-01-01' })
    const canceladas: Request[] = []
    page.on('requestfailed', (request) => {
      if (request.url().includes('/api/dashboard')) canceladas.push(request)
    })
    await abrirEPesquisar(page)
    await expect(indicadorDecisoes(page)).toHaveText('2')
    await abrirFiltros(page)

    await campoDataDe(page).fill('2020-01-01')
    await expect.poll(() => consultas.at(-1)?.get('dataDe')).toBe('2020-01-01')
    await campoDataDe(page).fill('2021-01-01')

    await expect.poll(() => canceladas.length).toBe(1)
    expect(new URL(canceladas[0].url()).searchParams.get('dataDe')).toBe('2020-01-01')
    await expect(indicadorDecisoes(page)).toHaveText('2')
  })
})
