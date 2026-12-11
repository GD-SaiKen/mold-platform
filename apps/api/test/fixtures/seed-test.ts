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
  } finally {
    await prisma.$disconnect()
  }
})
