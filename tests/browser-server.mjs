// Test fixture only: every model/socket event is simulated. No external API call.
import { EventEmitter } from 'node:events'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { loadConfig } from '../server/config.mjs'
import { generateText } from '../server/provider.mjs'
import { attachLiveSession } from '../server/live.mjs'

const pcm = Buffer.alloc(96000)
for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(800 * Math.sin(2 * Math.PI * 220 * i / 24000)), i * 2)
class SimulatedGemini extends EventEmitter {
  readyState = 0; bufferedAmount = 0; firstAudio = true; initialHistory = false
  constructor() { super(); setTimeout(() => { this.readyState = 1; this.emit('open') }, 10) }
  event(value, delay = 0) { setTimeout(() => { if (this.readyState === 1) this.emit('message', Buffer.from(JSON.stringify(value)), false) }, delay) }
  response(text) { this.event({ serverContent: { outputTranscription: { text }, modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: pcm.toString('base64') } }] }, turnComplete: true } }, 15) }
  send(raw) {
    const event = JSON.parse(raw)
    if (event.setup) { this.initialHistory = Boolean(event.setup.historyConfig); this.event({ setupComplete: {} }); return }
    if (event.clientContent && this.initialHistory) { this.initialHistory = false; return }
    if (event.realtimeInput?.audio && this.firstAudio) {
      this.firstAudio = false
      this.event({ serverContent: { inputTranscription: { text: 'Why can b minus c be one variable?' } } })
      this.event({ toolCall: { functionCalls: [{ id: 'voice-equation', name: 'show_math', args: {
        latex: String.raw`\begin{aligned}d &= b-c \\ a-6d &= 4 \\ 6a+3d &= 50\end{aligned}`,
        caption: 'The repeated difference',
      } }] } }, 10)
    }
    if (event.clientContent) {
      this.event({ serverContent: { interrupted: true, turnComplete: true } })
      const text = event.clientContent.turns[0].parts[0].text
      if (/show the train reservation equation/i.test(text)) {
        // Reproduce the reported provider mistake, including a wrapper split
        // over separate transcript events. This is intentionally not a toolCall.
        this.event({ serverContent: { outputTranscription: { text: 'The total reservations on segment D to E must be 140, and exactly 80 of those start before station C.\n\n\\show_' } } }, 15)
        this.event({ serverContent: { outputTranscription: { text: 'math{caption: "Calculating tickets starting before Station C", latex: "AE + BE = \\frac{4}{7}' } } }, 120)
        this.event({ serverContent: { outputTranscription: { text: ' \\times 140 = 80"}\n\nSince 30 tickets were booked from B to E, subtracting this gives 50 tickets booked from A to E.' }, turnComplete: true } }, 240)
      }
      else if (/progress/i.test(text)) this.event({ toolCall: { functionCalls: [{ id: 'progress-lookup', name: 'get_progress_summary', args: {} }] } }, 10)
      else this.response('For that follow-up, use the repeated difference rather than finding both variables separately.')
    }
    if (event.toolResponse) {
      for (const result of event.toolResponse.functionResponses) {
        if (result.name === 'get_progress_summary' && result.response.progress) this.response(result.response.progress.summary)
        if (result.name === 'show_math' && result.response.displayed) this.response('Both equations use b and c through their difference. We can call that difference d.')
      }
    }
  }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', 1000) }
  terminate() { this.close() }
}
const store = createStore(':memory:')
const config = loadConfig({ CLY_MODE: 'demo', CLY_PROVIDER: 'gemini', CLY_PORT: '8791', CLY_PUBLIC_ORIGIN: 'http://127.0.0.1:8791', GEMINI_API_KEY: 'test-fixture-key-never-used-on-network' })
const app = createApp({
  config, store,
  textProvider: (c, input) => /show the symbolic solution/i.test(input.message)
    ? Promise.resolve(String.raw`Simulated equation example for the browser test.

\[
\begin{aligned}
d &= b-c \\
a &= 4+6d \\
6(4+6d)+3d &= 50 \\
d &= \frac{2}{3},\quad a=8
\end{aligned}
\]

Therefore \(2a+3d=18\). The repeated difference gives us two unknowns.`)
    : generateText({ ...c, provider: 'mock' }, input),
  liveFactory: (client, options) => attachLiveSession(client, { ...options, upstreamFactory: () => new SimulatedGemini() }),
})
app.server.listen(8791, '127.0.0.1', () => console.log('Browser test fixture ready. All Gemini responses and audio are simulated.'))
async function stop() { await app.close(); store.close(); process.exit(0) }
process.once('SIGTERM', stop); process.once('SIGINT', stop)
