import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { secureHeaders } from 'hono/secure-headers'
import { readFileSync } from 'node:fs'
import { RuleError } from '../shared/rules'
import { authRoutes } from './auth/routes'
import { requireUser } from './auth/session'
import type { Config } from './config'
import type { DB } from './db/client'
import { ApiError, type AppEnv } from './lib/http'
import { catalogRoutes } from './modules/catalog'
import { consignmentRoutes } from './modules/consignment'
import { homeRoutes } from './modules/home'
import { peopleRoutes } from './modules/people'
import { photoRoutes } from './modules/photos'
import { reportRoutes } from './modules/reports'
import { salesRoutes } from './modules/sales'
import { settingsRoutes } from './modules/settings'
import { teamRoutes } from './modules/team'

export function createApp(db: DB, config: Config, webDir?: string) {
  const app = new Hono<AppEnv>()

  app.use('*', async (c, next) => { c.set('db', db); c.set('config', config); await next() })
  app.use('*', secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com'], fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"],
    },
    strictTransportSecurity: config.production ? 'max-age=31536000' : false,
    referrerPolicy: 'same-origin', xFrameOptions: 'DENY',
  }))

  // Gravação só vinda do próprio site.
  app.use('/api/*', async (c, next) => {
    if (!['GET', 'HEAD'].includes(c.req.method)) {
      const origin = c.req.header('origin')
      const site = c.req.header('sec-fetch-site')
      if ((origin && origin !== config.publicUrl) || (site && site !== 'same-origin'))
        throw new ApiError(403, 'cross_site', 'Este pedido não veio do aplicativo.')
    }
    await next()
    if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store')
  })
  app.use('/api/*', bodyLimit({ maxSize: 3 * 1024 * 1024, onError: () => { throw new ApiError(413, 'too_big', 'O arquivo é grande demais.') } }))

  app.get('/api/health', (c) => { db.prepare('SELECT 1').get(); return c.json({ ok: true }) })
  app.route('/api/auth', authRoutes)

  const priv = new Hono<AppEnv>()
  priv.use('*', requireUser)
  for (const r of [homeRoutes, catalogRoutes, photoRoutes, peopleRoutes, consignmentRoutes, salesRoutes, reportRoutes, settingsRoutes, teamRoutes])
    priv.route('/', r)
  app.route('/api', priv)
  app.all('/api/*', () => { throw new ApiError(404, 'not_found', 'Endereço não encontrado.') })

  if (webDir) {
    const index = readFileSync(`${webDir}/index.html`, 'utf8')
    app.use('/assets/*', async (c, next) => { await next(); if (c.res.ok) c.header('cache-control', 'public, max-age=31536000, immutable') })
    app.use('*', serveStatic({ root: webDir }))
    app.get('*', (c) => {
      if (/^\/(assets|baixar)\//.test(c.req.path)) return c.text('Não encontrado', 404)
      c.header('cache-control', 'no-cache')
      return c.html(index)
    })
  }

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message, fields: err.fields } }, err.status)
    if (err instanceof RuleError) return c.json({ error: { code: err.code, message: err.message } }, 409)
    console.error(`[erro] ${c.req.method} ${c.req.path}`, err)
    return c.json({ error: { code: 'internal', message: 'Algo deu errado aqui. Tente de novo em instantes.' } }, 500)
  })
  return app
}
