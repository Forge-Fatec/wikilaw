import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Testes de componentes e hooks (Vitest). Os testes de ponta a ponta continuam no Playwright, em tests/.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
