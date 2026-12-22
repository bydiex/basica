import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e', timeout: 60_000, retries: 0, workers: 1, reporter: 'list',
  use: { baseURL: 'http://localhost:8787', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'computador', use: { viewport: { width: 1280, height: 820 } } },
    { name: 'celular', use: { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, browserName: 'chromium' } },
  ],
})
