import { test, expect } from '@playwright/test'

async function login(page, name = 'Aditi') {
  await page.goto('/')
  await page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Cly', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message for Cly' })).toBeEnabled()
}
async function newChat(page) {
  const button = page.getByRole('button', { name: 'New chat', exact: true })
  if (await button.isEnabled()) { await button.click(); await expect(page.getByRole('button', { name: 'Explain this question', exact: true })).toBeVisible() }
}
async function trackMicrophone(page) {
  await page.addInitScript(() => {
    window.__micTracks = []
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints)
      window.__micTracks.push(...stream.getTracks())
      return stream
    }
  })
}

test('desktop retains Cly, saves answer and progress, reloads, and isolates profiles', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await login(page)
  await newChat(page)
  await page.getByRole('button', { name: 'Explain this question', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('Answer: 18')
  await page.getByRole('textbox', { name: 'Message for Cly' }).fill('Why can b minus c be one variable?')
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('without finding b and c separately')
  await page.getByRole('button', { name: 'Understood', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Understood', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'My progress', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('Understanding is self-reported')
  await page.reload()
  await expect(page.getByRole('log')).toContainText('Answer: 18')
  await expect(page.getByRole('button', { name: 'Understood', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.screenshot({ path: 'test-results/cly-desktop.png', fullPage: true })
  await page.getByRole('button', { name: 'Rohan', exact: true }).click()
  await expect(page.getByRole('log')).not.toContainText('Answer: 18')
  await expect(page.getByRole('button', { name: 'Understood', exact: true })).toHaveAttribute('aria-pressed', 'false')
  expect(errors).toEqual([])
})

test('mobile question and tutor are usable without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, 'Rohan')
  await page.getByRole('combobox', { name: 'Current question', exact: true }).selectOption('q02')
  await expect(page.getByRole('heading', { name: 'Permutations and combinations', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Give me a hint', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('mock checks the hint flow')
  await expect(page.getByRole('textbox', { name: 'Message for Cly' })).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.screenshot({ path: 'test-results/cly-mobile.png', fullPage: true })
})

test('simulated Live voice traverses real browser capture, relay, playback, summary and cleanup', async ({ page }) => {
  await trackMicrophone(page)
  await login(page)
  await page.getByRole('button', { name: 'Talk to Cly', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('Both equations use b and c through their difference')
  expect(await page.evaluate(() => window.__micTracks.some(track => track.readyState === 'live'))).toBe(true)
  await page.getByRole('button', { name: 'My progress', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('Understanding is self-reported')
  await page.getByRole('button', { name: 'End voice', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Talk to Cly', exact: true })).toBeEnabled()
  expect(await page.evaluate(() => window.__micTracks.every(track => track.readyState === 'ended'))).toBe(true)
  await page.reload()
  await expect(page.getByRole('log')).toContainText('Both equations use b and c through their difference')
})

test('question switch stops live microphone and cannot display old question transcript', async ({ page }) => {
  await trackMicrophone(page)
  await login(page)
  await page.getByRole('button', { name: 'Talk to Cly', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('Both equations use b and c through their difference')
  await page.getByRole('combobox', { name: 'Current question', exact: true }).selectOption('q03')
  await expect(page.getByRole('heading', { name: 'Progressions', exact: true })).toBeVisible()
  await expect(page.getByRole('log')).not.toContainText('Both equations use b and c through their difference')
  expect(await page.evaluate(() => window.__micTracks.every(track => track.readyState === 'ended'))).toBe(true)
})

test('safe key error is visible and closes an already opened microphone', async ({ page }) => {
  await trackMicrophone(page)
  await login(page)
  await page.route('**/voice-ticket', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'GEMINI_KEY_MISSING', message: 'Set GEMINI_API_KEY on the server and restart Cly.' } }) }))
  await page.getByRole('button', { name: 'Talk to Cly', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Set GEMINI_API_KEY on the server')
  expect(await page.evaluate(() => window.__micTracks.length > 0 && window.__micTracks.every(track => track.readyState === 'ended'))).toBe(true)
})

test('separate test page works and truthfully leaves manual assessments untested', async ({ page }) => {
  await page.goto('/test-cly.html')
  await page.getByRole('button', { name: 'Check connection', exact: true }).click()
  await expect(page.locator('#diagnostics')).toContainText('Service: available')
  await expect(page.locator('.check')).toHaveCount(10)
  expect(await page.locator('.check select').evaluateAll(nodes => nodes.every(node => node.value === 'pending'))).toBe(true)
  await expect(page.getByRole('link', { name: 'Open Cly tutor', exact: true })).toHaveAttribute('href', '/')
})
