import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  resolve: { alias: { '@shared': at('./shared'), '@': at('./web/src') } },
  test: { include: ['shared/**/*.test.ts', 'server/**/*.test.ts', 'web/src/**/*.test.ts'], maxWorkers: 2, testTimeout: 20_000 },
})
