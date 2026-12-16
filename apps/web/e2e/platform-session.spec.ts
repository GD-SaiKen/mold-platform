import { expect, test, type Page } from '@playwright/test'
import { fixturePassword } from './fixtures'

async function loginOldPage(page: Page, username: string, password: string) {
  await page.locator('#lgUser').fill(username)
  await page.locator('#lgPwd').fill(password)
  await page.locator('#lgBtn').click()
  await expect(page.locator('#app')).toBeVisible()
}

test('uses one password with two platform cookies and independent logout', async ({ page, baseURL }, info) => {
  const credentials = { username: 'e2e-unified-' + info.project.name, password: fixturePassword }
  const headers = { Origin: new URL(baseURL!).origin }
  const mold = '/api/auth'
  const maintenance = '/api/maintenance/auth'
  const login = async (base: string) => page.request.post(base + '/login', { headers, data: credentials })
  const status = async (base: string) => (await page.request.get(base + '/me')).status()
  expect((await login(mold)).status()).toBe(200)
  expect(await status(maintenance)).toBe(401)
  const maintenanceLogin = await login(maintenance)
  expect(maintenanceLogin.status()).toBe(200)
  expect(await maintenanceLogin.json()).toMatchObject({ data: { id: 'maintenance-' + credentials.username, sites: ['注塑'] } })
  const cookies = await page.context().cookies()
  expect(cookies).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'mold_session', httpOnly: true }),
    expect.objectContaining({ name: 'maintenance_session', httpOnly: true, path: '/api/maintenance' }),
  ]))
  expect((await page.request.post(maintenance + '/logout', { headers })).status()).toBe(200)
  expect(await status(maintenance)).toBe(401)
  expect(await status(mold)).toBe(200)
  expect((await login(maintenance)).status()).toBe(200)
  expect((await page.request.post(mold + '/logout', { headers })).status()).toBe(200)
  expect(await status(mold)).toBe(401)
  expect(await status(maintenance)).toBe(200)
})

test('recovers a withdrawn site without replaying login or deleting the maintenance session', async ({ page }, info) => {
  const paths: string[] = []
  await page.goto('/repair.html')
  await page.evaluate(() => localStorage.setItem('rp_site', '压铸'))
  await page.reload()
  page.on('request', req => {
    const url = new URL(req.url())
    if (/\/api\/maintenance\/(login|me|bootstrap)$/.test(url.pathname)) {
      paths.push(url.pathname.split('/').pop() + ':' + (url.searchParams.get('site') ?? ''))
    }
  })
  await loginOldPage(page, 'e2e-unified-' + info.project.name, fixturePassword)
  expect(paths).toEqual(['login:', 'bootstrap:压铸', 'me:', 'bootstrap:注塑'])
  expect(await page.evaluate(() => localStorage.getItem('rp_site'))).toBe('注塑')
  expect(await page.evaluate(() => Boolean(localStorage.getItem('rp_token')))).toBe(true)
})

test('keeps the session when sign-out disconnects and legacy password change asks for sign-in', async ({ page, baseURL }, info) => {
  const username = 'e2e-unified-' + info.project.name
  const newPassword = 'browser-fixture-updated-password'
  const headers = { Origin: new URL(baseURL!).origin }
  const mold = '/api/auth'
  await page.goto('/repair.html')
  await loginOldPage(page, username, fixturePassword)
  await page.route('**/api/maintenance/logout', route => route.abort('failed'))
  await page.locator('#btnOut').click()
  await expect(page.locator('#toast')).toContainText('先核对')
  await expect(page.locator('#app')).toBeVisible()
  expect(await page.evaluate(() => Boolean(localStorage.getItem('rp_token')))).toBe(true)
  await page.unroute('**/api/maintenance/logout')
  expect((await page.request.post(mold + '/login', { headers, data: { username, password: fixturePassword } })).status()).toBe(200)
  await page.locator('#btnPwd').click()
  await expect(page.locator('#modalHost')).toContainText('新密码（至少 8 位）')
  await page.locator('#pOld').fill(fixturePassword)
  await page.locator('#pNew').fill(newPassword)
  await page.locator('#pNew2').fill(newPassword)
  await page.getByRole('button', { name: '确认修改' }).click()
  await expect(page.locator('#lgUser')).toBeVisible()
  expect((await page.request.get(mold + '/me')).status()).toBe(401)
  expect(await page.evaluate(() => localStorage.getItem('rp_token'))).toBeNull()
  const oldLogin = await page.request.post('/api/maintenance/login', { headers, data: { username, password: fixturePassword } })
  expect(oldLogin.status()).toBe(401)
  await loginOldPage(page, username, newPassword)
})

test('applies a pending legacy sign-out even when a site recovery starts first', async ({ page }) => {
  await page.goto('/repair.html')
  await loginOldPage(page, 'e2e-maintenance-reader', fixturePassword)
  let releaseOrders!: () => void
  let releaseLogout!: () => void
  const orders = new Promise<void>(resolve => { releaseOrders = resolve })
  const logout = new Promise<void>(resolve => { releaseLogout = resolve })
  await page.route('**/api/maintenance/repairs?**', async route => {
    await orders
    await route.fulfill({ status: 403, json: { code: 'SITE_FORBIDDEN', error: '厂区已变更' } })
  })
  await page.route('**/api/maintenance/logout', async route => {
    await logout
    await route.continue()
  })
  try {
    if (await page.locator('#menuBtn').isVisible()) await page.locator('#menuBtn').click()
    const orderRequest = page.waitForRequest('**/api/maintenance/repairs?**')
    await page.locator('#nav [data-v="ledger"]').click()
    await orderRequest
    const logoutRequest = page.waitForRequest('**/api/maintenance/logout')
    await page.locator('#btnOut').click()
    await logoutRequest
    const recovery = page.waitForResponse('**/api/maintenance/me?**')
    releaseOrders()
    expect((await recovery).status()).toBe(200)
    releaseLogout()
    await expect(page.locator('#lgUser')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('rp_token'))).toBeNull()
  } finally {
    releaseOrders()
    releaseLogout()
  }
})

test('clears the visible legacy work area if no maintenance site remains authorized', async ({ page }) => {
  await page.goto('/repair.html')
  await loginOldPage(page, 'e2e-maintenance-reader', fixturePassword)
  await page.route('**/api/maintenance/repairs?**', route => route.fulfill({
    status: 403, json: { code: 'MAINTENANCE_ACCESS_REVOKED', error: '没有维护平台准入' },
  }))
  if (await page.locator('#menuBtn').isVisible()) await page.locator('#menuBtn').click()
  await page.locator('#nav [data-v="ledger"]').click()
  await expect(page.locator('#lgStatus')).toContainText('没有维护平台准入')
  await expect(page.locator('#app')).toBeHidden()
  await expect(page.locator('#view')).toBeEmpty()
})

test('takes an expired new-mold password form back to sign-in', async ({ page, baseURL }) => {
  const headers = { Origin: new URL(baseURL!).origin }
  const login = await page.request.post('/api/auth/login', { headers,
    data: { username: 'e2e-admin', password: fixturePassword },
  })
  expect(login.status()).toBe(200)
  await page.goto('/change-password')
  await expect(page.getByRole('heading', { name: '修改密码' })).toBeVisible()
  expect((await page.request.post('/api/auth/logout', { headers })).status()).toBe(200)
  await page.locator('#old-password').fill(fixturePassword)
  await page.locator('#new-password').fill('browser-fixture-updated-password')
  await page.locator('#confirm-password').fill('browser-fixture-updated-password')
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page).toHaveURL(/\/login(?:\?|$)/)
})
