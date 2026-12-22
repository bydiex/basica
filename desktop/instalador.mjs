// Compila o aplicativo e deixa o instalador em desktop/dist/Basica-Instalador.exe: npm run instalador
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = (p) => fileURLToPath(new URL(p, import.meta.url))
const saida = aqui('./src-tauri/target/release/bundle/nsis')
const destino = aqui('./dist/Basica-Instalador.exe')

rmSync(saida, { recursive: true, force: true })
execFileSync(process.execPath, [aqui('./node_modules/@tauri-apps/cli/tauri.js'), 'build', '--bundles', 'nsis'], {
  cwd: aqui('.'), stdio: 'inherit',
})
const instalador = readdirSync(saida).find((f) => f.endsWith('-setup.exe'))
if (!instalador) throw new Error(`Nenhum instalador em ${saida}`)
mkdirSync(aqui('./dist'), { recursive: true })
copyFileSync(join(saida, instalador), destino)
console.log(`${destino} (${(statSync(destino).size / 1024 / 1024).toFixed(1)} MB)`)
