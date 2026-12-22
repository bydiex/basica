import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  root: at('./web'),
  plugins: [react()],
  resolve: { alias: { '@shared': at('./shared'), '@': at('./web/src') } },
  build: { outDir: at('./dist/web'), emptyOutDir: true },
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:8787' } },
})
