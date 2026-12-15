import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { dirname, extname, resolve, sep } from 'node:path'
import { WebSocketServer } from 'ws'
import { loadConfig } from './config.mjs'
import { createStore } from './store.mjs'
import { createTutorApi, AppError } from './api.mjs'
import { attachLiveSession } from './live.mjs'

export { AppError, createTutorApi } from './api.mjs'

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' }

async function staticFile(config, req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) throw new AppError(405, 'METHOD_NOT_ALLOWED', 'This method is not supported.')
  let path
  try { path = decodeURIComponent(url.pathname) } catch { throw new AppError(400, 'INVALID_PATH', 'Invalid path.') }
  if (path.includes('\\') || path.includes('\0') || path.split('/').some(p => p.startsWith('.'))) throw new AppError(404, 'NOT_FOUND', 'File not found.')
  const base = resolve(config.root, 'dist')
  const file = resolve(base, path === '/' ? 'index.html' : `.${path}`)
  if (!file.startsWith(base + sep) || !MIME[extname(file)]) throw new AppError(404, 'NOT_FOUND', 'File not found.')
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > 12 * 1024 * 1024) throw new Error()
    res.setHeader('content-type', MIME[extname(file)])
    res.setHeader('cache-control', extname(file) === '.html' ? 'no-store' : 'public, max-age=3600')
    res.writeHead(200)
    return res.end(req.method === 'HEAD' ? undefined : await readFile(file))
  } catch {
    if (path === '/') throw new AppError(503, 'BUILD_REQUIRED', 'Run npm install and npm run build, then restart Cly.')
    throw new AppError(404, 'NOT_FOUND', 'File not found.')
  }
}

/** The local Node service: the tutor API, the built test page and the voice WebSocket. */
export function createApp({ config = loadConfig(), store: suppliedStore, textProvider, liveFactory, learningRoom } = {}) {
  if (!suppliedStore) mkdirSync(dirname(config.databasePath), { recursive: true, mode: 0o700 })
  const store = suppliedStore || createStore(config.databasePath)
  // Voice sessions end after CLY_VOICE_IDLE_SECONDS quiet seconds unless the caller supplies its own factory.
  const live = liveFactory ?? ((client, options) => attachLiveSession(client, { idleMs: config.voiceIdleMs ?? null, ...options }))
  const api = createTutorApi({ config, store, textProvider, liveFactory: live, learningRoom })
  const wss = new WebSocketServer({ noServer: true, maxPayload: 48 * 1024, perMessageDeflate: false })
  const server = http.createServer((req, res) => api.handleRequest(req, res, (req, res, url) => staticFile(config, req, res, url)))
  server.requestTimeout = 125_000
  server.headersTimeout = 15_000
  server.keepAliveTimeout = 5000
  server.on('upgrade', (req, socket, head) => {
    let live
    try {
      live = api.prepareLive(req, () => socket.destroy())
    } catch (error) {
      const status = error instanceof AppError ? error.status : 400
      socket.write(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
      socket.destroy()
      return
    }
    let started = false
    socket.once('close', () => { if (!started) live.release() })
    wss.handleUpgrade(req, socket, head, client => {
      started = true
      try { live.start(client) } catch { client.close(1011, 'Voice could not start.') }
    })
  })

  return {
    server, store, config,
    async close() {
      await api.close()
      for (const socket of wss.clients) socket.terminate()
      await new Promise(resolve => { if (!server.listening) return resolve(); server.close(resolve); server.closeAllConnections() })
      wss.close()
      if (!suppliedStore) store.close()
    },
  }
}
