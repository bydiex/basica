import { defineConfig } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Cada tamanho de tela tem o seu servidor, com um banco novo. Rode depois de `npm run build`.
const server = (port: number) => ({
  command: 'node dist/server/index.js', url: `http://localhost:${port}/api/health`, reuseExistingServer: false,
  env: { NODE_ENV: 'production', PORT: String(port), PUBLIC_URL: `http://localhost:${port}`, SETUP_CODE: 'teste', DATA_DIR: mkdtempSync(join(tmpdir(), 'basica-e2e-')) },
})

export default defineConfig({
  testDir: 'tests/e2e', timeout: 90_000, retries: 0, workers: 2, fullyParallel: false, reporter: 'list',
  use: { locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', trace: 'retain-on-failure', screenshot: 'only-on-failure', actionTimeout: 10_000 },
  webServer: [server(8791), server(8792)],
  projects: [
    { name: 'computador', use: { baseURL: 'http://localhost:8791', viewport: { width: 1280, height: 820 } } },
    { name: 'celular', use: { baseURL: 'http://localhost:8792', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, browserName: 'chromium' } },
  ],
})
