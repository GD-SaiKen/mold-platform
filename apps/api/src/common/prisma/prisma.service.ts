import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly configured: boolean

  constructor() {
    const connectionString = process.env.NODE_ENV === 'test'
      ? process.env.TEST_DATABASE_URL
      : process.env.DATABASE_URL
    super({ adapter: new PrismaPg({
      connectionString: connectionString ?? 'postgresql://127.0.0.1:1/unconfigured',
      connectionTimeoutMillis: 1500,
      options: '-c timezone=UTC',
    }) })
    this.configured = Boolean(connectionString)
  }

  async isReady(): Promise<boolean> {
    if (!this.configured) return false
    try {
      await this.$queryRaw`SELECT 1`
      return true
    } catch {
      return false
    }
  }

  async onModuleDestroy() {
    await this.$disconnect()
  }
}
