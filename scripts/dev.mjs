import { spawn } from 'node:child_process'
import { ROOT } from '../server/config.mjs'
const processes = [
  spawn(process.execPath, ['--watch', 'server/index.mjs'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, CLY_DEV: '1' } }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { cwd: ROOT, stdio: 'inherit' }),
]
let stopping = false
function stop() { if (stopping) return; stopping = true; for (const child of processes) child.kill(); }
for (const child of processes) child.once('exit', code => { stop(); process.exitCode = code || 0 })
process.once('SIGINT', stop); process.once('SIGTERM', stop)
