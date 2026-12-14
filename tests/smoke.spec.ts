import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.clear())
})

test('title, drill, and a live wave run without console errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto('/impulse-arena/')
  await expect(page.getByRole('heading', { name: 'Arena' })).toBeVisible()
  await expect(page.locator('#view')).toBeVisible()
  const manifest = await page.request.get('/impulse-arena/manifest.webmanifest')
  expect(manifest.ok()).toBeTruthy()

  await page.getByRole('button', { name: /Flue/ }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.locator('#sens').fill('1.4')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  const stored = await page.evaluate(() => localStorage.getItem('impulse-arena-settings-v1'))
  expect(stored).toContain('flue')

  await page.getByRole('button', { name: 'Drop in' }).click()
  await expect(page.locator('#drill')).toBeVisible()
  await page.getByRole('button', { name: 'Skip drill' }).click()
  await page.waitForFunction(() => {
    const snap = window.__ARENA__?.snapshot()
    return Boolean(snap && snap.mode === 'playing' && snap.phase !== 'drill' && snap.frame > 10)
  })

  const before = await page.evaluate(() => {
    const snap = window.__ARENA__!.snapshot()
    return { x: snap.x, z: snap.z, ammo: snap.ammo, frame: snap.frame }
  })
  await page.evaluate(() => window.__ARENA__!.command({ moveZ: 1, seconds: 0.55 }))
  await page.waitForTimeout(700)
  await page.evaluate(() => window.__ARENA__!.command({ fire: true, seconds: 0.35 }))
  await page.waitForTimeout(500)
  const after = await page.evaluate(() => window.__ARENA__!.snapshot())
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.35)
  expect(after.ammo).toBeLessThan(before.ammo)
  expect(after.frame).toBeGreaterThan(before.frame)

  await page.evaluate(() => window.__ARENA__!.snapshot())
  await page.keyboard.press('KeyP')
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible()
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.locator('#hud')).toBeVisible()

  const noisy = errors.filter((line) => !/favicon|Download the React DevTools/i.test(line))
  expect(noisy).toEqual([])
})

test('phone landscape shows touch controls', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => localStorage.clear())
  await page.goto('/impulse-arena/')
  await page.getByRole('button', { name: 'Drop in' }).click()
  await page.getByRole('button', { name: 'Skip drill' }).click()
  await page.waitForFunction(() => window.__ARENA__?.snapshot().mode === 'playing')
  const fire = page.locator('#btn-fire')
  await expect(fire).toBeVisible()
  const box = await fire.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.width).toBeGreaterThanOrEqual(44)
  expect(box!.height).toBeGreaterThanOrEqual(44)
  expect(box!.x + box!.width).toBeLessThanOrEqual(844)
  expect(box!.y + box!.height).toBeLessThanOrEqual(390)
  expect(errors).toEqual([])
  await context.close()
})
