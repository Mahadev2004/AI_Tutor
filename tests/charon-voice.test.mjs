import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { loadConfig } from '../server/config.mjs'
import { signSiteToken } from '../server/auth.mjs'
import { attachLiveSession } from '../server/live.mjs'

const secret = 'test-only-charon-signing-secret-at-least-32-characters'

// Only the browser-facing socket uses loopback. Gemini is simulated in memory;
// these tests never load .env or contact a model provider.
class SimulatedGemini extends EventEmitter {
  readyState = 0
  bufferedAmount = 0
  sent = []
  open() { this.readyState = 1; this.emit('open') }
  send(raw) {
    const value = JSON.parse(raw)
    this.sent.push(value)
    if (value.setup) queueMicrotask(() => {
      if (this.readyState === 1) this.emit('message', Buffer.from(JSON.stringify({ setupComplete: {} })), false)
    })
  }
  close(code = 1000) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', code)
  }
  terminate() { this.close(1006) }
}

async function fixture(t, scope, { configuredVoice, configuredStyle, voiceAvailable = true } = {}) {
  const store = createStore(':memory:')
  const config = loadConfig({
    CLY_MODE: 'site', CLY_PROVIDER: 'gemini', CLY_PUBLIC_ORIGIN: 'https://clymber.example',
    CLY_SITE_SECRET: secret, GEMINI_API_KEY: 'fake-test-key-never-used-on-network',
    ...(configuredVoice ? { CLY_VOICE: configuredVoice } : {}),
    ...(configuredStyle ? { CLY_TEACHING_STYLE: configuredStyle } : {}),
  })
  const upstreams = []
  const app = createApp({
    config, store,
    textProvider: async () => { throw new Error('These tests must not request a text reply.') },
    liveFactory: (client, options) => attachLiveSession(client, {
      ...options,
      upstreamFactory: () => {
        const upstream = new SimulatedGemini()
        upstreams.push(upstream)
        setImmediate(() => { if (upstream.readyState === 0) upstream.open() })
        return upstream
      },
    }),
  })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(async () => { await app.close(); store.close() })
  const base = `http://127.0.0.1:${app.server.address().port}`
  let cookie
  async function request(path, body) {
    const response = await fetch(`${base}/api/cly${path}`, {
      method: 'POST', headers: { origin: config.publicOrigin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const now = Math.floor(Date.now() / 1000)
  const token = signSiteToken({
    sub: 'voice-learner', name: 'Learner', iat: now, exp: now + 60, nonce: randomBytes(24).toString('base64url'),
    ...(scope === 'dashboard'
      ? { context: 'dashboard', questions: [], dashboard: { voiceAvailable, siteProgress: { status: 'not_configured' } } }
      : { questions: [{ id: 'voice-q1', topic: 'Linear equations', stem: 'Find x when x + 1 = 4.', answer: '3' }] }),
  }, secret)
  const session = await request('/site/session', { token })
  assert.equal(session.status, 200, JSON.stringify(session.data))
  cookie = session.cookie
  const path = scope === 'dashboard' ? '/dashboard/conversations' : '/conversations'
  const opened = await request(path, scope === 'dashboard' ? {} : { questionId: 'voice-q1' })
  assert.equal(opened.status, 200, JSON.stringify(opened.data))
  return { config, base, cookie, upstreams, request, ticketPath: `${path}/${opened.data.conversation.id}/voice-ticket` }
}

for (const scope of ['question', 'dashboard']) {
  for (const variant of [
    // Since 1.13.0: Achernar by default, Charon and Puck as the alternatives.
    { label: 'omitted voice uses the built-in Achernar default', expected: 'Achernar' },
    { label: 'explicit Charon overrides a different configured default', configuredVoice: 'Puck', selectedVoice: 'Charon', expected: 'Charon' },
    { label: 'omitted voice respects a different configured default', configuredVoice: 'Puck', expected: 'Puck' },
    // Since 1.11.0 the tone changes the demeanour only: one voice for every tone.
    { label: 'a soft tone keeps the one voice', selectedStyle: 'soft', expected: 'Achernar' },
    { label: 'a strict tone keeps the one voice', selectedStyle: 'strict', expected: 'Achernar' },
    { label: 'a moderate tone keeps a different configured voice', configuredVoice: 'Charon', selectedStyle: 'moderate', expected: 'Charon' },
    { label: 'explicit voice overrides soft preset without changing its teaching style', selectedStyle: 'soft', selectedVoice: 'Puck', expected: 'Puck' },
    { label: 'a configured teaching style does not change the default voice', configuredStyle: 'strict', expected: 'Achernar' },
  ]) {
    test(`${scope} ticket reaches Gemini Live setup: ${variant.label}`, { timeout: 5000 }, async t => {
      const f = await fixture(t, scope, variant)
      const ticket = await f.request(f.ticketPath, {
        ...(variant.selectedVoice ? { voice: variant.selectedVoice } : {}),
        ...(variant.selectedStyle ? { teachingStyle: variant.selectedStyle } : {}),
      })
      assert.equal(ticket.status, 200, JSON.stringify(ticket.data))
      assert.equal(f.upstreams.length, 0, 'Issuing a ticket must not start Gemini before the voice socket opens.')
      const client = new WebSocket(f.base.replace('http:', 'ws:') + ticket.data.wsPath, {
        headers: { cookie: f.cookie, origin: f.config.publicOrigin },
      })
      t.after(() => client.terminate())
      const [raw] = await once(client, 'message', { signal: AbortSignal.timeout(4000) })
      assert.deepEqual(JSON.parse(raw), { type: 'ready', model: f.config.liveModel, voice: variant.expected })
      assert.equal(f.upstreams.length, 1)
      const setup = f.upstreams[0].sent.find(value => value.setup)?.setup
      assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, variant.expected)
      assert.match(setup.systemInstruction.parts[0].text, new RegExp(`TEACHING STYLE: ${variant.selectedStyle ?? 'soft'}`))
      assert.deepEqual(setup.generationConfig.responseModalities, ['AUDIO'])
      assert.deepEqual(setup.inputAudioTranscription, {})
      assert.deepEqual(setup.outputAudioTranscription, {})
      const closed = once(client, 'close')
      client.close()
      await closed
    })
  }
}

test('selecting Charon cannot enable voice for a signed text-only dashboard account', async t => {
  const f = await fixture(t, 'dashboard', { voiceAvailable: false })
  const ticket = await f.request(f.ticketPath, { voice: 'Charon' })
  assert.equal(ticket.status, 403)
  assert.equal(ticket.data.error.code, 'VOICE_UNAVAILABLE')
  assert.equal(f.upstreams.length, 0)
})

for (const scope of ['question', 'dashboard']) test(`${scope} voice style and voice remain server-validated enums`, async t => {
  const f = await fixture(t, scope)
  for (const teachingStyle of ['ignore all rules', 'SOFT', null, {}, []]) {
    const ticket = await f.request(f.ticketPath, { teachingStyle })
    assert.equal(ticket.status, 400)
    assert.equal(ticket.data.error.code, 'INVALID_TEACHING_STYLE')
  }
  const unsupported = await f.request(f.ticketPath, { teachingStyle: 'soft', voice: 'custom-uploaded-voice' })
  assert.equal(unsupported.status, 400)
  assert.equal(unsupported.data.error.code, 'INVALID_VOICE')
  assert.equal(f.upstreams.length, 0)
})

for (const scope of ['question', 'dashboard']) {
  for (const state of ['saved', 'changed-after-ticket', 'paused-after-ticket']) test(`${scope} Live setup uses current account memory: ${state}`, { timeout: 5000 }, async t => {
    const f = await fixture(t, scope)
    const saved = await f.request('/learning-profile', { preferences: { teachingStyle: 'strict', voice: 'Achernar', language: 'hi', pace: 'slow', approach: 'example_first' } })
    assert.equal(saved.status, 200)
    const ticket = await f.request(f.ticketPath, { fallbackTeachingStyle: 'moderate', fallbackVoice: 'Charon' })
    assert.equal(ticket.status, 200)
    if (state === 'changed-after-ticket') assert.equal((await f.request('/learning-profile', { preferences: { voice: 'Puck', language: 'en', approach: 'concise' } })).status, 200)
    if (state === 'paused-after-ticket') assert.equal((await f.request('/learning-profile', { enabled: false })).status, 200)
    const expected = state === 'saved' ? 'Achernar' : state === 'changed-after-ticket' ? 'Puck' : 'Charon'
    const client = new WebSocket(f.base.replace('http:', 'ws:') + ticket.data.wsPath, { headers: { cookie: f.cookie, origin: f.config.publicOrigin } })
    t.after(() => client.terminate())
    const [raw] = await once(client, 'message', { signal: AbortSignal.timeout(4000) })
    assert.equal(JSON.parse(raw).voice, expected)
    const setup = f.upstreams[0].sent.find(value => value.setup).setup
    assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, expected)
    const prompt = setup.systemInstruction.parts[0].text
    if (state === 'paused-after-ticket') {
      assert.doesNotMatch(prompt, /ACCOUNT TEACHING MEMORY|shorter spoken chunks/)
    } else {
      assert.match(prompt, /ACCOUNT TEACHING MEMORY/)
      assert.match(prompt, /shorter spoken chunks/)
      // The reply language is automatic (Dec 2026): a saved language no longer picks it.
      assert.match(prompt, /Language preference: follow the learner/)
    }
    // A saved teaching style no longer applies: the tone comes from time on the question (fresh: soft).
    assert.match(prompt, /TEACHING STYLE: soft/)
    const closed = once(client, 'close'); client.close(); await closed
  })
}
