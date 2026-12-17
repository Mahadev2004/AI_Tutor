import { DurableObject } from 'cloudflare:workers'
import { randomBytes } from 'node:crypto'
import { createTutorApi, AppError } from '../../../server/api.mjs'
import { createStore } from '../../../server/store.mjs'
import { generateText, ProviderError } from '../../../server/provider.mjs'
import { attachLiveSession } from '../../../server/live.mjs'
import { dailyTokenBudget, voiceCostConfig } from '../../../server/cost.mjs'
import { publicConfig, VOICES, DEFAULT_VOICE } from '../../../server/public-config.mjs'
import { normalizeTeachingStyle } from '../../../server/teaching-style.mjs'
import { buildDemoCurriculum, DEMO_PAPER_PDF } from '../../../server/curriculum.mjs'
import tutor15 from '../../../data/tutor15_questions.json' with { type: 'json' }
import paper from '../../../data/papers/cat2025-slot1-full.json' with { type: 'json' }
import { createLearningRoom } from '../../../server/learning-room/service.mjs'
import { acceptClientSocket, connectUpstream } from './ws-shim.mjs'
import { durableObjectDatabase, durableObjectVoiceTickets, nodeRequest, NodeResponse, providerFetch } from './runtime.mjs'

/**
 * Cly's shared review (testing) site on Cloudflare Workers.
 *
 * Each browser gets a random `cly_reviewer` cookie and its own ClyReviewer Durable Object, which
 * runs the same tutor API as the Node service (server/api.mjs) on its own SQLite storage. Every
 * Gemini call (text and Live voice) leaves through env.GEMINI_EGRESS when that relay is bound, so
 * it comes from a region Gemini supports. See cloudflare/README.md.
 */
const PREFIX = '/api/cly'
const REVIEWER_ID = /^[A-Za-z0-9_-]{43}$/
const PAPER_ASSET = `/papers/${DEMO_PAPER_PDF}`
const SECURITY_HEADERS = [
  ['x-content-type-options', 'nosniff'],
  ['referrer-policy', 'no-referrer'],
  ['permissions-policy', 'microphone=(self), camera=()'],
  ['x-frame-options', 'SAMEORIGIN'],
]

export function workerConfig(env) {
  const publicOrigin = new URL(env.CLY_PUBLIC_ORIGIN || 'https://cly.clymber-lab.workers.dev').origin
  const apiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : ''
  const teachingStyle = normalizeTeachingStyle(env.CLY_TEACHING_STYLE || 'moderate')
  const voiceName = VOICES.includes(env.CLY_VOICE) ? env.CLY_VOICE : DEFAULT_VOICE
  return Object.freeze({
    root: '/', mode: 'demo', publicReview: true, provider: 'gemini',
    publicOrigin, allowedOrigins: new Set([publicOrigin]), apiKey,
    textModel: env.CLY_TEXT_MODEL || 'gemini-3.5-flash-lite',
    liveModel: env.CLY_LIVE_MODEL || 'gemini-3.8-live',
    voiceName, teachingStyle, siteSecret: '', secureCookie: true,
    textTimeoutMs: 60000, voiceMaxMs: null, voiceIdleMs: voiceIdleMs(env.CLY_VOICE_IDLE_SECONDS),
    // The Learning Room reads videos only when this is "1" (transcripts cost tokens; off for now).
    roomReadsVideo: env.CLY_ROOM_READ_VIDEO === '1',
    learningRoom: env.CLY_LEARNING_ROOM !== '0',
    // A mistyped variable keeps the defaults rather than taking the review site down.
    voiceCost: orDefault(() => voiceCostConfig(env), voiceCostConfig()), dailyTokens: orDefault(() => dailyTokenBudget(env), 0),
  })
}

const orDefault = (read, fallback) => { try { return read() } catch { return fallback } }

/** CLY_VOICE_IDLE_SECONDS: quiet seconds before voice ends (default 90, 0 turns it off, 30-3600). */
export function voiceIdleMs(value) {
  if (value === undefined || value === null || String(value).trim() === '') return 90_000
  const seconds = Number(value)
  if (!Number.isInteger(seconds) || seconds < 0) return 90_000
  return seconds === 0 ? null : Math.min(3600, Math.max(30, seconds)) * 1000
}

export function readReviewerCookie(request) {
  const header = request.headers.get('cookie') || ''
  if (header.length > 8192) return null
  const values = header.split(';').map(part => part.trim()).filter(part => part.startsWith('cly_reviewer='))
  if (values.length !== 1) return null
  const value = values[0].slice('cly_reviewer='.length)
  return REVIEWER_ID.test(value) ? value : null
}

function reviewerCookie(value, maxAge = 28800) {
  return `cly_reviewer=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
}

function errorResponse(status, code, message) {
  return Response.json({ error: { code, message } }, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
}

function withHeaders(response, headers) {
  const merged = new Headers(response.headers)
  for (const [name, value] of headers) merged.append(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged })
}

/** A Learning Room result across the Durable Object boundary, where thrown errors lose their code. */
async function settle(work) {
  try { return { value: await work } } catch (error) { return { error: { code: typeof error?.code === 'string' ? error.code : 'FAILED', message: String(error?.message || 'The Learning Room failed.'), tokens: Number.isSafeInteger(error?.tokens) ? error.tokens : 0 } } }
}

/**
 * The Learning Room's Gemini side, shared by every reviewer: a video's clips are read once and
 * kept here (Durable Object storage) for all of them. Gemini calls go through GEMINI_EGRESS.
 */
export class LearningRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    const egress = env.GEMINI_EGRESS ?? null
    this.room = createLearningRoom({
      config: workerConfig(env),
      fetchImpl: (url, init) => new URL(url).hostname === 'generativelanguage.googleapis.com' ? providerFetch(url, init, egress) : fetch(url, init),
      cache: {
        get: key => ctx.storage.get(key), put: (key, value) => ctx.storage.put(key, value),
        remove: async prefix => { const keys = [...(await ctx.storage.list({ prefix })).keys()]; for (let i = 0; i < keys.length; i += 128) await ctx.storage.delete(keys.slice(i, i + 128)) },
      },
    })
  }
  check(videoId) { return settle(this.room.check(videoId)) }
  transcript(videoId, durationSec, fromSec, toSec, learnerId) { return settle(this.room.transcript(videoId, durationSec, fromSec, toSec, learnerId)) }
  quiz(request) { return settle(this.room.quiz(request)) }
  ready(videoId) { return settle(this.room.ready(videoId)) }
  /** A learner left a video: stop its work if nobody else is on it, and drop its queued preparation. */
  release(learnerId, videoId) {
    return settle((async () => {
      const stopped = await this.room.release(learnerId, videoId)
      const queue = (await this.ctx.storage.get(PREPARE_KEY)) ?? []
      // Stopped: its queued preparation goes too. Others still on it: it stays, without this learner.
      const left = stopped ? queue.filter(item => item.videoId !== videoId) : queue.map(item => (item.videoId === videoId && item.learnerId === learnerId ? { ...item, learnerId: null } : item))
      await this.ctx.storage.put(PREPARE_KEY, left)
      return stopped
    })())
  }
  /** Queues a video's preparation and returns: the alarm reads it and writes its quizzes, outliving the request. */
  prepare(videoId, durationSec, title, learnerId) {
    return settle((async () => {
      const queue = (await this.ctx.storage.get(PREPARE_KEY)) ?? []
      // A learner on it now: due at once with fresh tries, even if an earlier try left it waiting.
      const item = { videoId, durationSec, title, learnerId }
      const index = queue.findIndex(queued => queued.videoId === videoId)
      if (index >= 0) queue[index] = item; else queue.push(item)
      await this.ctx.storage.put(PREPARE_KEY, queue)
      const alarm = await this.ctx.storage.getAlarm()
      if (alarm === null || alarm > Date.now()) await this.ctx.storage.setAlarm(Date.now())
    })())
  }
  async alarm() {
    const queue = (await this.ctx.storage.get(PREPARE_KEY)) ?? []
    const index = queue.findIndex(item => (item.notBefore ?? 0) <= Date.now())
    const next = index >= 0 ? queue.splice(index, 1)[0] : null
    await this.ctx.storage.put(PREPARE_KEY, queue)
    if (next) {
      const result = await settle(this.room.prepareLesson(next.videoId, next.durationSec, next.title, next.learnerId))
      // Stopped because the learner opened another video: not a failure, so no retry.
      if (result.error && result.error.code !== 'ABORTED') {
        // Gemini's "high demand" 503s pass in minutes (17 Dec 2026): try again later, then give up.
        const tries = (next.tries ?? 0) + 1
        console.warn(JSON.stringify({ event: 'learning_room_prepare_failed', videoId: next.videoId, tries, error: String(result.error.message).slice(0, 200) }))
        if (tries < PREPARE_TRIES) {
          const latest = (await this.ctx.storage.get(PREPARE_KEY)) ?? []
          if (!latest.some(item => item.videoId === next.videoId)) latest.push({ ...next, tries, notBefore: Date.now() + PREPARE_RETRY_MS * 2 ** (tries - 1) })
          await this.ctx.storage.put(PREPARE_KEY, latest)
        }
      }
    }
    const rest = (await this.ctx.storage.get(PREPARE_KEY)) ?? []
    if (rest.length) await this.ctx.storage.setAlarm(Math.max(Date.now(), Math.min(...rest.map(item => item.notBefore ?? 0))))
  }
}
const PREPARE_KEY = 'room-prepare'
/** A failed preparation is tried again after 1, 2, 4 ... 64 minutes (about two hours in all). */
const PREPARE_TRIES = 8
const PREPARE_RETRY_MS = 60_000

/** The shared LearningRoom object as the tutor API calls it. */
function remoteLearningRoom(env) {
  const call = async work => {
    const result = await work(env.LEARNING_ROOM.getByName('shared'))
    if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code, tokens: result.error.tokens })
    return result.value
  }
  return {
    check: videoId => call(room => room.check(videoId)),
    transcript: (videoId, durationSec, fromSec, toSec, learnerId) => call(room => room.transcript(videoId, durationSec, fromSec, toSec, learnerId)),
    quiz: request => call(room => room.quiz(request)),
    prepare: (videoId, durationSec, title, learnerId) => call(room => room.prepare(videoId, durationSec, title, learnerId)),
    release: (learnerId, videoId) => call(room => room.release(learnerId, videoId)),
    ready: videoId => call(room => room.ready(videoId)),
  }
}

export class ClyReviewer extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.config = workerConfig(env)
    this.egress = env.GEMINI_EGRESS ?? null
    ctx.blockConcurrencyWhile(async () => {
      this.store = createStore(durableObjectDatabase(ctx.storage), { transactionRunner: operation => ctx.storage.transactionSync(operation) })
      this.api = createTutorApi({
        config: this.config,
        store: this.store,
        curriculum: buildDemoCurriculum(tutor15, paper, PAPER_ASSET),
        learningRoom: remoteLearningRoom(env),
        voiceTickets: durableObjectVoiceTickets(ctx.storage),
        textProvider: async (config, args) => {
          if (!config.apiKey) throw new ProviderError('GEMINI_KEY_MISSING', 'Cly’s live AI connection is not configured yet. The review site owner needs to enable it.', 503)
          return generateText(config, args, { fetchImpl: (url, init) => providerFetch(url, init, this.egress) })
        },
        liveFactory: (client, options) => attachLiveSession(client, {
          idleMs: this.config.voiceIdleMs ?? null,
          ...options,
          upstreamFactory: (url, settings) => connectUpstream(url, { ...settings, fetcher: this.egress }),
        }),
        sourceResponse: async (req, res, assetPath) => {
          const asset = env.ASSETS ? await env.ASSETS.fetch(new Request(new URL(assetPath, this.config.publicOrigin))) : null
          if (!asset?.ok) throw new AppError(404, 'NOT_FOUND', 'The source paper is unavailable.')
          res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${DEMO_PAPER_PDF}"`, 'cache-control': 'private, no-store' })
          return res.end(asset.body)
        },
      })
    })
  }

  async handleHttp(request) {
    const response = new NodeResponse(request)
    await this.api.handleRequest(nodeRequest(request), response)
    return response.toResponse()
  }

  async fetch(request) {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return this.handleHttp(request)
    let live
    let client
    try {
      live = this.api.prepareLive(nodeRequest(request), () => client?.terminate())
      const [browser, server] = Object.values(new WebSocketPair())
      server.binaryType = 'arraybuffer'
      server.accept()
      client = acceptClientSocket(server, { maxPayload: 49152 })
      live.start(client)
      return new Response(null, { status: 101, webSocket: browser })
    } catch (error) {
      live?.release()
      return error instanceof AppError
        ? errorResponse(error.status, error.code, error.message)
        : errorResponse(503, 'LIVE_UNAVAILABLE', 'Voice could not start. Please try again.')
    }
  }
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url)
      const config = workerConfig(env)
      if (url.origin !== config.publicOrigin) return errorResponse(403, 'HOST_DENIED', 'Open the shared Cly review link.')
      if (!url.pathname.startsWith(PREFIX + '/') && url.pathname !== PREFIX) {
        if (!['GET', 'HEAD'].includes(request.method)) return errorResponse(405, 'METHOD_NOT_ALLOWED', 'This method is not supported.')
        if (!env.ASSETS) return errorResponse(503, 'ASSETS_UNAVAILABLE', 'The review interface is temporarily unavailable.')
        return withHeaders(await env.ASSETS.fetch(request), SECURITY_HEADERS)
      }
      if (request.method === 'GET' && url.pathname === `${PREFIX}/health`) {
        return Response.json(publicConfig(config), { headers: { 'cache-control': 'no-store' } })
      }
      const upgrade = request.headers.get('upgrade')?.toLowerCase() === 'websocket'
      if ((request.method === 'POST' || upgrade) && request.headers.get('origin') !== config.publicOrigin) {
        return errorResponse(403, 'ORIGIN_DENIED', 'Open Cly from the shared review page.')
      }
      let reviewer = readReviewerCookie(request)
      const login = request.method === 'POST' && url.pathname === `${PREFIX}/review/login`
      if (!reviewer && login) {
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return errorResponse(415, 'JSON_REQUIRED', 'Send a JSON request.')
        if (Number(request.headers.get('content-length')) > 2048) return errorResponse(413, 'REQUEST_TOO_LARGE', 'The display name is too long.')
        reviewer = randomBytes(32).toString('base64url')
      }
      if (!reviewer) {
        return request.method === 'GET' && url.pathname === `${PREFIX}/session`
          ? Response.json({ authenticated: false, mode: 'demo', provider: 'gemini' }, { headers: { 'cache-control': 'no-store' } })
          : errorResponse(401, 'SIGN_IN_REQUIRED', 'Start your own review session before continuing.')
      }
      const stub = env.REVIEWERS.getByName(reviewer)
      if (upgrade) return await stub.fetch(request)
      let response = await stub.handleHttp(request)
      if (login && response.ok) response = withHeaders(response, [['set-cookie', reviewerCookie(reviewer)]])
      if (request.method === 'POST' && url.pathname === `${PREFIX}/logout` && response.ok) response = withHeaders(response, [['set-cookie', reviewerCookie('', 0)]])
      return response
    } catch {
      // Never log request content, cookies or provider details.
      console.error(JSON.stringify({ event: 'cly_review_request_failed' }))
      return errorResponse(500, 'INTERNAL_ERROR', 'Cly could not complete this request. Please try again.')
    }
  },
}
