import type { Settings } from '../../shared/types'
import type { DB } from '../db/client'

export const defaultSettings: Settings = { storeName: 'Básica', defaultCommissionBp: 3000, defaultDueDays: 30, defaultMinStock: 2 }

export function readSettings(db: DB): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const saved = Object.fromEntries(rows.filter((r) => r.key in defaultSettings).map((r) => [r.key, JSON.parse(r.value)]))
  return { ...defaultSettings, ...saved }
}
export function saveSettings(db: DB, patch: Partial<Settings>) {
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) put.run(k, JSON.stringify(v))
}
