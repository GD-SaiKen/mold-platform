import { expect, test, type Page, type Route } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fixturePassword } from './fixtures'

const summaryPath = '**/api/maintenance/v2/ledger-summary?**'
const profilePath = '**/api/maintenance/auth/me'

test('pageWithoutSummary: 翻至末页、保留详情深链并导出全部筛选结果', async ({ page, baseURL }, info) => {
  const username = 'e2e-maintenance-dual-' + info.project.name
  const headers = { Origin: new URL(baseURL!).origin }
  const data = { username, password: fixturePassword }
  expect((await page.request.post('/api/maintenance/auth/login', { headers, data })).status()).toBe(200)
  const legacyLogin = await page.request.post('/api/maintenance/login', { headers, data })
  expect(legacyLogin.status()).toBe(200)
  const { token } = await legacyLogin.json()
  const legacyHeaders = { Authorization: 'Bearer ' + token }
  const filters = { site: '注塑', q: 'e2e-ledger-', dept: '测试台账部门', from: '2026-10-01', to: '2026-10-31', missing: 'mold', status: '待接单' }
  const legacy = await page.request.get('/api/maintenance/repairs', { params: { ...filters, limit: 60 }, headers: legacyHeaders })
  const { repairs } = await legacy.json()
  expect(repairs).toHaveLength(43)

  let summaries = 0
  await page.route(summaryPath, route => {
    summaries++
    return route.fulfill({ status: 503, json: { code: 503, message: '汇总暂不可用' } })
  })
  await page.goto('/maintenance/repairs?' + new URLSearchParams({
    q: filters.q, mine: 'dept', month: '2026-10', missing: 'mold', status: '待接单',
  }))
  await chooseSite(page, '注塑')
  await expect(page.getByRole('alert')).toContainText('汇总暂不可用')
  const links = page.getByRole('link', { name: /^详情 e2e-ledger-/ })
  await expect(links).toHaveCount(20)
  const visibleRows = await links.allTextContents()
  expect(visibleRows).toHaveLength(20)

  const ids: string[] = []
  for (const count of [20, 20, 3]) {
    await expect(links).toHaveCount(count)
    const hrefs = await links.evaluateAll(elements => elements.map(el => (el as HTMLAnchorElement).href))
    ids.push(...hrefs.map(href => new URL(href).searchParams.get('id')!))
    if (count === 20) {
      const previousId = ids[ids.length - count]
      await page.getByRole('button', { name: /next page|下一页/i }).click()
      await expect(page.getByRole('link', { name: '详情 ' + previousId, exact: true })).toHaveCount(0)
    }
  }
  expect(ids).toEqual(repairs.map(({ id }: { id: string }) => id))
  expect(summaries).toBe(1)

  const selected = ids.at(-1)!
  await page.getByRole('link', { name: '详情 ' + selected, exact: true }).click()
  const detail = page.getByRole('dialog', { name: '工单详情' })
  await expect(detail).toContainText(selected)
  const legacyDetail = await page.request.get('/api/maintenance/repairs/' + selected, { params: { site: '注塑' }, headers: legacyHeaders })
  const legacyBody = await legacyDetail.json()
  expect(legacyBody.log).toHaveLength(1)
  await expect(detail).toContainText(legacyBody.log[0].action)
  await expect(detail).toContainText('字段权限')
  await page.reload()
  await expect(detail).toContainText(selected)
  await detail.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(links).toHaveCount(3)
  await expect(page).toHaveURL(/page=3/)

  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 CSV' }).click()
  const csv = (await readFile((await (await downloading).path())!, 'utf8')).split('\r\n')
  const [header, ...rows] = csv
  expect(rows.map(line => line.split(',')[0])).toEqual(ids)
  const legacyCsv = await page.request.get('/api/maintenance/export.csv', { params: filters, headers: legacyHeaders })
  const [legacyHeader, ...legacyRows] = (await legacyCsv.text()).split('\r\n')
  expect(header).toBe('\uFEFF工单ID,' + legacyHeader.slice(1))
  expect(legacyRows).toEqual([...rows.slice(1), rows[0]].map(line => line.slice(line.indexOf(',') + 1)))

  await chooseSite(page, '压铸')
  await expect(links).toHaveCount(1)
  await expect(links.first()).toHaveAccessibleName('详情 e2e-ledger-43')
  await links.first().click()
  const bookmark = page.url()
  const freshTab = await page.context().newPage()
  try {
    await freshTab.goto(bookmark)
    await expect(freshTab.getByRole('dialog', { name: '工单详情' })).toContainText('e2e-ledger-43')
    await expect(freshTab.getByRole('button', { name: '压铸', exact: true })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await freshTab.close()
  }
})

test('禁止访问深链指定的厂区，选择授权厂区后才加载工单', async ({ page, baseURL }, info) => {
  const username = 'e2e-unified-' + info.project.name
  const headers = { Origin: new URL(baseURL!).origin }
  expect((await page.request.post('/api/maintenance/auth/login', {
    headers, data: { username, password: fixturePassword },
  })).status()).toBe(200)
  const requestSites: (string | null)[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/maintenance/v2/repairs')) requestSites.push(url.searchParams.get('site'))
  })
  await page.goto('/maintenance/repairs?' + new URLSearchParams({ site: '压铸', id: 'e2e-ledger-43', q: 'e2e-ledger-' }))
  await expect(page.getByRole('alert')).toContainText('无权访问链接中的厂区')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(requestSites).toEqual([])
  await chooseSite(page, '注塑')
  await expect(page.getByRole('link', { name: '详情 e2e-ledger-00' })).toBeVisible()
  expect(requestSites).toEqual(['注塑'])
})

function pauseResponse() {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  return { wait, release }
}

function chooseSite(page: Page, site: string) {
  return page.getByRole('button', { name: site, exact: true }).click()
}

function visibleSummarySites(page: Page) {
  return page.getByRole('region', { name: '当前厂区汇总' }).getByRole('heading').allTextContents()
}

function requestSite(route: Route) {
  return new URL(route.request().url()).searchParams.get('site')
}

test('lateSiteResponse: 注塑迟到结果和 401 都不会替换压铸或退出维护', async ({ page, baseURL }, info) => {
  const username = 'e2e-maintenance-dual-' + info.project.name
  const moldLogin = await page.request.post('/api/auth/login', {
    headers: { Origin: new URL(baseURL!).origin }, data: { username, password: fixturePassword },
  })
  expect(moldLogin.status()).toBe(200)

  await page.goto('/maintenance/repairs?source=bookmark')
  await expect(page).toHaveURL(/\/maintenance\/login\?next=/)
  await page.getByLabel('用户名').fill(username)
  await page.getByLabel('密码', { exact: true }).fill(fixturePassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/maintenance\/repairs\?source=bookmark$/)

  for (const status of [200, 401]) {
    const slow = pauseResponse()
    const holdInjection = async (route: Route) => {
      if (requestSite(route) !== '注塑') return route.continue()
      await slow.wait
      if (status === 200) return route.continue()
      await route.fulfill({ status, json: { code: status, message: '旧厂区会话失效' } })
    }
    await page.route(summaryPath, holdInjection)
    try {
      const started = page.waitForRequest(request => request.url().includes('ledger-summary') &&
        new URL(request.url()).searchParams.get('site') === '注塑')
      await chooseSite(page, '注塑')
      await started
      await chooseSite(page, '压铸')
      await expect.poll(() => visibleSummarySites(page)).toEqual(['压铸'])
      const finished = page.waitForResponse(response => response.url().includes('ledger-summary') &&
        new URL(response.url()).searchParams.get('site') === '注塑')
      slow.release()
      expect((await finished).status()).toBe(status)
      await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
      const visibleSites = await visibleSummarySites(page)
      expect(visibleSites).toEqual(['压铸'])
      await expect(page.getByText('旧厂区会话失效')).toHaveCount(0)
    } finally {
      slow.release()
      await page.unroute(summaryPath, holdInjection)
    }
  }

  await page.reload()
  await expect.poll(() => visibleSummarySites(page)).toEqual(['压铸'])

  let disconnect = true
  await page.route(summaryPath, route => {
    if (disconnect && requestSite(route) === '注塑') {
      disconnect = false
      return route.fulfill({ status: 503, json: { code: 503, message: '维护服务暂不可用' } })
    }
    return route.continue()
  })
  await chooseSite(page, '注塑')
  await expect(page.getByRole('alert')).toContainText('维护服务暂不可用')
  expect(await visibleSummarySites(page)).toEqual([])
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect.poll(() => visibleSummarySites(page)).toEqual(['注塑'])

  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page).toHaveURL(/\/maintenance\/login$/)
  await page.goto('/molds')
  await expect(page).toHaveURL(/\/molds$/)
})

test('撤权后先隐藏数据，身份查询 503 时可重试', async ({ page, baseURL }, info) => {
  const username = 'e2e-maintenance-dual-' + info.project.name
  const headers = { Origin: new URL(baseURL!).origin }
  expect((await page.request.post('/api/maintenance/auth/login', {
    headers, data: { username, password: fixturePassword },
  })).status()).toBe(200)
  await page.goto('/maintenance/')
  await chooseSite(page, '注塑')
  await expect.poll(() => visibleSummarySites(page)).toEqual(['注塑'])

  const profile = pauseResponse()
  await page.route(profilePath, async route => {
    await profile.wait
    await route.fulfill({ status: 503, json: { code: 503, message: '身份服务暂不可用' } })
  })
  await page.route(summaryPath, route => route.fulfill({
    status: 403, json: { code: 403, message: '厂区授权已变更' },
  }))
  try {
    const recovery = page.waitForRequest(profilePath)
    await chooseSite(page, '压铸')
    await recovery
    expect(await visibleSummarySites(page)).toEqual([])
    await expect(page.getByRole('link', { name: '工单台账' })).toHaveCount(0)
    profile.release()
    await expect(page.getByRole('alert')).toContainText('身份服务暂不可用')
    await page.unroute(profilePath)
    await page.unroute(summaryPath)
    await page.getByRole('button', { name: '重试', exact: true }).click()
    await chooseSite(page, '注塑')
    await expect.poll(() => visibleSummarySites(page)).toEqual(['注塑'])
  } finally {
    profile.release()
  }
})

test('首次修改密码后重新登录，跨平台 next 回到维护首页', async ({ page }, info) => {
  const username = 'e2e-maintenance-first-' + info.project.name
  const newPassword = 'browser-maintenance-updated-password'
  await page.goto('/maintenance/login?next=/molds')
  await page.getByLabel('用户名').fill(username)
  await page.getByLabel('密码', { exact: true }).fill(fixturePassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/maintenance\/change-password\?next=/)
  await page.getByLabel('当前密码').fill(fixturePassword)
  await page.getByLabel('新密码', { exact: true }).fill(newPassword)
  await page.getByLabel('确认新密码').fill(newPassword)
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page).toHaveURL(/\/maintenance\/login\?next=/)
  expect((await page.request.get('/api/maintenance/auth/me')).status()).toBe(401)
  await page.getByLabel('用户名').fill(username)
  await page.getByLabel('密码', { exact: true }).fill(newPassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/maintenance\/?$/)
  await expect.poll(() => visibleSummarySites(page)).toEqual(['注塑'])
})

test('退出收到撤权 403 时立即隐藏厂区并重新核对身份', async ({ page, baseURL }, info) => {
  const username = 'e2e-maintenance-dual-' + info.project.name
  const headers = { Origin: new URL(baseURL!).origin }
  expect((await page.request.post('/api/maintenance/auth/login', {
    headers, data: { username, password: fixturePassword },
  })).status()).toBe(200)
  await page.goto('/maintenance')
  await chooseSite(page, '注塑')
  await expect.poll(() => visibleSummarySites(page)).toEqual(['注塑'])

  const profile = pauseResponse()
  const forbidden = { status: 403, json: { code: 403, message: '没有维护平台准入' } }
  await page.route('**/api/maintenance/auth/logout', route => route.fulfill(forbidden))
  await page.route(profilePath, async route => {
    await profile.wait
    await route.fulfill(forbidden)
  })
  try {
    await page.getByRole('button', { name: '退出登录' }).click()
    await expect(page.getByRole('link', { name: '工单台账' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: '当前厂区汇总' })).toHaveCount(0)
    profile.release()
    await expect(page).toHaveURL(/\/maintenance\/login$/)
  } finally {
    profile.release()
  }
})
