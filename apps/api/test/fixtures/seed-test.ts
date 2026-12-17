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
        const payload = { id: accountId, username, name: '测试维护人员', site: '注塑', sites }
        await tx.maintenanceAccount.upsert({ where: { id: accountId }, create: { id: accountId, payload }, update: { payload } })
        const batch = { id: accountId, digest: 'synthetic-' + username, approverId: 'browser-fixture', result: {} }
        await tx.maintenanceIdentityBatch.upsert({ where: { id: batch.id }, create: batch, update: {} })
        await tx.maintenanceIdentity.upsert({ where: { maintenanceAccountId: accountId },
          create: { maintenanceAccountId: accountId, userId, batchId: batch.id, status: 'BOUND' }, update: {},
        })
        await tx.session.deleteMany({ where: { userId } })
      })
    }
  } finally {
    await prisma.$disconnect()
  }
})
