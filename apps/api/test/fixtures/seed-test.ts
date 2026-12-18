import { PrismaPg } from '@prisma/adapter-pg'
import bcrypt from 'bcryptjs'
import { expect, it } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'

it('seeds synthetic users in the browser test database', async () => {
  const connectionString = process.env.E2E_DATABASE_URL
  if (!connectionString || !/_browser_test$/.test(new URL(connectionString).pathname)) {
    throw new Error('E2E_DATABASE_URL must identify a dedicated *_browser_test database')
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
  const passwordHash = await bcrypt.hash('browser-fixture-password', 4)
  const accounts = [
    { username: 'e2e-admin', displayName: '测试管理员', admin: true },
    { username: 'e2e-reporter', displayName: '测试报修人' },
    { username: 'e2e-team', displayName: '测试钳工', repairTeam: true, roles: ['模钳工'],
      supervisorRoles: ['模钳工'] },
    { username: 'e2e-first-login', displayName: '测试首次登录', mustChangePassword: true },
  ]
  try {
    for (const account of accounts) {
      const { id } = await prisma.user.upsert({
        where: { username: account.username }, create: { ...account, passwordHash },
        update: { ...account, passwordHash, mustChangePassword: account.mustChangePassword ?? false },
      })
      await prisma.session.deleteMany({ where: { userId: id } })
    }
    expect(await prisma.user.count({ where: { username: { in: accounts.map(({ username }) => username) } } })).toBe(accounts.length)
    for (const account of [
      { id: 'e2e-maintenance-admin', admin: true, site: '注塑', title: '主管' },
      { id: 'e2e-maintenance-reader', admin: false, site: '压铸', title: '员工' },
    ]) {
      const payload = { ...account, username: account.id, passwordHash, name: account.id,
        role: account.title, roles: [], dept: '制造工程' }
      await prisma.maintenanceAccount.upsert({
        where: { id: account.id }, create: { id: account.id, payload }, update: { payload },
      })
      await prisma.maintenanceSession.deleteMany({ where: { userId: account.id } })
    }
    const projects = ['desktop', 'mobile']
    for (const { username, sites, mustChangePassword } of projects.flatMap(project => [
      { username: 'e2e-unified-' + project, sites: ['注塑'], mustChangePassword: false },
      { username: 'e2e-maintenance-dual-' + project, sites: ['注塑', '压铸'], mustChangePassword: false },
      { username: 'e2e-maintenance-first-' + project, sites: ['注塑'], mustChangePassword: true },
    ])) {
      await prisma.$transaction(async (tx) => {
        const accountId = 'maintenance-' + username
        const { id: userId } = await tx.user.upsert({ where: { username },
          create: { username, displayName: '测试统一账号', passwordHash, mustChangePassword },
          update: { passwordHash, mustChangePassword },
        })
        const payload = { id: accountId, username, name: '测试维护人员', site: '注塑', sites,
          ...(username.includes('-dual-') ? { dept: '测试台账部门' } : {}) }
        await tx.maintenanceAccount.upsert({ where: { id: accountId }, create: { id: accountId, payload }, update: { payload } })
        const batch = { id: accountId, digest: 'synthetic-' + username, approverId: 'browser-fixture', result: {} }
        await tx.maintenanceIdentityBatch.upsert({ where: { id: batch.id }, create: batch, update: {} })
        await tx.maintenanceIdentity.upsert({ where: { maintenanceAccountId: accountId },
          create: { maintenanceAccountId: accountId, userId, batchId: batch.id, status: 'BOUND' }, update: {},
        })
        await tx.session.deleteMany({ where: { userId } })
      })
    }
    for (const project of projects) {
      for (const role of ['reporter', 'repairer', 'dispatcher', 'planner', 'acceptor', 'reader']) {
        const username = `e2e-work-${project}-${role}`
        const id = 'maintenance-' + username
        const user = await prisma.user.upsert({ where: { username },
          create: { username, displayName: username, passwordHash }, update: { passwordHash, mustChangePassword: false } })
        const wr = role === 'reporter' || role === 'acceptor' ? '制工' : role === 'repairer' || role === 'dispatcher' ? '模房' : role === 'planner' ? '计划' : ''
        const payload = { id, name: username, sites: ['注塑', '压铸'], siteScopeExplicit: true,
          wr, wrYz: wr, dept: role === 'reader' ? '查阅' : '制造工程', ...(role === 'acceptor' ? { title: '主管' } : {}) }
        await prisma.maintenanceAccount.upsert({ where: { id }, create: { id, payload }, update: { payload } })
        await prisma.maintenanceIdentityBatch.upsert({ where: { id },
          create: { id, approverId: 'browser-fixture', digest: id, result: {} }, update: {} })
        await prisma.maintenanceIdentity.upsert({ where: { maintenanceAccountId: id },
          create: { maintenanceAccountId: id, userId: user.id, batchId: id, status: 'BOUND' }, update: { status: 'BOUND' } })
      }
    }
    for (const index of Array.from({ length: 44 }, (_, i) => i)) {
      const id = 'e2e-ledger-' + String(index).padStart(2, '0')
      const payload = {
        id, no: id, site: index === 43 ? '压铸' : '注塑', openDate: index === 0 ? '2026-10-01' : '2026-10-02',
        priority: index === 0 ? '特急' : '普通', dept: '测试台账部门', reporter: '测试维护人员',
        log: [{ action: '测试台账历史', by: '测试维护人员', at: '2026-10-02T01:00:00Z' }],
      }
      await prisma.maintenanceOrder.upsert({ where: { id }, create: { id, payload }, update: { payload } })
    }
  } finally {
    await prisma.$disconnect()
  }
})
