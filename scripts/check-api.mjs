import { loadLocalEnv, loadConfig } from '../server/config.mjs'
import { safeProviderError } from '../server/provider.mjs'

// Metadata-only probe. It does not send questions/audio or prove live inference.
try {
  loadLocalEnv()
  const config = loadConfig()
  if (!config.apiKey) throw new Error('Add GEMINI_API_KEY to .env first.')
  for (const model of [config.textModel, config.liveModel]) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, {
      headers: { 'x-goog-api-key': config.apiKey }, redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    await response.body?.cancel()
    if (!response.ok) throw safeProviderError(response.status)
    console.log(`${model}: metadata access succeeded.`)
  }
  console.log('This checks model metadata access only. Use the test page for a real explanation and microphone session; those consume your project quota.')
} catch (error) {
  // Fetch failures can include a URL. Show only known authored errors.
  console.error(error?.name === 'ProviderError' || /^(Add GEMINI|CLY_|GEMINI_|Site mode|Demo mode)/.test(error?.message || '') ? error.message : 'Could not check Gemini model access. Check the internet connection and server configuration.')
  process.exitCode = 1
}
