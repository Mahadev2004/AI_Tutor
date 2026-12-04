import { TEACHING_STYLES } from './teaching-style.mjs'

/** Runtime-neutral constants shared by the Node service and the Cloudflare Worker. */
export const VERSION = '1.12.0'
export const VOICES = Object.freeze(['Charon', 'Puck', 'Kore', 'Aoede', 'Fenrir', 'Zephyr', 'Achernar'])

/** The health response. It never contains the API key or any secret. */
export function publicConfig(config) {
  return {
    ok: true, version: VERSION, mode: config.mode, provider: config.provider, keyConfigured: Boolean(config.apiKey),
    textModel: config.textModel, liveModel: config.liveModel, voices: VOICES, voiceName: config.voiceName,
    teachingStyle: config.teachingStyle ?? 'moderate', teachingStyles: TEACHING_STYLES,
    ...(config.publicReview ? { reviewMode: true, geminiConfigured: Boolean(config.apiKey) } : {}),
  }
}
