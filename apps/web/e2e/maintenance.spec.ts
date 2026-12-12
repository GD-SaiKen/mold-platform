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
  expect(crossSite.status()).toBe(404)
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
