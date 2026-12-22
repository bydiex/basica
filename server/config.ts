import { join } from 'node:path'

export interface Config {
  production: boolean
  port: number
  dataDir: string
  dbFile: string
  /** endereço público, sem barra no fim */
  publicUrl: string
  google: { clientId: string; clientSecret: string } | null
  /** libera criar a primeira conta; sem ele, ninguém cria a primeira conta em produção */
  setupCode: string | null
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const dataDir = env.DATA_DIR || 'data'
  return {
    production: env.NODE_ENV === 'production',
    port: Number(env.PORT || 8787),
    dataDir,
    dbFile: join(dataDir, 'basica.db'),
    publicUrl: (env.PUBLIC_URL || 'http://localhost:5173').replace(/\/+$/, ''),
    google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } : null,
    setupCode: env.SETUP_CODE || null,
  }
}
