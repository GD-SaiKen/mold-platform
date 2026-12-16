import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { config } from 'dotenv'
import pg from 'pg'

const { Client } = pg
const require = createRequire(import.meta.url)
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const prismaCliPath = require.resolve('prisma/build/index.js')
const supportedProtocols = new Set(['postgres:', 'postgresql:'])

export function databaseTarget(databaseUrl) {
  let parsed
  try {
    parsed = new URL(databaseUrl)
  } catch {
    throw new Error('DATABASE_URL 必须是合法的 postgresql:// 连接串')
  }
  if (!supportedProtocols.has(parsed.protocol)) {
    throw new Error('DATABASE_URL 必须使用 postgresql:// 或 postgres:// 协议')
  }

  const encodedName = parsed.pathname.replace(/^\//, '')
  const databaseName = decodeURIComponent(encodedName)
  if (!databaseName) throw new Error('DATABASE_URL 必须包含数据库名称')

  parsed.pathname = '/postgres'
  return { databaseName, adminUrl: parsed.toString() }
}

export async function ensureDatabase({
  databaseUrl,
  createClient = (configuration) => new Client(configuration),
  log = console.log,
}) {
  const { databaseName, adminUrl } = databaseTarget(databaseUrl)
  const client = createClient({ connectionString: adminUrl, connectionTimeoutMillis: 5000 })
  try {
    try {
      await client.connect()
    } catch {
      throw new Error('开发数据库连接失败，请检查 PostgreSQL 或 SSH 隧道')
    }
    const existing = await client.query(
      'SELECT 1 AS exists FROM pg_database WHERE datname = $1',
      [databaseName],
    )
    if (existing.rows.length > 0) {
      log(`[dev] 数据库 ${databaseName} 已存在`)
      return { created: false, databaseName }
    }

    try {
      await client.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`)
      log(`[dev] 已创建数据库 ${databaseName}`)
      return { created: true, databaseName }
    } catch (error) {
      if (error?.code !== '42P04') throw error
      log(`[dev] 数据库 ${databaseName} 已由另一启动进程创建`)
      return { created: false, databaseName }
    }
  } finally {
    await client.end()
  }
}

export function runMigrations({
  repoRoot: root = repoRoot,
  prismaCliPath: cliPath = prismaCliPath,
  env = process.env,
  spawnSyncImpl = spawnSync,
  log = console.log,
} = {}) {
  log('[dev] 应用 Prisma 数据库迁移')
  const result = spawnSyncImpl(
    process.execPath,
    [cliPath, 'migrate', 'deploy', '--config', 'prisma.config.ts'],
    {
      cwd: root,
      env,
      shell: false,
      stdio: 'inherit',
    },
  )
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('Prisma 数据库迁移失败，已中止 dev 启动')
  return { migrated: true }
}

export async function bootstrapDevDatabase({
  env = process.env,
  ensureDatabaseImpl = ensureDatabase,
  runMigrationsImpl = runMigrations,
  log = console.log,
} = {}) {
  if (env.MOLD_PLATFORM_SKIP_DB_BOOTSTRAP === '1') {
    log('[dev] 已跳过自动建库与迁移（MOLD_PLATFORM_SKIP_DB_BOOTSTRAP=1）')
    return { skipped: true }
  }
  if (!env.DATABASE_URL) throw new Error('缺少 DATABASE_URL，无法准备开发数据库')

  const database = await ensureDatabaseImpl({ databaseUrl: env.DATABASE_URL, log })
  const migration = runMigrationsImpl({ env, log })
  log('[dev] 开发数据库已就绪，可启动 API 与 Web')
  return { skipped: false, database, migration }
}

function quoteIdentifier(value) {
  return `"${value.replaceAll('"', '""')}"`
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isMain) {
  config({ path: path.resolve(repoRoot, '.env'), quiet: true })
  bootstrapDevDatabase().catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
