import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, parseEnv } from 'node:util'
import { command } from './lib/command.mjs'

const deploy = fileURLToPath(new URL('./', import.meta.url))
const { values } = parseArgs({ options: {
  bundle: { type: 'string', default: join(deploy, 'out') },
  'state-dir': { type: 'string', default: deploy },
  project: { type: 'string', default: 'mold-platform' },
  'no-backup': { type: 'boolean' },
  'prepare-only': { type: 'boolean' },
} })
const bundle = resolve(values.bundle)
const state = resolve(values['state-dir'])
const project = values.project
if (!/^[a-z0-9][a-z0-9_-]*$/.test(project)) throw new Error('无效的 Compose 项目名')
const applied = join(state, '.applied', project)
const envFile = join(bundle, '.env')
const tar = join(bundle, 'mold-platform-images.tar')
const manifest = join(bundle, 'manifest.json')
const compose = (args, options = {}, configuration = bundle) => command('docker', [
  'compose', '-p', project, '--project-directory', bundle,
  '--env-file', join(configuration, '.env'), '-f', join(configuration, 'compose.yml'), ...args,
], { cwd: bundle, ...options })
const scalar = (args) => compose(args, { capture: true })
const releaseFiles = ['compose.yml', '.env', 'manifest.json']
const services = ['api', 'web']

function activeImages() {
  return Object.fromEntries(services.flatMap((service) => {
    const id = scalar(['ps', '--all', '--quiet', service])
    return id ? [[service, command('docker', ['inspect', '--format', '{{.Image}}', id], { capture: true })]] : []
  }))
}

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
  return JSON.parse(scalar(['config', '--format', 'json'])).volumes.postgres.name
}

async function backup(previous, hasApplied) {
  const base = join(state, 'backups', project, new Date().toISOString().replaceAll(':', '-'))
  await mkdir(base, { recursive: true, mode: 0o700 })
  compose(['exec', '-T', 'postgres', 'sh', '-c', 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],
    { output: join(base, 'postgres.dump') })
  const images = Object.values(previous).filter(Boolean)
  if (images.length) command('docker', ['image', 'save', '-o', join(base, 'previous-images.tar'), ...new Set(images)])
  await writeFile(join(base, 'previous-images.json'), JSON.stringify(previous, null, 2) + '\n')
  if (hasApplied) {
    for (const filename of releaseFiles) await copyFile(join(applied, filename), join(base, filename))
  } else console.warn('上一发布配置未登记，请用原部署目录保存配置和证书')
  console.log('升级前备份 ' + base)
}

async function main() {
  const volume = await validate()
  const hasDatabase = !!scalar(['ps', '--all', '--quiet', 'postgres'])
  const hasVolume = command('docker', ['volume', 'ls', '--quiet', '--filter', 'name=' + volume], { capture: true })
    .split(/\r?\n/).includes(volume)
  const hasApplied = releaseFiles.every((file) => existsSync(join(applied, file)))
  const imagesFile = join(applied, 'images.json')
  const recorded = existsSync(imagesFile) ? JSON.parse(readFileSync(imagesFile, 'utf8')) : {}
  const active = activeImages()
  if (Object.keys(active).length) compose(['stop', 'web', 'api'])
  if ((hasDatabase || hasVolume) && !values['no-backup']) {
    if (hasDatabase) {
      compose(['start', '--wait', '--wait-timeout', '90', 'postgres'])
    } else {
      if (!hasApplied) throw new Error('发现已有数据卷。请用上一发布配置启动 PostgreSQL，或指定原 --state-dir 后重试')
      compose(['up', '-d', '--pull', 'never', '--wait', '--wait-timeout', '90', 'postgres'], {}, applied)
    }
    await backup({ ...recorded, ...active }, hasApplied)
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
  await mkdir(applied, { recursive: true, mode: 0o700 })
  for (const filename of releaseFiles) await copyFile(join(bundle, filename), join(applied, filename))
  await writeFile(imagesFile, JSON.stringify(activeImages(), null, 2) + '\n')
  console.log('数据库迁移和 HTTPS 入口检查通过')
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 })
