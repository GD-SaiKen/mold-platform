import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { expectWrite, signIn } from './fixtures'

test('fills a stage on a phone and preserves a stale draft until refresh', async ({ browser, page, baseURL }) => {
  await page.goto('/molds')
  await signIn(page, 'e2e-admin')
  await page.getByRole('button', { name: '新建模具' }).click()
  await page.getByLabel('模具编码', { exact: true }).fill('PHONE-' + randomUUID().slice(0, 8))
  await page.getByLabel('机种', { exact: true }).fill('手机验收')
  const mold = await expectWrite(page, /\/api\/molds$/, () => page.getByRole('button', { name: '保存', exact: true }).click())
  const detailPath = '/molds/' + mold.id
  await expect(page).toHaveURL(new RegExp(detailPath + '$'))
  await page.getByRole('button', { name: /S30 到料/ }).click()
  await page.getByLabel('到料进度', { exact: true }).fill('60')
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: process.env.E2E_SELF_SIGNED === '1' })
  try {
    const another = await context.newPage()
    await another.goto(detailPath)
    await signIn(another, 'e2e-admin')
    await another.getByRole('button', { name: /S30 到料/ }).click()
    await another.getByLabel('到料进度', { exact: true }).fill('40')
    await expectWrite(another, /\/stages\/S30$/, () => another.getByRole('button', { name: '保存到料', exact: true }).click())
    let attempts = 0
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().endsWith('/stages/S30')) attempts++
    })
    await page.getByRole('button', { name: '保存到料', exact: true }).click()
    await expect(page.getByRole('button', { name: '刷新工序' })).toBeVisible()
    await expect(page.getByLabel('到料进度', { exact: true })).toHaveValue('60')
    expect(attempts).toBe(1)
    await page.getByRole('button', { name: '刷新工序' }).click()
    await expect(page.getByRole('button', { name: '保存到料', exact: true })).toBeEnabled()
    expect(attempts).toBe(1)
    await expectWrite(page, /\/stages\/S30$/, () => page.getByRole('button', { name: '保存到料', exact: true }).click())
  } finally {
    await context.close().catch(() => undefined)
  }
})
