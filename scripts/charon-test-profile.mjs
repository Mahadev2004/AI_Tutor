/** Process-only launch settings. This module never reads or writes .env. */
export function startupEnvironment(env, args = []) {
  const charonTest = args.includes('--charon-test')
  const mock = args.includes('--mock')
  if (charonTest && mock) {
    throw new Error('Do not combine --charon-test with --mock. The Charon test uses real Gemini voice; start mock mode separately for API-free interface checks.')
  }
  if (!charonTest) return mock ? { ...env, CLY_PROVIDER: 'mock' } : env
  return {
    ...env,
    CLY_MODE: 'demo',
    CLY_PROVIDER: 'gemini',
    CLY_VOICE: 'Charon',
    CLY_HOST: '127.0.0.1',
    CLY_PUBLIC_ORIGIN: `http://localhost:${env.CLY_PORT || '8787'}`,
    CLY_DB_PATH: 'runtime/charon-test.sqlite',
    // Ignore development/preview origin exceptions inherited from another run.
    CLY_DEV: '0',
    CLY_UI_PREVIEW: '0',
  }
}
