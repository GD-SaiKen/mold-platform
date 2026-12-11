import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, parseEnv } from 'node:util'
import { command } from './lib/command.mjs'

const deploy = fileURLToPath(new URL('./', import.meta.url))
const { values } = parseArgs({ options: {
  bundle: { type: 'string', default: join(deploy, 'out') },
  project: { type: 'string', default: 'mold-platform' },
  'no-backup': { type: 'boolean' },
  'prepare-only': { type: 'boolean' },
} })
const bundle = resolve(values.bundle)
const envFile = join(bundle, '.env')
const composeFile = join(bundle, 'compose.yml')
const tar = join(bundle, 'mold-platform-images.tar')
const manifest = join(bundle, 'manifest.json')
const compose = (args, options = {}) => command('docker', [
  'compose', '-p', values.project, '--env-file', envFile, '-f', composeFile, ...args,
], { cwd: bundle, ...options })
const scalar = (args) => compose(args, { capture: true })

async function validate() {
  const configuration = parseEnv(readFileSync(envFile, 'utf8'))
  for (const key of ['POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'DATABASE_URL', 'APP_ORIGIN']) {
    if (!configuration[key] || configuration[key].includes('REPLACE_')) throw new Error('请配置部署变量 ' + key)
  }
  const origin = new URL(configuration.APP_ORIGIN)
  if (origin.origin !== configuration.APP_ORIGIN || origin.protocol !== 'https:' || origin.hostname === 'mold.example.internal') {
    throw new Error('APP_ORIGIN 须为实际站点的 HTTPS 源地址')
  }
  if (!values['prepare-only']) {
    const tls = resolve(bundle, configuration.TLS_DIR || './tls')
    for (const filename of ['fullchain.pem', 'privkey.pem']) {
      if (!existsSync(join(tls, filename))) throw new Error('缺少 HTTPS 证书文件 ' + filename)
    }
  }
  const expected = JSON.parse(readFileSync(manifest, 'utf8'))
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(tar)) hash.update(chunk)
  if (hash.digest('hex') !== expected.sha256) throw new Error('镜像包 SHA-256 与清单不一致')
  compose(['config', '--quiet'])
}

async function backup(previous) {
  const base = join(dirname(bundle), 'backups', values.project, new Date().toISOString().replaceAll(':', '-'))
  await mkdir(base, { recursive: true, mode: 0o700 })
  compose(['exec', '-T', 'postgres', 'sh', '-c', 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],
    { output: join(base, 'postgres.dump') })
  const images = Object.values(previous).filter(Boolean)
  if (images.length) command('docker', ['image', 'save', '-o', join(base, 'previous-images.tar'), ...new Set(images)])
  await writeFile(join(base, 'previous-images.json'), JSON.stringify(previous, null, 2) + '\n')
  const last = join(bundle, '.applied')
  if (existsSync(last)) {
    for (const filename of ['compose.yml', '.env', 'manifest.json']) await copyFile(join(last, filename), join(base, filename))
  }
  console.log('升级前备份 ' + base)
}

async function main() {
  await validate()
  const hadDatabase = !!scalar(['ps', '--all', '--quiet', 'postgres'])
  const previous = Object.fromEntries(['api', 'web'].map((service) => {
    const container = scalar(['ps', '--all', '--quiet', service])
    return [service, container ? command('docker', ['inspect', '--format', '{{.Image}}', container], { capture: true }) : null]
  }))
  if (Object.values(previous).some(Boolean)) compose(['stop', 'web', 'api'])
  if (hadDatabase && !values['no-backup']) {
    compose(['start', '--wait', '--wait-timeout', '90', 'postgres'])
    await backup(previous)
  }
  command('docker', ['image', 'load', '-i', tar])
  compose(['up', '-d', '--pull', 'never', '--wait', '--wait-timeout', '90', 'postgres'])
  compose(['run', '--rm', '--no-deps', '--pull', 'never', '-T', 'api', 'node',
    '/app/node_modules/prisma/build/index.js', 'migrate', 'deploy', '--config', '/app/prisma.config.ts'])
  if (values['prepare-only']) {
    console.log('数据库已就绪，可执行最终快照导入和对账')
    return
  }
  compose(['up', '-d', '--no-deps', '--force-recreate', '--pull', 'never', '--wait', '--wait-timeout', '90', 'api'])
  compose(['up', '-d', '--no-deps', '--force-recreate', '--pull', 'never', '--wait', '--wait-timeout', '90', 'web'])
  const last = join(bundle, '.applied')
  await mkdir(last, { recursive: true, mode: 0o700 })
  for (const filename of ['compose.yml', '.env', 'manifest.json']) await copyFile(join(bundle, filename), join(last, filename))
  console.log('数据库迁移和 HTTPS 入口检查通过')
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 })
