import { expect, test } from '@playwright/test'
import { abrirFrontend } from './helpers/test-helper'

// Falha proposital (SCRUM-305): prova que o Playwright bloqueia o merge. Será revertida.
test('falha proposital da SCRUM-305 para validar os checks obrigatórios', async ({ page }) => {
  await abrirFrontend(page)
  await expect(page.getByRole('heading', { name: 'Título que não existe' })).toBeVisible({ timeout: 2000 })
})
