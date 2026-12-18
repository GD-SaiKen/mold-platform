import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test'
import { fixturePassword } from './fixtures'

async function login(context: BrowserContext, baseURL: string, project: string, role: string) {
  const result = await context.request.post(baseURL + '/api/maintenance/auth/login', {
    headers: { Origin: new URL(baseURL).origin }, data: { username: `e2e-work-${project}-${role}`, password: fixturePassword },
  })
  expect(result.status()).toBe(200)
}
async function open(page: Page, path: string) {
  await page.goto(path)
  const site = page.getByRole('group', { name: '选择厂区' }).getByRole('button', { name: '注塑', exact: true })
  await expect(site).toBeAttached()
  if (await site.getAttribute('aria-pressed') !== 'true') await site.click()
}
async function field(page: Page, label: string, value: string) {
  await page.getByLabel(label, { exact: true }).fill(value)
}
async function save(page: Page) {
  const response = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/api/maintenance/v2/repairs/'))
  await page.getByRole('button', { name: '保存变更', exact: true }).click()
  expect((await response).status()).toBe(200)
}

test('desktopToPhone: 电脑开单与手机接单后交回电脑试模判定验收', async ({ browser, baseURL }, info) => {
  const desktop = await browser.newContext({ ...devices['Desktop Chrome'], baseURL })
  const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL })
  try {
    await login(desktop, baseURL!, info.project.name, 'reporter')
    await login(phone, baseURL!, info.project.name, 'repairer')
    const pc = await desktop.newPage()
    const mobile = await phone.newPage()
    const no = `e2e-work-${info.project.name}-${Date.now()}`
    await open(pc, '/maintenance/repairs')
    await pc.getByRole('button', { name: '新建工单', exact: true }).click()
    await field(pc, '单号', no)
    await field(pc, '模号', '0007')
    await field(pc, '品名', '真实双上下文交接')
    await field(pc, '开单日期', '2026-12-01')
    const created = pc.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/api/maintenance/v2/repairs'))
    await pc.getByRole('button', { name: '创建工单', exact: true }).click()
    const response = await created
    expect(response.status()).toBe(200)
    const { data: { id } } = await response.json()

    await open(mobile, '/maintenance/todos?q=' + encodeURIComponent(no))
    await mobile.getByRole('link', { name: '详情 ' + id, exact: true }).click()
    const claimed = mobile.waitForResponse(r => new URL(r.url()).pathname.endsWith('/claims') && r.request().method() === 'POST')
    await mobile.getByRole('button', { name: '接单', exact: true }).click()
    expect((await claimed).status()).toBe(200)
    await field(mobile, '承诺日期', '2026-12-03')
    await field(mobile, '到车间日期', '2026-12-04')
    await save(mobile)
    await expect(mobile.getByRole('dialog', { name: '工单详情' })).toContainText('待试模')

    await open(pc, '/maintenance/repairs?id=' + id)
    await field(pc, '试模日期', '2026-12-05')
    await save(pc)
    await field(pc, '确认日期', '2026-12-06')
    await pc.getByLabel('判定结果', { exact: true }).selectOption('OK')
    await save(pc)
    await expect(pc.getByRole('dialog', { name: '工单详情' })).toContainText('已结案')
    await login(desktop, baseURL!, info.project.name, 'acceptor')
    await open(pc, '/maintenance/repairs?id=' + id)
    await pc.getByLabel('验收结果', { exact: true }).selectOption('合格')
    const acceptance = pc.waitForResponse(r => new URL(r.url()).pathname.endsWith('/acceptances') && r.request().method() === 'POST')
    await pc.getByRole('button', { name: '提交验收', exact: true }).click()
    expect((await acceptance).status()).toBe(200)
    const detail = await desktop.request.get('/api/maintenance/v2/repairs/' + id, { params: { site: '注塑' } })
    const final = (await detail.json()).data
    expect(final.status).toBe('已结案')
    expect(final.acceptResult).toBe('合格')
    expect(final.log.map((entry: { actorId: string }) => entry.actorId)).toEqual(expect.arrayContaining([
      `maintenance-e2e-work-${info.project.name}-reporter`, `maintenance-e2e-work-${info.project.name}-repairer`,
    ]))
    await open(mobile, '/maintenance/todos?q=' + encodeURIComponent(no))
    await expect(mobile.getByRole('link', { name: '详情 ' + id, exact: true })).toHaveCount(0)
    await open(pc, '/maintenance/molds?moldNo=0007')
    await open(pc, '/maintenance/molds?q=' + encodeURIComponent(no))
    await pc.getByRole('link', { name: '追溯 0007', exact: true }).click()
    await expect(pc.getByRole('link', { name: '详情 ' + id, exact: true })).toBeVisible()
  } finally {
    await desktop.close()
    await phone.close()
  }
})

test('changed-only 与 409 草稿核对后按最新版本保存且不覆盖未编辑字段', async ({ page, context, baseURL }, info) => {
  await login(context, baseURL!, info.project.name, 'reporter')
  const headers = { Origin: new URL(baseURL!).origin }
  const created = await context.request.post('/api/maintenance/v2/repairs', {
    headers, data: { site: '注塑', openDate: '2026-12-01', no: `e2e-conflict-${info.project.name}-${Date.now()}`, moldNo: '0007', partName: '冲突草稿回归' },
  })
  expect(created.status()).toBe(200)
  const { data: { id } } = await created.json()
  await login(context, baseURL!, info.project.name, 'repairer')
  expect((await context.request.post(`/api/maintenance/v2/repairs/${id}/claims`, {
    headers, data: { site: '注塑', version: 1 },
  })).status()).toBe(200)
  await open(page, '/maintenance/todos?id=' + id)
  await expect(page.getByLabel('承诺日期', { exact: true })).toBeVisible()
  await field(page, '到车间日期', '2026-12-09')

  // 真实并发写入，浏览器仍持有 version 2；未编辑的承诺日期必须保留服务器值。
  expect((await context.request.patch(`/api/maintenance/v2/repairs/${id}`, {
    headers, data: { site: '注塑', version: 2, replyDate: '2026-12-08' },
  })).status()).toBe(200)
  const stale = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/maintenance/v2/repairs/${id}`)
  const latest = page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/maintenance/v2/repairs/${id}`)
  await page.getByRole('button', { name: '保存变更', exact: true }).click()
  const conflictResponse = await stale
  expect(conflictResponse.status()).toBe(409)
  expect(conflictResponse.request().postDataJSON()).toEqual({ site: '注塑', version: 2, arriveDate: '2026-12-09' })
  expect((await (await latest).json()).data.version).toBe(3)
  const comparison = page.getByRole('alert', { name: '版本冲突' })
  await expect(comparison).toContainText('草稿已保留')
  await expect(comparison).toContainText('arriveDate')
  await expect(comparison).toContainText('2026-12-09')
  await expect(page.getByLabel('到车间日期', { exact: true })).toHaveValue('2026-12-09')
  await page.getByRole('button', { name: '已核对，使用最新版本' }).click()
  await expect(page.getByLabel('承诺日期', { exact: true })).toHaveValue('2026-12-08')
  await expect(page.getByLabel('到车间日期', { exact: true })).toHaveValue('2026-12-09')
  const reread = page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/maintenance/v2/repairs/${id}`)
  const refreshedTodos = page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/maintenance/v2/todos')
  const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/maintenance/v2/repairs/${id}`)
  await page.getByRole('button', { name: '保存变更', exact: true }).click()
  const savedResponse = await saved
  expect(savedResponse.status()).toBe(200)
  expect(savedResponse.request().postDataJSON()).toEqual({ site: '注塑', version: 3, arriveDate: '2026-12-09' })
  const final = (await (await reread).json()).data
  expect(final.version).toBe(4)
  expect(final.replyDate).toBe('2026-12-08')
  expect(final.arriveDate).toBe('2026-12-09')
  expect((await refreshedTodos).status()).toBe(200)
  await expect(comparison).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: '工单详情' })).toContainText('待试模')
})

test('plan-cell: 计划日期单元格只提交编辑字段', async ({ page, context, baseURL }, info) => {
  const headers = { Origin: new URL(baseURL!).origin }
  await login(context, baseURL!, info.project.name, 'reporter')
  const no = `e2e-plan-${info.project.name}-${Date.now()}`
  const created = await context.request.post('/api/maintenance/v2/repairs', {
    headers, data: { site: '注塑', no, moldNo: no + '-mold', openDate: '2026-12-01', partName: '计划与人员贯通' },
  })
  expect(created.status()).toBe(200)
  const { data: { id } } = await created.json()
  await login(context, baseURL!, info.project.name, 'planner')
  await open(page, '/maintenance/plans?q=' + encodeURIComponent(no))
  const cell = page.getByLabel('企划要求日期 ' + id, { exact: true })
  await expect(cell).toBeVisible()
  await cell.fill('2026-12-20')
  const patch = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/maintenance/v2/repairs/${id}`)
  await cell.press('Enter')
  const updated = await patch
  expect(updated.status()).toBe(200)
  expect(updated.request().postDataJSON()).toEqual({ site: '注塑', version: 1, reqDate: '2026-12-20' })
  await expect(cell).toHaveValue('2026-12-20')
})

test('plan-cell409: 行内日期冲突保留草稿并核对最新版本重试，不覆盖其他日期', async ({ page, context, baseURL }, info) => {
  const headers = { Origin: new URL(baseURL!).origin }
  await login(context, baseURL!, info.project.name, 'reporter')
  const no = `e2e-plan409-${info.project.name}-${Date.now()}`
  const created = await context.request.post('/api/maintenance/v2/repairs', {
    headers, data: { site: '注塑', no, openDate: '2026-12-01', partName: '行内冲突' },
  })
  expect(created.status()).toBe(200)
  const { data: { id } } = await created.json()
  await login(context, baseURL!, info.project.name, 'planner')
  await open(page, '/maintenance/plans?q=' + encodeURIComponent(no))
  const cell = page.getByLabel('企划要求日期 ' + id, { exact: true })
  await cell.fill('2026-12-20')
  expect((await context.request.patch('/api/maintenance/v2/repairs/' + id, {
    headers, data: { site: '注塑', version: 1, reqDate: '2026-12-19' },
  })).status()).toBe(200)
  const conflict = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname.endsWith('/' + id))
  await cell.press('Enter')
  expect((await conflict).status()).toBe(409)
  await expect(cell).toHaveValue('2026-12-20')
  const comparison = page.getByRole('alert', { name: '版本冲突' })
  await expect(comparison).toContainText('2026-12-19')
  await expect(comparison).toContainText('2026-12-20')
  await page.getByRole('button', { name: '已核对，使用最新版本' }).click()
  const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname.endsWith('/' + id))
  await cell.press('Enter')
  const result = await saved
  expect(result.status()).toBe(200)
  expect(result.request().postDataJSON()).toEqual({ site: '注塑', version: 2, reqDate: '2026-12-20' })
  await expect(comparison).toHaveCount(0)
  const final = (await (await context.request.get('/api/maintenance/v2/repairs/' + id, { params: { site: '注塑' } })).json()).data
  expect(final.version).toBe(3)
  expect(final.reqDate).toBe('2026-12-20')
})

test('personnel-ID: 显式ID派工后独立手机本人待办及权限贯通', async ({ page, context, browser, baseURL }, info) => {
  const headers = { Origin: new URL(baseURL!).origin }
  await login(context, baseURL!, info.project.name, 'reporter')
  const no = `e2e-personnel-${info.project.name}-${Date.now()}`
  const created = await context.request.post('/api/maintenance/v2/repairs', {
    headers, data: { site: '注塑', no, moldNo: no + '-mold', openDate: '2026-12-01', partName: '人员贯通' },
  })
  expect(created.status()).toBe(200)
  const { data: { id } } = await created.json()
  await login(context, baseURL!, info.project.name, 'dispatcher')
  await open(page, '/maintenance/plans?id=' + id)
  const repairerId = `maintenance-e2e-work-${info.project.name}-repairer`
  const reporterId = `maintenance-e2e-work-${info.project.name}-reporter`
  await page.getByRole('region', { name: '工单操作', exact: true }).getByLabel('维修人', { exact: true }).selectOption(repairerId)
  const assignment = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/maintenance/v2/repairs/${id}`)
  await page.getByRole('button', { name: '保存变更', exact: true }).click()
  const assigned = await assignment
  expect(assigned.status()).toBe(200)
  expect(assigned.request().postDataJSON()).toEqual({ site: '注塑', version: 1, repairerId })
  await login(context, baseURL!, info.project.name, 'acceptor')
  await open(page, '/maintenance/plans?id=' + id)
  await page.getByRole('region', { name: '工单操作', exact: true }).getByLabel('确认人', { exact: true }).selectOption(reporterId)
  const confirmation = page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/maintenance/v2/repairs/${id}`)
  await page.getByRole('button', { name: '保存变更', exact: true }).click()
  const confirmed = await confirmation
  expect(confirmed.status()).toBe(200)
  expect(confirmed.request().postDataJSON()).toEqual({ site: '注塑', version: 2, confirmerId: reporterId })
  const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL })
  try {
    await login(phone, baseURL!, info.project.name, 'repairer')
    const mobile = await phone.newPage()
    await open(mobile, '/maintenance/todos?q=' + encodeURIComponent(no))
    await mobile.getByRole('link', { name: '详情 ' + id, exact: true }).click()
    await expect(mobile.getByLabel('承诺日期', { exact: true })).toBeVisible()
    const server = (await (await phone.request.get('/api/maintenance/v2/repairs/' + id, { params: { site: '注塑' } })).json()).data
    expect(server.repairerId).toBe(repairerId)
    expect(server.confirmerId).toBe(reporterId)
  } finally { await phone.close() }
})

test('mold-trace: 按模归集计数后钻取原始工单历史', async ({ page, context, baseURL }, info) => {
  const headers = { Origin: new URL(baseURL!).origin }
  await login(context, baseURL!, info.project.name, 'reporter')
  const no = `e2e-mold-${info.project.name}-${Date.now()}`
  const created = await context.request.post('/api/maintenance/v2/repairs', {
    headers, data: { site: '注塑', no, moldNo: no + '-mold', openDate: '2026-12-01', partName: '归集追溯' },
  })
  expect(created.status()).toBe(200)
  const { data: { id } } = await created.json()
  await open(page, '/maintenance/molds?q=' + encodeURIComponent(no))
  await expect(page.getByLabel('工单数 ' + no + '-mold', { exact: true })).toHaveText('1')
  await page.getByRole('link', { name: '追溯 ' + no + '-mold', exact: true }).click()
  await expect(page.getByRole('link', { name: '详情 ' + id, exact: true })).toBeVisible()
  await page.getByRole('link', { name: '详情 ' + id, exact: true }).click()
  await expect(page.getByRole('dialog', { name: '工单详情' })).toContainText('归集追溯')
})

test('读者无写入口且压铸计划不能代填', async ({ page, context, baseURL }, info) => {
  await login(context, baseURL!, info.project.name, 'reader')
  await open(page, '/maintenance/repairs')
  await expect(page.getByRole('button', { name: '新建工单', exact: true })).toHaveCount(0)
  expect((await context.request.post('/api/maintenance/v2/repairs', {
    headers: { Origin: new URL(baseURL!).origin }, data: { site: '注塑', partName: '禁止开单' },
  })).status()).toBe(403)
  await login(context, baseURL!, info.project.name, 'planner')
  await page.goto('/maintenance/plans')
  await page.getByRole('group', { name: '选择厂区' }).getByRole('button', { name: '压铸', exact: true }).click()
  await expect(page.getByRole('heading', { name: '修模计划' })).toBeVisible()
  await expect(page.getByRole('button', { name: '保存计划', exact: true })).toHaveCount(0)
})
