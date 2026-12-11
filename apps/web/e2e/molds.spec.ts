import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { expectWrite, signIn } from './fixtures'

test('creates and assigns a mold, fills a stage, and downloads the workbook and CSV', async ({ page }) => {
  await page.goto('/molds')
  await signIn(page, 'e2e-admin')
  await page.getByRole('button', { name: '新建模具' }).click()
  const code = 'E2E-' + randomUUID().slice(0, 8)
  await page.getByLabel('模具编码', { exact: true }).fill(code)
  await page.getByLabel('机种', { exact: true }).fill('桌面验收')
  await page.getByRole('combobox', { name: '模钳工', exact: true }).press('ArrowDown')
  await page.getByRole('option', { name: '测试钳工' }).click()
  await expectWrite(page, /\/api\/molds$/, () => page.getByRole('button', { name: '保存', exact: true }).click())
  await expect(page.getByRole('heading', { name: code + ' · 桌面验收' })).toBeVisible()
  await expect(page.getByText('测试钳工', { exact: true })).toBeVisible()
  await expect(page.locator('.stage-grid__row')).toHaveCount(21)
  await page.getByLabel('到料进度', { exact: true }).fill('25')
  await expectWrite(page, /\/stages\/S30$/, () => page.getByRole('button', { name: '保存到料', exact: true }).click())
  await expect(page.getByLabel('到料进度', { exact: true })).toHaveValue('25')
  await page.getByRole('link', { name: '新模达成率' }).click()
  const [excel] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 Excel 周报' }).click()])
  expect(excel.suggestedFilename()).toBe('新模进度周报.xlsx')
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出当前 CSV' }).click()])
  expect(csv.suggestedFilename()).toBe('新模达成率-month.csv')
})
