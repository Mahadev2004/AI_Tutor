import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { loadConfig, VERSION } from '../server/config.mjs'
import { LIVE_ENDPOINT } from '../server/live.mjs'
import { probeVoiceConnection, runVoiceDiagnostic, formatVoiceDiagnostic, parseDiagnosticArgs } from '../scripts/check-voice.mjs'

const TEST_KEY = 'fake-diagnostic-key-never-sent-to-a-network'
const config = loadConfig({ GEMINI_API_KEY: TEST_KEY, CLY_PROVIDER: 'gemini', CLY_VOICE: 'Charon' })

// Pure EventEmitters: no listening socket, actual WebSocket or provider call.
class FakeSocket extends EventEmitter {
  readyState = 0
  sent = []
  terminations = 0
  constructor({ onSend, onClosed, hangClose = false } = {}) {
    super(); this.onSend = onSend; this.onClosed = onClosed; this.hangClose = hangClose
  }
  open() {
    if (this.readyState !== 0) return
    this.readyState = 1
    this.emit('upgrade', { statusCode: 101 })
    this.emit('open')
  }
  send(raw) {
    const value = JSON.parse(raw)
    this.sent.push(value)
    this.onSend?.(this, value)
  }
  message(frame) { this.emit('message', Buffer.from(JSON.stringify(frame)), false) }
  close(code = 1000) {
    if (this.readyState === 3) return
    this.readyState = 2
    if (!this.hangClose) queueMicrotask(() => this.end(code))
  }
  end(code, reason = Buffer.alloc(0)) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.onClosed?.()
    this.emit('close', code, reason)
  }
  terminate() { this.terminations++; this.end(1006) }
}

function simulated({ onSend = socket => socket.message({ setupComplete: {} }), onCreate, hangClose = false } = {}) {
  const sockets = [], calls = []
  let active = 0, peak = 0
  const upstreamFactory = (url, options) => {
    calls.push({ url, options }); active++; peak = Math.max(peak, active)
    const socket = new FakeSocket({ onSend, hangClose, onClosed: () => { active-- } })
    sockets.push(socket)
    queueMicrotask(() => onCreate ? onCreate(socket) : socket.open())
    return socket
  }
  return { sockets, calls, upstreamFactory, get peak() { return peak }, get active() { return active } }
}

test('configuration-only diagnostics never connect and comparison requires explicit connection opt-in', async () => {
  let calls = 0
  const report = await runVoiceDiagnostic(config, { upstreamFactory() { calls++; throw new Error('Must not connect') } })
  assert.equal(calls, 0)
  assert.equal(report.version, VERSION)
  assert.equal(report.connectionRequested, false)
  assert.equal(report.keyConfigured, true)
  assert.deepEqual(report.probes, [])
  assert.ok(formatVoiceDiagnostic(report).includes('No provider connection was requested'))
  assert.ok(!JSON.stringify(report).includes(TEST_KEY))
  assert.throws(() => parseDiagnosticArgs(['--compare-voices']), /Use --connect/)
  assert.throws(() => parseDiagnosticArgs([TEST_KEY]), error => !error.message.includes(TEST_KEY) && /Unsupported option/.test(error.message))
  await assert.rejects(runVoiceDiagnostic(config, { compareVoices: true }), /Use --connect/)
  assert.deepEqual(parseDiagnosticArgs(['--connect', '--compare-voices']), { connect: true, compareVoices: true, help: false })
})

test('setup probe uses the production Live endpoint and closes without sending learner content or audio', async () => {
  const fake = simulated()
  const result = await probeVoiceConnection({ config, upstreamFactory: fake.upstreamFactory })
  assert.equal(fake.calls.length, 1)
  assert.equal(fake.calls[0].url, `${LIVE_ENDPOINT}?key=${encodeURIComponent(TEST_KEY)}`)
  assert.deepEqual(fake.calls[0].options, { maxPayload: 1024 * 1024, handshakeTimeout: 20000, perMessageDeflate: false })
  const socket = fake.sockets[0]
  assert.equal(socket.sent.length, 1)
  assert.deepEqual(Object.keys(socket.sent[0]), ['setup'])
  const setup = socket.sent[0].setup
  assert.equal(setup.model, `models/${config.liveModel}`)
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Charon')
  assert.equal(setup.historyConfig, undefined)
  assert.ok(setup.systemInstruction.parts[0].text.includes('connection diagnostic'))
  assert.ok(setup.tools[0].functionDeclarations.some(tool => tool.name === 'show_math'))
  assert.equal(result.outcome, 'ready')
  assert.equal(result.stage, 'ready')
  assert.equal(result.handshakeStatus, 101)
  assert.equal(result.closeCode, 1000)
  assert.equal(result.error, null)
  assert.equal(socket.readyState, 3)
  assert.equal(fake.active, 0)
})

test('provider error status and numeric code survive an immediate close race without disclosing raw details', async () => {
  const fake = simulated({ onSend(socket) {
    socket.message({ error: { code: 403, status: 'PERMISSION_DENIED', message: `${LIVE_ENDPOINT}?key=${TEST_KEY}`, details: [{ secret: TEST_KEY }] } })
    socket.end(1008, Buffer.from(`provider explanation containing ${TEST_KEY}`))
  } })
  const report = await runVoiceDiagnostic(config, { connect: true, upstreamFactory: fake.upstreamFactory })
  const result = report.probes[0]
  assert.equal(result.outcome, 'rejected')
  assert.equal(result.providerStatus, 'PERMISSION_DENIED')
  assert.equal(result.providerCode, 403)
  assert.equal(result.closeCode, 1008)
  assert.equal(result.error.code, 'LIVE_ACCESS_DENIED')
  for (const rendered of [JSON.stringify(report), formatVoiceDiagnostic(report)]) {
    assert.ok(!rendered.includes(TEST_KEY))
    assert.ok(!rendered.includes(LIVE_ENDPOINT))
    assert.ok(!rendered.includes('provider explanation'))
  }
})

test('bare 1008 is a session rejection while an HTTP 403 is access denied and its body is drained', async () => {
  const closed = simulated({ onSend(socket) { socket.end(1008) } })
  const session = await probeVoiceConnection({ config, upstreamFactory: closed.upstreamFactory })
  assert.equal(session.error.code, 'LIVE_SESSION_REJECTED')
  assert.equal(session.providerStatus, null)
  assert.equal(session.providerCode, null)
  let drained = 0
  const refused = simulated({ onCreate(socket) {
    const response = new EventEmitter()
    response.statusCode = 403
    response.resume = () => { drained++ }
    socket.emit('unexpected-response', {}, response)
  } })
  const http = await probeVoiceConnection({ config, upstreamFactory: refused.upstreamFactory })
  assert.equal(http.stage, 'handshake')
  assert.equal(http.handshakeStatus, 403)
  assert.equal(http.error.code, 'LIVE_ACCESS_DENIED')
  assert.equal(drained, 1)
  assert.equal(refused.sockets[0].terminations, 1)
  assert.equal(refused.active, 0)
})

test('voice comparison is exactly two sequential setup probes using the same model and key', async () => {
  const fake = simulated()
  const report = await runVoiceDiagnostic(config, { connect: true, compareVoices: true, upstreamFactory: fake.upstreamFactory })
  assert.equal(report.probes.length, 2)
  assert.equal(fake.calls.length, 2)
  assert.equal(fake.peak, 1)
  assert.equal(fake.active, 0)
  assert.equal(fake.calls[0].url, fake.calls[1].url)
  assert.deepEqual(fake.sockets.map(socket => socket.sent[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName), ['Charon', 'Achernar'])
  assert.ok(fake.sockets.every(socket => socket.sent[0].setup.model === `models/${config.liveModel}`))
  assert.ok(report.probes.every(probe => probe.outcome === 'ready'))
})

test('timeouts and uncooperative close handshakes terminate the connection within the configured bound', async () => {
  const waiting = simulated({ onCreate() {} })
  const timeout = await probeVoiceConnection({ config, timeoutMs: 20, upstreamFactory: waiting.upstreamFactory })
  assert.equal(timeout.outcome, 'timeout')
  assert.equal(timeout.error.code, 'LIVE_SETUP_TIMEOUT')
  assert.equal(waiting.sockets[0].terminations, 1)
  assert.equal(waiting.active, 0)
  const hanging = simulated({ hangClose: true })
  const ready = await probeVoiceConnection({ config, timeoutMs: 20, upstreamFactory: hanging.upstreamFactory })
  assert.equal(ready.outcome, 'ready')
  assert.equal(hanging.sockets[0].terminations, 1)
  assert.equal(hanging.active, 0)
})

test('unknown provider fields and transport errors cannot turn into diagnostic output', async () => {
  const strange = simulated({ onSend(socket) {
    socket.message({ error: { status: TEST_KEY, code: TEST_KEY, message: `${LIVE_ENDPOINT}?key=${TEST_KEY}` } })
  } })
  const unknown = await runVoiceDiagnostic(config, { connect: true, upstreamFactory: strange.upstreamFactory })
  assert.equal(unknown.probes[0].providerStatus, null)
  assert.equal(unknown.probes[0].providerCode, null)
  assert.equal(unknown.probes[0].error.code, 'LIVE_UNAVAILABLE')
  assert.ok(!formatVoiceDiagnostic(unknown).includes(TEST_KEY))
  const failure = await runVoiceDiagnostic(config, { connect: true, upstreamFactory() { throw new Error(`${LIVE_ENDPOINT}?key=${TEST_KEY}`) } })
  assert.equal(failure.probes[0].error.code, 'LIVE_UNAVAILABLE')
  assert.ok(!formatVoiceDiagnostic(failure).includes(TEST_KEY))
  assert.ok(!formatVoiceDiagnostic(failure).includes(LIVE_ENDPOINT))
})

test('missing keys are reported locally without opening a provider connection', async () => {
  let calls = 0
  const result = await probeVoiceConnection({ config: { ...config, apiKey: '' }, upstreamFactory() { calls++; throw new Error() } })
  assert.equal(calls, 0)
  assert.equal(result.stage, 'configuration')
  assert.equal(result.error.code, 'LIVE_KEY_MISSING')
})
