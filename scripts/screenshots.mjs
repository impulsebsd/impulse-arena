import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const base = process.env.SHOT_URL ?? 'http://127.0.0.1:4173/impulse-arena/'
const out = '/opt/cursor/artifacts'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ args: ['--use-angle=swiftshader'] })

async function shoot(name, contextOptions, run) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    ...contextOptions,
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.addInitScript(() => localStorage.clear())
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => (window.__ARENA__?.snapshot().ready ?? false) && (window.__ARENA__?.snapshot().frame ?? 0) > 8)
  await run(page)
  await page.screenshot({ path: `${out}/${name}.png` })
  console.log(name, errors.length ? errors : 'ok')
  await context.close()
}

await shoot('title', {}, async (page) => {
  await page.waitForTimeout(400)
})

await shoot('gameplay', {}, async (page) => {
  await page.evaluate(() => window.__ARENA__.pose('wave'))
  await page.waitForTimeout(250)
})

await shoot('boss', {}, async (page) => {
  await page.evaluate(() => window.__ARENA__.pose('boss'))
  await page.waitForTimeout(400)
})

for (const name of ['skitter', 'caster', 'bulwark', 'warden']) {
  await shoot(name, {}, async (page) => {
    await page.evaluate((kind) => window.__ARENA__.pose(kind), name)
    await page.waitForTimeout(400)
  })
}

await shoot(
  'phone-landscape',
  { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  async (page) => {
    await page.evaluate(() => window.__ARENA__.pose('wave'))
    await page.waitForTimeout(250)
  },
)

await shoot(
  'phone-portrait',
  { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  async (page) => {
    await page.waitForTimeout(200)
  },
)

await browser.close()
