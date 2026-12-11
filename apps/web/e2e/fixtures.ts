import { expect, type Page } from '@playwright/test'

export const fixturePassword = 'browser-fixture-password'

export async function signIn(page: Page, username: string, password = fixturePassword) {
  await page.getByLabel('用户名', { exact: true }).fill(username)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

export async function expectWrite(page: Page, pathname: RegExp, action: () => Promise<void>) {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => pathname.test(new URL(candidate.url()).pathname) &&
      ['POST', 'PATCH', 'DELETE'].includes(candidate.request().method())),
    action(),
  ])
  expect(response.status()).toBe(200)
  return (await response.json()).data
}
