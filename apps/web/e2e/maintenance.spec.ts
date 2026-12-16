import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { fixturePassword } from './fixtures'

async function openView(page: Page, view: string) {
  if (await page.locator('#menuBtn').isVisible()) await page.locator('#menuBtn').click()
  await page.locator('#nav [data-v="' + view + '"]').click()
}

test('repair entry uses the production maintenance login on desktop and mobile', async ({ page }) => {
  await page.goto('/repair.html')
  await expect(page).toHaveTitle('生产模具维护平台')
  await expect(page.locator('#lgUser')).toBeVisible()
  await expect(page.locator('#lgBtn')).toBeVisible()
  await expect(page.locator('#lgVer')).toContainText('版本 20')
  await page.getByRole('link', { name: '新模进度平台' }).click()
  await expect(page.getByRole('heading', { name: '新模进度填报平台' })).toBeVisible()
  await page.getByRole('link', { name: '生产模具维护平台' }).click()
  await expect(page.locator('#lgUser')).toBeVisible()
})

test('maintenance keeps the original site picker, ledger form and spreadsheet exports', async ({ page }) => {
  const orderNo = 'PARITY-' + randomUUID().slice(0, 8)
  await page.goto('/repair')
  await page.locator('#lgUser').fill('e2e-maintenance-admin')
  await page.locator('#lgPwd').fill(fixturePassword)
  await page.locator('#lgBtn').click()
  await page.locator('.site-card[data-s="注塑"]').click()
  await expect(page.locator('#pageTitle')).toHaveText('工作台')
  await openView(page, 'ledger')
  await page.locator('#fNew').click()
  await page.locator('#nNo').fill(orderNo)
  await page.locator('#nMoldNo').fill('M-' + orderNo)
  await page.locator('#nDefect').fill('维修原版浏览器验收')
  const [created] = await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/maintenance/repairs' &&
      response.request().method() === 'POST'),
    page.locator('button[onclick="submitNew()"]').click(),
  ])
  expect(created.status()).toBe(200)
  const { repair } = await created.json()
  expect(repair).toMatchObject({ no: orderNo, moldNo: 'M-' + orderNo, site: '注塑' })
  const reader = await page.request.post('/api/maintenance/login', {
    headers: { Origin: new URL(page.url()).origin },
    data: { username: 'e2e-maintenance-reader', password: fixturePassword },
  })
  expect(reader.status()).toBe(200)
  const { token } = await reader.json()
  const crossSite = await page.request.get('/api/maintenance/repairs/' + repair.id + '?site=注塑', {
    headers: { Authorization: 'Bearer ' + token },
  })
  expect(crossSite.status()).toBe(403)
  expect(await crossSite.json()).toMatchObject({ code: 'SITE_FORBIDDEN' })
  const ownScope = await page.request.get('/api/maintenance/repairs/' + repair.id, {
    headers: { Authorization: 'Bearer ' + token },
  })
  expect(ownScope.status()).toBe(404)
  await page.locator('#view tr').filter({ hasText: orderNo }).click()
  await expect(page.locator('#drawer')).toHaveClass(/\bon\b/)
  await page.locator('#dClose').click()
  await openView(page, 'week')
  await expect(page.locator('#pageTitle')).toHaveText('计划日期')
  await openView(page, 'report')
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.locator('#rpXlsx').click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^生产模具维护报表-.*\.xlsx$/)
  expect(await download.failure()).toBeNull()
})

test('maintenance restores a session after bootstrap fails without repeating login', async ({ page }) => {
  let first = true
  const requests: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/maintenance/')) requests.push(path.split('/').pop()!)
  })
  await page.route('**/api/maintenance/bootstrap?**', async (route) => {
    if (!first) return route.continue()
    first = false
    await route.fulfill({ status: 503, json: { message: '服务暂未就绪' } })
  })
  await page.goto('/repair')
  await page.locator('#lgUser').fill('e2e-maintenance-reader')
  await page.locator('#lgPwd').fill(fixturePassword)
  await page.locator('#lgBtn').click()
  await expect(page.getByText('重试加载')).toBeVisible()
  await page.getByText('重试加载').click()
  await expect(page.locator('#app')).toBeVisible()
  await expect(page.locator('#view')).toContainText('在修单量')
  expect(requests).toEqual(['login', 'bootstrap', 'bootstrap', 'stats'])
})

test('forced password change keeps the session and resumes initialization', async ({ page }) => {
  let changed = false
  await page.route('**/api/maintenance/bootstrap?**', async (route) => {
    if (changed) return route.continue()
    await route.fulfill({ status: 403, json: { code: 'PWD_CHANGE_REQUIRED', error: '首次登录请先修改密码' } })
  })
  await page.route('**/api/maintenance/changepwd?**', async (route) => {
    changed = true
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto('/repair')
  await page.locator('#lgUser').fill('e2e-maintenance-reader')
  await page.locator('#lgPwd').fill(fixturePassword)
  await page.locator('#lgBtn').click()
  await expect(page.locator('#modalHost')).toContainText('首次登录必须修改初始密码')
  await expect(page.locator('#app')).toBeHidden()
  await page.locator('#pOld').fill(fixturePassword)
  await page.locator('#pNew').fill('new-browser-fixture-password')
  await page.locator('#pNew2').fill('new-browser-fixture-password')
  await page.getByRole('button', { name: '确认修改' }).click()
  await expect(page.locator('#app')).toBeVisible()
  await expect(page.locator('#view')).toContainText('在修单量')
  expect(changed).toBe(true)
})

test('ledger opens before its summary and both order lists request only the selected page', async ({ page }) => {
  const calls: URLSearchParams[] = []
  let releaseSummary!: () => void
  const waitSummary = new Promise<void>((resolve) => { releaseSummary = resolve })
  await page.route('**/api/maintenance/summary?**', async (route) => {
    await waitSummary
    await route.fulfill({ status: 503, json: { message: '服务暂未就绪' } })
  })
  await page.route('**/api/maintenance/repairs?**', async (route) => {
    const params = new URL(route.request().url()).searchParams
    calls.push(params)
    const offset = Number(params.get('offset'))
    await route.fulfill({ json: { total: 103, limit: 25, offset, repairs: [{
      id: 'page-fixture', no: '分页工单-' + offset, status: '待接单', sla: {},
    }] } })
  })
  try {
    await page.goto('/repair')
    await page.locator('#lgUser').fill('e2e-maintenance-reader')
    await page.locator('#lgPwd').fill(fixturePassword)
    await page.locator('#lgBtn').click()
    await expect(page.locator('#app')).toBeVisible()
    await openView(page, 'ledger')
    await expect(page.locator('#ledgerTable')).toContainText('分页工单-0')
    await page.getByRole('button', { name: '下一页' }).click()
    await expect(page.locator('#ledgerTable')).toContainText('分页工单-25')
    expect(calls.map((params) => [params.get('limit'), params.get('offset')])).toEqual([['25', '0'], ['25', '25']])
  } finally {
    releaseSummary()
  }
  await openView(page, 'mine')
  await expect(page.locator('#myTable')).toContainText('分页工单-0')
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.locator('#myTable')).toContainText('分页工单-25')
  expect(calls.at(-1)?.get('mine')).toBe('1')
})

test('a late page response cannot replace newer ledger filters', async ({ page }) => {
  let releasePrevious!: () => void
  const previousResponse = new Promise<void>((resolve) => { releasePrevious = resolve })
  await page.route('**/api/maintenance/repairs?**', async (route) => {
    const params = new URL(route.request().url()).searchParams
    const offset = Number(params.get('offset'))
    const keyword = params.get('q')
    if (offset === 25) await previousResponse
    await route.fulfill({ json: { total: 103, limit: 25, offset, repairs: [{
      id: 'page-fixture', no: keyword || '分页工单-' + offset, status: '待接单', sla: {},
    }] } })
  })
  try {
    await page.goto('/repair')
    await page.locator('#lgUser').fill('e2e-maintenance-reader')
    await page.locator('#lgPwd').fill(fixturePassword)
    await page.locator('#lgBtn').click()
    await expect(page.locator('#app')).toBeVisible()
    await openView(page, 'ledger')
    await expect(page.locator('#ledgerTable')).toContainText('分页工单-0')
    await page.getByRole('button', { name: '下一页' }).click()
    await page.locator('#fQ').fill('新筛选')
    await expect(page.locator('#ledgerTable')).toContainText('新筛选')
    const response = page.waitForResponse((res) => new URL(res.url()).searchParams.get('offset') === '25')
    releasePrevious()
    await (await response).finished()
    await expect(page.locator('#pager')).toContainText('第 1 / 5 页')
    await expect(page.locator('#ledgerTable')).toContainText('新筛选')
  } finally {
    releasePrevious()
  }
})
