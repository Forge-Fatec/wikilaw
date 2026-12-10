import { expect, test } from '@playwright/test'
import { abrirFrontend } from './helpers/test-helper'

// Falha proposital (SCRUM-304): prova que o Playwright reprova o pipeline. Será revertida.
test('falha proposital da SCRUM-304 para validar o CI', async ({ page }) => {
  await abrirFrontend(page)
  await expect(page.getByRole('heading', { name: 'Título que não existe' })).toBeVisible({ timeout: 2000 })
})
