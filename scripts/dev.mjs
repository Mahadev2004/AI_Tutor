import { spawn } from 'node:child_process'
import { ROOT } from '../server/config.mjs'
const viteArgs = process.argv.slice(2)
// The managed visual preview never consumes the user's Gemini quota or
// touches their local test history. Ordinary npm run dev keeps its settings.
const preview = process.env.SITES_MANAGED_LINUX_CONTAINER === '1' && viteArgs.includes('4173')
const previewEnv = preview ? { CLY_UI_PREVIEW: '1', CLY_PROVIDER: 'mock', CLY_MODE: 'demo', GEMINI_API_KEY: '', CLY_DB_PATH: 'runtime/cly-ui-preview.sqlite', CLY_HOST: '127.0.0.1', CLY_PORT: '8787', CLY_PUBLIC_ORIGIN: 'http://localhost:8787' } : {}
const processes = [
  spawn(process.execPath, ['--watch', 'server/index.mjs'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, CLY_DEV: '1', ...previewEnv } }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...viteArgs], { cwd: ROOT, stdio: 'inherit' }),
]
let stopping = false
function stop() { if (stopping) return; stopping = true; for (const child of processes) child.kill(); }
for (const child of processes) child.once('exit', code => { stop(); process.exitCode = code || 0 })
process.once('SIGINT', stop); process.once('SIGTERM', stop)
