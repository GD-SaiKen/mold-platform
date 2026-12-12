import assert from 'node:assert/strict'
import test from 'node:test'

import {
  bootstrapDevDatabase,
  databaseTarget,
  ensureDatabase,
  runMigrations,
} from '../dev-database-bootstrap.mjs'

test('databaseTarget builds the postgres administration URL from DATABASE_URL', () => {
  const target = databaseTarget('postgresql://postgres:1234@localhost:5432/mold_platform?sslmode=disable')

  assert.equal(target.databaseName, 'mold_platform')
  assert.equal(target.adminUrl, 'postgresql://postgres:1234@localhost:5432/postgres?sslmode=disable')
})

test('databaseTarget rejects unsupported or incomplete database URLs', () => {
  assert.throws(() => databaseTarget('//postgres:1234@localhost:5432/mold_platform'), /postgresql:\/\//)
  assert.throws(() => databaseTarget('mysql://root:1234@localhost/mold_platform'), /postgresql:\/\//)
  assert.throws(() => databaseTarget('postgresql://postgres:1234@localhost:5432/'), /数据库名称/)
})

test('ensureDatabase leaves an existing database unchanged', async () => {
  const fake = fakeDatabaseClient([{ rows: [{ exists: 1 }] }])

  const result = await ensureDatabase({
    databaseUrl: 'postgresql://postgres:1234@localhost:5432/mold_platform',
    createClient: fake.createClient,
    log: () => {},
  })

  assert.deepEqual(result, { created: false, databaseName: 'mold_platform' })
  assert.equal(fake.queries.length, 1)
  assert.equal(fake.ended, true)
})

test('ensureDatabase creates a missing database with an escaped identifier', async () => {
  const fake = fakeDatabaseClient([{ rows: [] }, { rowCount: null }])

  const result = await ensureDatabase({
    databaseUrl: 'postgresql://postgres:1234@localhost:5432/mold_%22platform',
    createClient: fake.createClient,
    log: () => {},
  })

  assert.deepEqual(result, { created: true, databaseName: 'mold_"platform' })
  assert.deepEqual(fake.queries[0], {
    text: 'SELECT 1 AS exists FROM pg_database WHERE datname = $1',
    values: ['mold_"platform'],
  })
  assert.deepEqual(fake.queries[1], { text: 'CREATE DATABASE "mold_""platform"', values: undefined })
  assert.equal(fake.ended, true)
})

test('ensureDatabase accepts a concurrent duplicate_database result', async () => {
  const duplicate = Object.assign(new Error('database already exists'), { code: '42P04' })
  const fake = fakeDatabaseClient([{ rows: [] }, duplicate])

  const result = await ensureDatabase({
    databaseUrl: 'postgresql://postgres:1234@localhost:5432/mold_platform',
    createClient: fake.createClient,
    log: () => {},
  })

  assert.deepEqual(result, { created: false, databaseName: 'mold_platform' })
  assert.equal(fake.ended, true)
})

test('ensureDatabase propagates ordinary database errors and still closes the client', async () => {
  const denied = Object.assign(new Error('permission denied to create database'), { code: '42501' })
  const fake = fakeDatabaseClient([{ rows: [] }, denied])

  await assert.rejects(() => ensureDatabase({
    databaseUrl: 'postgresql://postgres:1234@localhost:5432/mold_platform',
    createClient: fake.createClient,
    log: () => {},
  }), denied)
  assert.equal(fake.ended, true)
})

test('runMigrations executes prisma migrate deploy from the repository root', () => {
  let invocation
  const result = runMigrations({
    repoRoot: 'C:\\repo',
    prismaCliPath: 'C:\\repo\\node_modules\\prisma\\build\\index.js',
    env: { DATABASE_URL: 'postgresql://postgres:1234@localhost:5432/mold_platform' },
    spawnSyncImpl: (command, args, options) => {
      invocation = { command, args, options }
      return { status: 0 }
    },
    log: () => {},
  })

  assert.deepEqual(result, { migrated: true })
  assert.equal(invocation.options.cwd, 'C:\\repo')
  assert.equal(invocation.command, process.execPath)
  assert.deepEqual(invocation.args, [
    'C:\\repo\\node_modules\\prisma\\build\\index.js',
    'migrate', 'deploy', '--config', 'prisma.config.ts',
  ])
  assert.equal(invocation.options.env.DATABASE_URL, 'postgresql://postgres:1234@localhost:5432/mold_platform')
  assert.equal(invocation.options.shell, false)
})

test('runMigrations stops startup when prisma migrate deploy fails', () => {
  assert.throws(() => runMigrations({
    spawnSyncImpl: () => ({ status: 1 }),
    log: () => {},
  }), /迁移失败/)
})

test('bootstrapDevDatabase skips both database access and migration when configured', async () => {
  let ensured = false
  let migrated = false

  const result = await bootstrapDevDatabase({
    env: { MOLD_PLATFORM_SKIP_DB_BOOTSTRAP: '1' },
    ensureDatabaseImpl: async () => { ensured = true },
    runMigrationsImpl: () => { migrated = true },
    log: () => {},
  })

  assert.deepEqual(result, { skipped: true })
  assert.equal(ensured, false)
  assert.equal(migrated, false)
})

function fakeDatabaseClient(responses) {
  const queries = []
  let ended = false
  return {
    queries,
    get ended() { return ended },
    createClient: () => ({
      async connect() {},
      async query(text, values) {
        queries.push({ text, values })
        const response = responses.shift()
        if (response instanceof Error) throw response
        return response
      },
      async end() { ended = true },
    }),
  }
}
