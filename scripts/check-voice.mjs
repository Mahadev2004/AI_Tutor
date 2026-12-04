#!/usr/bin/env node
import WebSocket from 'ws'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadLocalEnv, loadConfig, VERSION, VOICES } from '../server/config.mjs'
import { startupEnvironment } from './charon-test-profile.mjs'
import { buildLiveSetup, LIVE_ENDPOINT, safeLiveError } from '../server/live.mjs'

const MAX_PAYLOAD = 1024 * 1024
const MAX_CONNECTION_MS = 20000
const SYNTHETIC_INSTRUCTION = 'This is a connection diagnostic. Do not speak or take action. Wait for input. No learner conversation is included.'
const PROVIDER_STATUSES = new Set([
  'OK', 'CANCELLED', 'UNKNOWN', 'INVALID_ARGUMENT', 'DEADLINE_EXCEEDED', 'NOT_FOUND',
  'ALREADY_EXISTS', 'PERMISSION_DENIED', 'UNAUTHENTICATED', 'RESOURCE_EXHAUSTED',
  'FAILED_PRECONDITION', 'ABORTED', 'OUT_OF_RANGE', 'UNIMPLEMENTED', 'INTERNAL',
  'UNAVAILABLE', 'DATA_LOSS',
])

function numeric(value, min, max) {
  if (typeof value === 'string' && /^\d{1,4}$/.test(value)) value = Number(value)
  return Number.isInteger(value) && value >= min && value <= max ? value : null
}
function providerStatus(value) {
  return PROVIDER_STATUSES.has(value) ? value : numeric(value, 0, 599)
}
function modelLabel(value) {
  return typeof value === 'string' && /^gemini-[a-z0-9.-]{1,93}$/.test(value) ? value : 'unsupported model'
}
function voiceLabel(value) { return VOICES.includes(value) ? value : 'unsupported voice' }
function localError(code, message) { return { code, message } }

/** One setup-only probe. Imports do not load local secrets; callers inject config. */
export function probeVoiceConnection({ config, voice = config.voiceName, timeoutMs = MAX_CONNECTION_MS, upstreamFactory = (url, options) => new WebSocket(url, options) }) {
  const duration = Number.isInteger(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, MAX_CONNECTION_MS) : MAX_CONNECTION_MS
  return new Promise(resolveProbe => {
    const result = {
      voice: voiceLabel(voice), model: modelLabel(config.liveModel),
      outcome: 'unavailable', stage: 'configuration', handshakeStatus: null,
      closeCode: null, providerStatus: null, providerCode: null, error: null,
    }
    let socket, deadlineTimer, cleanupTimer, completed = false, finishing = false
    const deadline = Date.now() + duration
    function complete() {
      if (completed) return
      completed = true
      clearTimeout(deadlineTimer); clearTimeout(cleanupTimer)
      resolveProbe(result)
    }
    function terminate() {
      try { socket?.terminate() } catch { /* No transport details are logged. */ }
      complete()
    }
    function finish(values) {
      if (finishing || completed) return
      finishing = true
      Object.assign(result, values)
      clearTimeout(deadlineTimer)
      if (!socket || socket.readyState === WebSocket.CLOSED) { complete(); return }
      if (socket.readyState !== WebSocket.OPEN || Date.now() >= deadline) { terminate(); return }
      // The next probe starts only after this connection closes or is terminated.
      cleanupTimer = setTimeout(terminate, Math.min(250, Math.max(1, deadline - Date.now())))
      try { socket.close(1000, 'diagnostic complete') } catch { terminate() }
    }
    if (config.provider !== 'gemini') {
      finish({ outcome: 'rejected', error: localError('LIVE_PROVIDER_REQUIRED', 'This diagnostic requires the Gemini provider.') })
      return
    }
    if (typeof config.apiKey !== 'string' || !config.apiKey.trim()) {
      finish({ outcome: 'rejected', error: localError('LIVE_KEY_MISSING', 'Add GEMINI_API_KEY to the local .env file before connecting.') })
      return
    }
    let setup
    try {
      if (result.voice === 'unsupported voice' || result.model === 'unsupported model') throw new Error()
      setup = buildLiveSetup({ model: config.liveModel, voice, systemInstruction: SYNTHETIC_INSTRUCTION, history: [] }).setup
    } catch {
      finish({ outcome: 'rejected', error: localError('LIVE_CONFIGURATION', 'The configured model or voice is unsupported by this package.') })
      return
    }
    result.stage = 'connecting'
    deadlineTimer = setTimeout(() => finish({
      outcome: 'timeout', error: localError('LIVE_SETUP_TIMEOUT', 'Gemini voice did not finish session setup within the diagnostic time limit.'),
    }), duration)
    try {
      // Keep the exact production endpoint and authentication path. Never log this URL.
      socket = upstreamFactory(`${LIVE_ENDPOINT}?key=${encodeURIComponent(config.apiKey)}`, {
        maxPayload: MAX_PAYLOAD, handshakeTimeout: duration, perMessageDeflate: false,
      })
      socket.on('upgrade', response => {
        if (!finishing) result.handshakeStatus = numeric(response.statusCode, 100, 599)
      })
      socket.on('open', () => {
        if (finishing) { terminate(); return }
        result.stage = 'setup'
        result.handshakeStatus ??= 101
        try { socket.send(JSON.stringify({ setup })) }
        catch { finish({ error: safeLiveError() }) }
      })
      socket.on('message', (raw, isBinary = false) => {
        if (finishing) return
        let frame
        try {
          const bytes = Buffer.from(raw)
          if (isBinary || bytes.length > MAX_PAYLOAD) throw new Error()
          frame = JSON.parse(bytes.toString('utf8'))
          if (!frame || typeof frame !== 'object' || Array.isArray(frame)) throw new Error()
        } catch { finish({ error: safeLiveError() }); return }
        if (frame.error) {
          // Classify synchronously: a following WS close must not erase this status/code.
          const error = frame.error
          finish({
            outcome: 'rejected', providerStatus: providerStatus(error.status),
            providerCode: numeric(error.code, 0, 599), error: safeLiveError(error),
          })
        } else if (Object.hasOwn(frame, 'setupComplete')) {
          finish({ outcome: 'ready', stage: 'ready' })
        }
      })
      socket.on('unexpected-response', (_request, response) => {
        try { response.on?.('error', () => {}); response.resume?.() } catch { /* Drain without reading or displaying the body. */ }
        if (!finishing) finish({
          outcome: 'rejected', stage: 'handshake', handshakeStatus: numeric(response.statusCode, 100, 599),
          error: safeLiveError({ status: response.statusCode }),
        })
      })
      socket.on('close', (code, reason) => {
        if (completed) return
        result.closeCode = numeric(code, 1000, 4999)
        if (finishing) { complete(); return }
        finish({ outcome: 'rejected', error: safeLiveError({ closeCode: code, reason }) })
      })
      socket.on('error', () => { if (!finishing) finish({ error: safeLiveError() }) })
    } catch { finish({ error: safeLiveError() }) }
  })
}

/** No connections unless explicitly requested. Comparisons are sequential, never fallbacks. */
export async function runVoiceDiagnostic(config, { connect = false, compareVoices = false, upstreamFactory, timeoutMs } = {}) {
  if (compareVoices && !connect) throw new DiagnosticUsageError('Use --connect with --compare-voices to opt in to two sequential setup checks.')
  const report = {
    version: VERSION, provider: ['gemini', 'mock'].includes(config.provider) ? config.provider : 'unsupported provider',
    model: modelLabel(config.liveModel), voice: voiceLabel(config.voiceName),
    keyConfigured: typeof config.apiKey === 'string' && Boolean(config.apiKey.trim()),
    connectionRequested: connect, probes: [],
  }
  if (connect) {
    // The configured voice, then the first other voice learners can choose.
    const voices = compareVoices ? [config.voiceName, VOICES.find(name => name !== config.voiceName)] : [config.voiceName]
    for (const voice of voices) report.probes.push(await probeVoiceConnection({ config, voice, upstreamFactory, timeoutMs }))
  }
  return report
}

export function formatVoiceDiagnostic(report) {
  const lines = [
    `Cly version: ${report.version}`, `Provider: ${report.provider}`, `Live model: ${report.model}`,
    `Default voice: ${report.voice}`, `Gemini key configured: ${report.keyConfigured ? 'yes (access not yet proven)' : 'no'}`,
  ]
  if (!report.connectionRequested) lines.push('No provider connection was requested. Use --connect for one setup-only check; add --compare-voices to check the configured voice and one alternative sequentially.')
  for (const probe of report.probes) {
    lines.push('', `${probe.voice}: ${probe.outcome}`, `Stage: ${probe.stage}`)
    if (probe.handshakeStatus !== null) lines.push(`HTTP handshake status: ${probe.handshakeStatus}`)
    if (probe.closeCode !== null) lines.push(`WebSocket close code: ${probe.closeCode}`)
    if (probe.providerStatus !== null) lines.push(`Provider status: ${probe.providerStatus}`)
    if (probe.providerCode !== null) lines.push(`Provider code: ${probe.providerCode}`)
    if (probe.error) lines.push(`${probe.error.code}: ${probe.error.message}`)
    if (probe.outcome === 'ready') lines.push('Session setup succeeded and the connection was closed. Speech quality and a full conversation were not tested.')
  }
  lines.push('', 'No learner content, microphone audio or conversation history is sent by this diagnostic. It does not change keys, model settings or account access.')
  return lines.join('\n')
}

class DiagnosticUsageError extends Error {}
export function parseDiagnosticArgs(args) {
  const allowed = new Set(['--connect', '--compare-voices', '--help'])
  if (args.some(arg => !allowed.has(arg))) throw new DiagnosticUsageError('Unsupported option. Use --help. API keys are not accepted as command-line arguments.')
  const options = { connect: args.includes('--connect'), compareVoices: args.includes('--compare-voices'), help: args.includes('--help') }
  if (options.compareVoices && !options.connect && !options.help) throw new DiagnosticUsageError('Use --connect with --compare-voices to opt in to two sequential setup checks.')
  return options
}
const HELP = `Cly Gemini Live connection diagnostic\n\n` +
  `node scripts/check-voice.mjs                         Show safe local configuration; no network.\n` +
  `node scripts/check-voice.mjs --connect               Check one Charon setup handshake.\n` +
  `node scripts/check-voice.mjs --connect --compare-voices\n` +
  `                                                   Check the configured voice, then one alternative; no fallback.\n\n` +
  `This uses the Charon test profile and your existing model/key settings. Each\n` +
  `connection lasts at most 20 seconds and closes as soon as setup succeeds.\n` +
  `Connecting contacts Gemini and is subject to the project's access/quota rules.\n` +
  `No learner text, audio or history is sent. Never share your .env file or API key.\n`

async function main(args) {
  const options = parseDiagnosticArgs(args)
  if (options.help) { console.log(HELP); return }
  let config
  try {
    // Only the explicitly invoked CLI reads .env. Importing this module is side-effect free.
    loadLocalEnv()
    config = loadConfig(startupEnvironment(process.env, ['--charon-test']))
  } catch {
    console.error('The local configuration could not be loaded. Check the supported .env settings. No key or configuration value was printed.')
    process.exitCode = 1
    return
  }
  if (options.connect) console.log(`Checking ${options.compareVoices ? 'two sequential Gemini Live setups' : 'one Gemini Live setup'}. No microphone or learner content is sent. Project access and quota rules apply.`)
  const report = await runVoiceDiagnostic(config, options)
  console.log(formatVoiceDiagnostic(report))
  if (report.probes.some(probe => probe.outcome !== 'ready')) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof DiagnosticUsageError ? error.message : 'The local voice diagnostic could not complete. No provider details or key were printed.')
    process.exitCode = 1
  })
}
