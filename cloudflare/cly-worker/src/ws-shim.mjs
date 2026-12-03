import { EventEmitter } from 'node:events'
import { Buffer } from 'node:buffer'

/**
 * A small `ws`-compatible wrapper around Workers WebSockets. The build aliases the `ws` package
 * to this file, so server/live.mjs runs unchanged on Cloudflare. It covers only what Cly uses:
 * readyState, bufferedAmount, send, close, terminate and the open/message/close/error/
 * unexpected-response events.
 */
const CONNECTING = 0
const OPEN = 1
const CLOSING = 2
const CLOSED = 3
const DEFAULT_MAX_PAYLOAD = 49152

function maxPayloadOf(value) { return Number.isSafeInteger(value) && value > 0 ? value : DEFAULT_MAX_PAYLOAD }

/** Close codes an application may send, and a reason that fits the 123-byte limit. */
function safeClose(code = 1000, reason = '') {
  const allowed = Number.isInteger(code) && code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)
  let text = typeof reason === 'string' ? reason : ''
  while (Buffer.byteLength(text, 'utf8') > 123) text = text.slice(0, -1)
  return [allowed ? code : 1000, text]
}

export class WorkerWebSocket extends EventEmitter {
  static CONNECTING = CONNECTING
  static OPEN = OPEN
  static CLOSING = CLOSING
  static CLOSED = CLOSED

  constructor({ maxPayload = DEFAULT_MAX_PAYLOAD } = {}) {
    super()
    this.maxPayload = maxPayloadOf(maxPayload)
    this._socket = null
    this._state = CONNECTING
    this._listeners = null
    this._controller = null
    this._handshakeTimer = null
    // An unhandled 'error' event would throw; live.mjs adds its own listener.
    this.on('error', () => {})
  }

  get readyState() { return this._state }
  get bufferedAmount() {
    const value = this._socket?.bufferedAmount
    return Number.isFinite(value) && value >= 0 ? value : 0
  }

  _bind(socket, { accept = false } = {}) {
    this._socket = socket
    socket.binaryType = 'arraybuffer'
    const onMessage = event => {
      if (this._state !== OPEN) return
      const data = event.data
      let payload; let isBinary
      if (typeof data === 'string') { payload = data; isBinary = false }
      else if (data instanceof ArrayBuffer) { payload = Buffer.from(data); isBinary = true }
      else if (ArrayBuffer.isView(data)) { payload = Buffer.from(data.buffer, data.byteOffset, data.byteLength); isBinary = true }
      else { this.close(1003, 'Unsupported voice message'); return }
      if (Buffer.byteLength(payload) > this.maxPayload) this.close(1009, 'Voice message is too large')
      else this.emit('message', payload, isBinary)
    }
    const onClose = event => this._finishClose(event.code ?? 1006, typeof event.reason === 'string' ? event.reason : '')
    const onError = () => this._fail('Voice connection failed.')
    this._listeners = { message: onMessage, close: onClose, error: onError }
    for (const [name, listener] of Object.entries(this._listeners)) socket.addEventListener(name, listener)
    if (accept) socket.accept()
    this._state = OPEN
  }

  _finishClose(code = 1006, reason = '') {
    if (this._state === CLOSED) return
    this._state = CLOSED
    clearTimeout(this._handshakeTimer)
    this._handshakeTimer = null
    if (this._socket && this._listeners) for (const [name, listener] of Object.entries(this._listeners)) this._socket.removeEventListener(name, listener)
    this._listeners = null
    this.emit('close', code, reason)
  }

  _fail(message) {
    if (this._state === CLOSED) return
    this.emit('error', new Error(message))
    this.terminate()
  }

  send(data) {
    if (this._state !== OPEN || !this._socket) throw new Error('The voice connection is not open.')
    try { this._socket.send(data) } catch { throw new Error('The voice message could not be sent.') }
  }

  close(code = 1000, reason = '') {
    if (this._state === CLOSED || this._state === CLOSING) return
    const connecting = this._state === CONNECTING
    this._state = CLOSING
    clearTimeout(this._handshakeTimer)
    this._handshakeTimer = null
    this._controller?.abort()
    const [safeCode, safeReason] = safeClose(code, reason)
    if (!this._socket || connecting) { this._finishClose(safeCode, safeReason); return }
    try { this._socket.close(safeCode, safeReason) } catch { this._finishClose(1006, '') }
  }

  terminate() {
    if (this._state === CLOSED) return
    this._controller?.abort()
    try { this._socket?.close(1011, 'Voice connection ended') } catch {}
    this._finishClose(1006, '')
  }
}

/** Wraps the server side of a WebSocketPair that has already been accepted. */
export function acceptClientSocket(socket, { maxPayload = DEFAULT_MAX_PAYLOAD } = {}) {
  const client = new WorkerWebSocket({ maxPayload })
  client._bind(socket)
  return client
}

/**
 * Opens an outgoing WebSocket the Workers way: an HTTPS fetch with `Upgrade: websocket`.
 * `fetcher` lets the Gemini connection go through the region relay (env.GEMINI_EGRESS).
 */
export function connectUpstream(url, { maxPayload = DEFAULT_MAX_PAYLOAD, handshakeTimeout = 15000, fetcher } = {}) {
  const socket = new WorkerWebSocket({ maxPayload })
  socket._controller = new AbortController()
  socket._handshakeTimer = setTimeout(() => {
    if (socket.readyState === CONNECTING) socket._fail('The voice connection timed out.')
  }, Number.isFinite(handshakeTimeout) ? Math.max(1, Math.min(60000, handshakeTimeout)) : 15000)
  socket.connectionPromise = Promise.resolve().then(async () => {
    if (socket.readyState !== CONNECTING) return
    const target = new URL(url)
    if (target.protocol !== 'wss:') throw new Error('Secure voice connection required.')
    target.protocol = 'https:'
    const init = { headers: { Upgrade: 'websocket' }, signal: socket._controller.signal, redirect: 'manual' }
    const response = await (fetcher ? fetcher.fetch(new Request(target, init)) : fetch(target, init))
    if (socket.readyState !== CONNECTING) {
      // Closed while connecting: release whatever the provider returned.
      if (response.webSocket) { try { response.webSocket.accept(); response.webSocket.close(1000, 'Voice session ended') } catch {} }
      else { try { await response.body?.cancel() } catch {} }
      return
    }
    clearTimeout(socket._handshakeTimer)
    socket._handshakeTimer = null
    socket._controller = null
    if (response.status !== 101 || !response.webSocket) {
      try { await response.body?.cancel() } catch {}
      socket.emit('unexpected-response', null, { statusCode: response.status, resume() {} })
      socket._finishClose(1006, '')
      return
    }
    socket._bind(response.webSocket, { accept: true })
    socket.emit('open')
  }).catch(() => {
    if (socket.readyState === CONNECTING || socket.readyState === OPEN) socket._fail('The voice connection could not be established.')
  })
  return socket
}

/** `import WebSocket from 'ws'` resolves here in the Worker build. */
export default WorkerWebSocket
export { WorkerWebSocket as WebSocket }
