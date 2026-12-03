import { expect, test, type Page } from '@playwright/test'
import { abrirEPesquisar } from './helpers/test-helper'

const ORGAO_JULGADOR = '1ª Câmara Especializada de Direito Público'
const DASHBOARD = {
  indicadores: { totalDecisoes: 1237, classificadas: 1235, favoraveis: 1234, aderencia: 99 },
  distribuicaoMerito: [
    { categoria: 'Provido', quantidade: 1234 },
    { categoria: 'Parcialmente provido', quantidade: 0 },
    { categoria: 'Desprovido', quantidade: 1 },
    { categoria: 'Não identificado', quantidade: 2 },
  ],
  distribuicaoCamaraTurma: [
    { categoria: ORGAO_JULGADOR, quantidade: 1234 },
    { categoria: '2ª Turma Cível', quantidade: 3 },
  ],
  distribuicaoTribunal: [{ categoria: 'TJDFT', quantidade: 1237 }],
  evolucaoAnual: Array.from({ length: 10 }, (_, indice) => ({
    categoria: String(2016 + indice), quantidade: indice === 0 ? 1228 : 1,
  })),
}

async function prepararDashboard(page: Page) {
  await page.route('**/api/documentos/**', (route) => route.fulfill({
    json: { itens: [], pagina: 0, tamanho: 100, total: 0, totalPaginas: 0 },
  }))
  await page.route('**/api/dashboard?*', (route) => route.fulfill({ json: DASHBOARD }))
  await abrirEPesquisar(page)
}

function grafico(page: Page, titulo: string) {
  return page.locator('.chart-container').filter({ has: page.getByRole('heading', { name: titulo }) })
}

test.describe('SCRUM-298 — visualização do dashboard', () => {
  test('identifica a série e apresenta o rótulo completo com a contagem exata', async ({ page }) => {
    await prepararDashboard(page)
    const painel = page.getByRole('complementary', { name: 'Panorama da pesquisa' })
    await expect(painel.locator('.dashboard-chart-legend')).toHaveText(Array(3).fill('Decisões judiciais'))

    const orgaos = grafico(page, 'Decisões por órgão julgador')
    const primeiroRotulo = orgaos.locator(`text[aria-label="${ORGAO_JULGADOR}"]`)
    await expect(primeiroRotulo).toBeVisible()
    await expect.poll(() => primeiroRotulo.locator('tspan').count()).toBeGreaterThan(1)

    await expect(async () => {
      await orgaos.locator('.recharts-bar-rectangle path').first().hover()
      const tooltip = orgaos.locator('.recharts-tooltip-wrapper')
      await expect(tooltip).toBeVisible({ timeout: 1500 })
      await expect(tooltip).toContainText(ORGAO_JULGADOR, { timeout: 1500 })
      await expect(tooltip).toContainText('Decisões judiciais')
      await expect(tooltip).toContainText('1.234')
    }).toPass({ timeout: 15_000 })
  })

  test('adapta a orientação e mantém os gráficos dentro do painel ao redimensionar', async ({ page }) => {
    await prepararDashboard(page)
    const merito = grafico(page, 'Resultado dos recursos')
    const evolucao = grafico(page, 'Evolução Temporal da Tese')
    const graficoMerito = merito.locator('.dashboard-chart')
    await expect(graficoMerito).toHaveAttribute('data-orientacao', 'horizontal')

    for (const width of [900, 750, 360, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.poll(async () => {
        return page.locator('.panorama .chart-container').evaluateAll((cartoes) =>
          cartoes.length === 3 && cartoes.every((cartao) => {
            const painel = cartao.closest('.panorama')!.getBoundingClientRect()
            const area = cartao.getBoundingClientRect()
            const svg = cartao.querySelector('svg.recharts-surface')?.getBoundingClientRect()
            return svg && area.left >= painel.left - 1 && area.right <= painel.right + 1
              && svg.width > 0 && svg.right <= area.right + 1
          }),
        )
      }).toBe(true)
      await expect(evolucao.getByText('2016', { exact: true })).toBeVisible()
      await expect(evolucao.getByText('2025', { exact: true })).toBeVisible()
      if (width === 750) {
        await expect(graficoMerito).toHaveAttribute('data-orientacao', 'vertical')
      }
    }

    await expect(graficoMerito).toHaveAttribute('data-orientacao', 'horizontal')
    await page.setViewportSize({ width: 750, height: 900 })
    await expect(graficoMerito).toHaveAttribute('data-orientacao', 'vertical')
  })
})
