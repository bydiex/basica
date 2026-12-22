// Gera todos os ícones a partir de web/public/icon.svg: npm run icones
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = (p) => fileURLToPath(new URL(p, import.meta.url))
const publico = aqui('../web/public')
const origem = join(publico, 'icon.svg')
const tauri = aqui('./node_modules/@tauri-apps/cli/tauri.js')
const pasta = mkdtempSync(join(tmpdir(), 'basica-icones-'))

const gerar = (svg, destino, tamanhos) =>
  execFileSync(process.execPath, [tauri, 'icon', svg, '-o', join(pasta, destino), ...tamanhos.flatMap((t) => ['--png', String(t)])], { stdio: 'inherit' })

try {
  // Fundo até a borda e desenho um pouco menor: o Android e o iPhone cortam o ícone no formato deles.
  const cheio = readFileSync(origem, 'utf8')
    .replace(' rx="15" fill="#7b2d6b"/>', ' fill="#7b2d6b"/><g transform="translate(3.2 3.2) scale(.9)">')
    .replace('</svg>', '</g></svg>')
  if (!cheio.includes('<g transform')) throw new Error('O desenho de icon.svg mudou: ajuste a versão de fundo cheio.')
  const svgCheio = join(pasta, 'cheio.svg')
  writeFileSync(svgCheio, cheio)

  gerar(origem, 'windows', [])
  gerar(origem, 'web', [192, 512])
  gerar(svgCheio, 'cheio', [180, 512])

  copyFileSync(join(pasta, 'windows/icon.ico'), aqui('./src-tauri/icons/icon.ico'))
  copyFileSync(join(pasta, 'web/192x192.png'), join(publico, 'icon-192.png'))
  copyFileSync(join(pasta, 'web/512x512.png'), join(publico, 'icon-512.png'))
  copyFileSync(join(pasta, 'cheio/512x512.png'), join(publico, 'icon-maskable-512.png'))
  copyFileSync(join(pasta, 'cheio/180x180.png'), join(publico, 'apple-touch-icon.png'))
  copyFileSync(origem, aqui('./ui/icone.svg'))
} finally {
  rmSync(pasta, { recursive: true, force: true })
}
