import assert from 'node:assert/strict'
import test from 'node:test'
import { ClyVoiceSession } from '../src/audio/voice-session.ts'

function fakeVoice() {
  let hide = null, unsubscribed = 0, micStops = 0, ended = 0
  const states = [], sockets = []
  const node = () => ({ connect() {}, disconnect() {} })
  class Context {
    currentTime = 0; destination = {}; closed = false
    audioWorklet = { addModule: async () => {} }
    resume() { return Promise.resolve() }
    close() { this.closed = true; return Promise.resolve() }
    createMediaStreamSource() { return node() }
    createAnalyser() { return { ...node(), fftSize: 512, getByteTimeDomainData: values => values.fill(128) } }
  }
  const socket = () => { const s = { readyState: 0, bufferedAmount: 0, sent: [], closed: false, send(v) { const e = JSON.parse(v); this.sent.push(e); if (e.type === 'stop') this.close() }, close() { this.closed = true; this.readyState = 3; this.onclose?.() } }; sockets.push(s); return s }
  const session = new ClyVoiceSession({ onState: s => states.push(s), onError() {}, onEvent() {}, onEnd: () => { ended++ }, level: { current: 0 } }, {
    getMedia: async () => ({ getTracks: () => [{ stop: () => { micStops++ } }] }),
    context: () => new Context(), worklet: () => ({ ...node(), port: { onmessage: null } }),
    socket, pageUrl: () => 'http://localhost:3000', frame: () => 1, cancelFrame() {},
    onHidden: callback => { hide = callback; return () => { unsubscribed++; hide = null } },
  })
  const start = async () => {
    await session.start(async () => ({ wsPath: '/api/cly/live?ticket=test' }))
    sockets[0].readyState = 1
    await sockets[0].onmessage({ data: JSON.stringify({ type: 'ready' }) })
  }
  return { session, start, sockets, states, hidePage: () => hide?.(), get unsubscribed() { return unsubscribed }, get micStops() { return micStops }, get ended() { return ended } }
}

test('switching tabs ends voice: the microphone closes and the server is told to stop', async () => {
  const v = fakeVoice()
  await v.start()
  assert.equal(v.states.at(-1), 'listening')
  v.hidePage()
  assert.equal(v.micStops, 1)
  assert.equal(v.sockets[0].sent.at(-1).type, 'stop')
  assert.equal(v.states.at(-1), 'idle')
  assert.equal(v.ended, 1)
  assert.equal(v.unsubscribed, 1)
})

test('a manual stop removes the tab listener, so a later tab switch does nothing', async () => {
  const v = fakeVoice()
  await v.start()
  v.session.stop()
  assert.equal(v.unsubscribed, 1)
  v.hidePage()
  assert.equal(v.micStops, 1)
  assert.equal(v.ended, 1)
})
