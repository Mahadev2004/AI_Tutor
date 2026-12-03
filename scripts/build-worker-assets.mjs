import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { ROOT } from '../server/config.mjs'

/**
 * Adds what the Cloudflare review Worker serves from its assets on top of the Vite build:
 * the CAT 2025 paper PDF opened from the test page (/papers/...). Run after `vite build`.
 */
const dist = resolve(ROOT, 'dist')
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('Build the frontend first: npm run build')
  process.exit(1)
}
mkdirSync(resolve(dist, 'papers'), { recursive: true })
copyFileSync(resolve(ROOT, 'data/papers/CAT_2025_Slot_I_Full_Paper.pdf'), resolve(dist, 'papers/CAT_2025_Slot_I_Full_Paper.pdf'))
console.log('Worker assets ready in dist/.')
