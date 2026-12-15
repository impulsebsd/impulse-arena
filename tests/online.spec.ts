import { devices, expect, test, type Browser, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const SERVER = 'http://127.0.0.1:8787'
const SHOTS = '/opt/cursor/artifacts'
const iphone = devices['iPhone 13']

function arena(query = '', server = SERVER) {
  const params = new URLSearchParams(query)
  params.set('server', server)
  return `/impulse-arena/?${params.toString()}`
}

async function phone(browser: Browser) {
  const context = await browser.newContext({
    ...iphone,
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await context.newPage()
  return { context, page }
}

async function phase(page: Page) {
  return page.evaluate(() => window.__ARENA__?.net?.phase() ?? '')
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true })
})

test('two clients cover rooms, reconnect, and the phone lobby', async ({ browser }) => {
  test.setTimeout(120_000)
  const host = await phone(browser)
  const page = host.page
  await page.goto(arena())
  await page.locator('#btn-coop').click()
  await expect(page.locator('#net-form')).toBeVisible()
  await expect(page.locator('.net-mode.selected')).toHaveText('Co-op')
  const selected = await page.locator('.net-mode.selected').evaluate((el) => {
    const style = getComputedStyle(el)
    return { color: style.color, background: style.backgroundColor, height: el.getBoundingClientRect().height }
  })
  expect(selected.color).toBe('rgb(214, 242, 92)')
  expect(selected.background).toBe('rgb(92, 26, 28)')
  expect(selected.height).toBeGreaterThanOrEqual(56)
  const idle = await page.locator('.net-mode:not(.selected)').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(idle).toBe('rgb(36, 28, 26)')
  await page.screenshot({ path: `${SHOTS}/lobby-modes-phone.png` })

  await page.locator('#net-name').fill('Ada')
  await page.locator('#net-create').click()
  await expect(page.locator('#net-code-out')).toHaveText(/^[A-Z0-9]{5}$/)
  await expect(page.locator('#net-wait')).toContainText('Waiting for players…')
  await expect(page.locator('#net-count')).toHaveText('1 of 4')
  await expect(page.locator('#net-copy-code')).toBeVisible()
  await expect(page.locator('#net-share')).toBeVisible()
  const codeBox = await page.locator('#net-copy-code').boundingBox()
  expect(codeBox!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: `${SHOTS}/lobby-waiting-phone.png` })

  await page.locator('#net-copy-code').click()
  await expect(page.locator('#net-toast')).toHaveText('Code copied.')
  const code = (await page.locator('#net-code-out').textContent())!.trim()
  const link = await page.locator('#net-link').inputValue()
  expect(link).toContain(`room=${code}`)

  await page.evaluate(() => window.__ARENA__!.net!.hold!(true))
  const dropped = await page.evaluate(() => window.__ARENA__!.net!.drop!())
  expect(dropped).toBe(true)
  await expect(page.locator('#net-re')).toContainText('Reconnecting…')
  await expect(page.locator('#net-start')).toHaveText('Connection lost')
  await expect(page.locator('#net-start')).toBeDisabled()
  await page.screenshot({ path: `${SHOTS}/lobby-reconnecting-phone.png` })
  await page.evaluate(() => window.__ARENA__!.net!.hold!(false))
  await expect(page.locator('#net-start')).toHaveText('Start match', { timeout: 8_000 })
  await expect(page.locator('#net-start')).toBeEnabled()
  await expect.poll(() => page.evaluate(() => window.__ARENA__?.net?.connected?.() ?? false)).toBe(true)

  const guest = await phone(browser)
  await guest.context.addInitScript(() => localStorage.setItem('impulse-arena-name', 'Cy'))
  const guestPage = await guest.context.newPage()
  await guestPage.goto(link)
  await expect(guestPage.locator('#net-room')).toBeVisible()
  await expect(guestPage.locator('#net-players')).toContainText('Cy')
  await expect(page.locator('#net-count')).toHaveText('2 of 4')
  await expect(page.locator('#net-players')).toContainText('Cy')
  await page.locator('#net-start').click()
  await expect.poll(() => phase(page)).toBe('play')
  await expect.poll(() => phase(guestPage)).toBe('play')
  await guest.context.close()
  await host.context.close()

  const dmHost = await phone(browser)
  const dmGuest = await phone(browser)
  await dmHost.page.goto(arena())
  await dmHost.page.locator('#btn-dm').click()
  await dmHost.page.locator('.net-mode[data-mode="dm"]').click()
  await dmHost.page.locator('#net-name').fill('Ada')
  await dmHost.page.locator('#net-create').click()
  await expect(dmHost.page.locator('#net-code-out')).toHaveText(/^[A-Z0-9]{5}$/)
  await expect(dmHost.page.locator('#net-count')).toHaveText('1 of 8')
  const dmLink = await dmHost.page.locator('#net-link').inputValue()
  await dmGuest.context.addInitScript(() => localStorage.setItem('impulse-arena-name', 'Cy'))
  const dmGuestPage = await dmGuest.context.newPage()
  await dmGuestPage.goto(dmLink)
  await expect(dmHost.page.locator('#net-count')).toHaveText('2 of 8')
  await dmHost.page.locator('#net-start').click()
  await expect.poll(() => phase(dmHost.page)).toBe('play')
  await expect.poll(() => phase(dmGuestPage)).toBe('play')
  await dmGuest.context.close()
  await dmHost.context.close()

  const quickA = await phone(browser)
  const quickB = await phone(browser)
  await quickA.page.goto(arena())
  await quickA.page.locator('#btn-coop').click()
  await quickA.page.locator('#net-name').fill('Ada')
  await quickA.page.locator('#net-quick').click()
  await expect(quickA.page.locator('#net-code-out')).toHaveText(/^[A-Z0-9]{5}$/)
  const quickCode = (await quickA.page.locator('#net-code-out').textContent())!.trim()
  await quickB.page.goto(arena())
  await quickB.page.locator('#btn-coop').click()
  await quickB.page.locator('#net-name').fill('Cy')
  await quickB.page.locator('#net-quick').click()
  await expect(quickB.page.locator('#net-code-out')).toHaveText(quickCode)
  await expect(quickA.page.locator('#net-players')).toContainText('Cy')
  await quickA.context.close()
  await quickB.context.close()

  const bad = await phone(browser)
  await bad.page.goto(arena())
  await bad.page.locator('#btn-coop').click()
  await bad.page.locator('#net-name').fill('Ada')
  await bad.page.locator('#net-code').fill('ZZZZZ')
  await bad.page.locator('#net-join').click()
  await expect(bad.page.locator('#net-alert')).toHaveText("That room doesn't exist or has expired. Check the code.")
  await expect(bad.page.locator('#net-alert')).not.toContainText('wrangler')
  await expect(bad.page.locator('#net-room')).toBeHidden()
  await expect(bad.page.locator('#net-form')).toBeVisible()
  await bad.page.locator('#net-alert').scrollIntoViewIfNeeded()
  await bad.page.screenshot({ path: `${SHOTS}/lobby-bad-code-phone.png` })

  const offline = await phone(browser)
  await offline.page.goto(arena('', 'http://127.0.0.1:9'))
  await offline.page.locator('#btn-coop').click()
  await offline.page.locator('#net-name').fill('Ada')
  await offline.page.locator('#net-create').click()
  await expect(offline.page.locator('#net-alert')).toContainText("The room server couldn't be reached.")
  await expect(offline.page.locator('#net-alert')).toContainText('wrangler dev on port 8787')
  await expect(offline.page.locator('#net-retry-form')).toBeVisible()
  await expect(offline.page.locator('#net-room')).toBeHidden()

  const named = await phone(browser)
  await named.page.goto(arena('room=QQQQQ'))
  await expect(named.page.locator('#net-name')).toBeFocused()
  await expect(named.page.locator('#net-code')).toHaveValue('QQQQQ')
  await expect(named.page.locator('#net-room')).toBeHidden()

  await bad.context.close()
  await offline.context.close()
  await named.context.close()
})
