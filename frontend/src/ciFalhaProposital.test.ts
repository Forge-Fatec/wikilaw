import { describe, expect, it } from 'vitest'

// Falha proposital (SCRUM-305): prova que o Vitest roda no CI e bloqueia o merge. Será revertida.
describe('falha proposital da SCRUM-305', () => {
  it('reprova o teste unitário do frontend', () => {
    expect(1 + 2).toBe(2)
  })
})
