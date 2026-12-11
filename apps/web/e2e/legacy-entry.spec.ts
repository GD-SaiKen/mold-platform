import { expect, test } from '@playwright/test'
import { fixturePassword, signIn } from './fixtures'

test('legacy mold entry keeps its destination through forced password change', async ({ page }) => {
  await page.goto('/index.html')
  await expect(page).toHaveURL(/\/login\?next=\/molds/)
  await signIn(page, 'e2e-first-login')
  await expect(page.getByRole('heading', { name: '修改密码' })).toBeVisible()
  const password = 'browser-fixture-changed'
  await page.getByLabel('当前密码', { exact: true }).fill(fixturePassword)
  await page.getByLabel('新密码', { exact: true }).fill(password)
  await page.getByLabel('确认新密码', { exact: true }).fill(password)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await signIn(page, 'e2e-first-login', password)
  await expect(page).toHaveURL(/\/molds$/)
})

test('legacy repair entry reaches the authenticated repair ledger', async ({ page }) => {
  await page.goto('/repair.html')
  await signIn(page, 'e2e-reporter')
  await expect(page).toHaveURL(/\/repairs$/)
  await expect(page.getByRole('button', { name: '新增报修' })).toBeVisible()
})
