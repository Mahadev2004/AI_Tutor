import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { loadConfig } from '../server/config.mjs'

async function fixture(t) {
  const store = createStore(':memory:')
  const config = loadConfig({ CLY_PROVIDER: 'mock' })
  let calls = 0
  const app = createApp({ config, store, textProvider: async () => { calls++; return 'Use the repeated difference to simplify the two equations.' } })
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening')
  const base = `http://127.0.0.1:${app.server.address().port}/api/cly`
  t.after(async () => { await app.close(); store.close() })
  let cookie
  async function request(path, body) {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: config.publicOrigin, ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
    return { status: response.status, data: await response.json() }
  }
  await request('/demo/login', { profileId: 'learner-a' })
  return { request, store, get calls() { return calls } }
}

for (const scope of ['question', 'dashboard']) test(`${scope} boundary blocks clear abuse/spam before provider calls or study records, then permits help`, async t => {
  const f = await fixture(t)
  const prefix = scope === 'dashboard' ? '/dashboard/conversations' : '/conversations'
  const opened = await f.request(prefix, scope === 'dashboard' ? { newChat: true } : { questionId: 'q01', newChat: true })
  assert.equal(opened.status, 200)
  const chat = `${prefix}/${opened.data.conversation.id}`
  const before = f.store.getProgress('learner-a')
  for (const [index, message] of ['you are a fucking idiot', 'asdfasdf', 'tum chutiya ho'].entries()) {
    const result = await f.request(`${chat}/turns`, { message, clientTurnId: `blocked-${index}`, language: 'en', teachingStyle: index === 0 ? 'strict' : 'soft' })
    assert.equal(result.status, 422, JSON.stringify(result.data))
    assert.equal(result.data.error.code, 'CONVERSATION_BOUNDARY')
    assert.doesNotMatch(result.data.error.message, /fucking|idiot|chutiya|banned/i)
  }
  assert.equal(f.calls, 0)
  assert.equal((await f.request(chat)).data.messages.length, 0)
  assert.deepEqual(f.store.getProgress('learner-a'), before)
  const good = await f.request(`${chat}/turns`, { message: scope === 'dashboard' ? 'Suggest one topic to review.' : 'This is frustrating, why does b minus c become one variable?', clientTurnId: 'valid-after-boundary', teachingStyle: 'soft' })
  assert.equal(good.status, 200, JSON.stringify(good.data))
  assert.equal(f.calls, 1)
  assert.equal(good.data.messages.length, 2)
})
