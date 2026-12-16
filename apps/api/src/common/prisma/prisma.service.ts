import type { Pool, PoolClient } from 'pg'

import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'

const READY_DEADLINE_MS = 2500

/** 由 Prisma 适配器创建并关闭连接池，就绪探针借用同一连接池。 */
class ProbePrismaPg extends PrismaPg {
  pool?: Pool

  override async connect() {
    const connection = await super.connect()
    this.pool = connection.underlyingDriver()
    return connection
  }
}

function positiveTimeout(name: string, fallback: number) {
  const raw = process.env[name]
  if (!raw) return fallback
  const timeout = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isInteger(timeout) || timeout < 100 || timeout > 60_000) {
    throw new Error(name + ' 必须是 100 至 60000 毫秒之间的整数')
  }
  return timeout
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly configured: boolean
  private readonly probeAdapter: ProbePrismaPg
  private probe?: Promise<boolean>

  constructor() {
    const connectionString = process.env.NODE_ENV === 'test'
      ? process.env.TEST_DATABASE_URL
      : process.env.DATABASE_URL
    const development = !['production', 'test'].includes(process.env.NODE_ENV ?? '')
    const adapter = new ProbePrismaPg({
      connectionString: connectionString ?? 'postgresql://127.0.0.1:1/unconfigured',
      connectionTimeoutMillis: positiveTimeout('DB_CONNECTION_TIMEOUT_MS', development ? 5000 : 1500),
      options: '-c timezone=UTC',
    })
    super({
      adapter,
      transactionOptions: { maxWait: positiveTimeout('DB_TRANSACTION_MAX_WAIT_MS', development ? 6000 : 2000) },
    })
    this.probeAdapter = adapter
    this.configured = Boolean(connectionString)
  }

  isReady(): Promise<boolean> {
    if (!this.configured) return Promise.resolve(false)
    return this.probe ??= this.checkPool()
  }

  /** 探针复用业务池，一次在途且处理超时后才到手的连接。 */
  private checkPool() {
    let client: PoolClient | undefined
    let expired = false
    return new Promise<boolean>((resolve) => {
      const deadline = setTimeout(() => {
        expired = true
        if (client) {
          client.release(true)
          client = undefined
        }
        resolve(false)
      }, READY_DEADLINE_MS)
      void this.$connect().then(() => this.probeAdapter.pool?.connect()).then(async (connection) => {
        if (!connection) return false
        if (expired) {
          connection.release()
          return false
        }
        client = connection
        await client.query('SELECT 1')
        return !expired
      }).then(resolve, () => {
        if (client) {
          client.release(true)
          client = undefined
        }
        resolve(false)
      }).finally(() => {
        clearTimeout(deadline)
        client?.release()
        this.probe = undefined
      })
    })
  }

  async onModuleDestroy() {
    await this.$disconnect()
  }
}
