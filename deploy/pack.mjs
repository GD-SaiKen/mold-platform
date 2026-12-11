import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { command } from './lib/command.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const deploy = join(root, 'deploy')
const out = join(deploy, 'out')
const postgres = 'postgres:17.11-alpine'
const bases = ['node:24.18.1-alpine', 'nginx:1.30.4-alpine', postgres]
const applications = ['api', 'web'].map((name) => ({ name, image: 'mold-platform-' + name + ':offline' }))
const pnpm = (script) => command('pnpm', ['run', script], { cwd: root, shell: process.platform === 'win32' })

async function main() {
  pnpm('lint')
  pnpm('test')
  pnpm('build')
  for (const image of bases) {
    try {
      command('docker', ['image', 'inspect', image], { capture: true })
    } catch {
      command('docker', ['pull', image])
    }
  }
  const commit = command('git', ['rev-parse', 'HEAD'], { cwd: root, capture: true })
  const sourceDirty = !!command('git', ['status', '--porcelain', '--', 'package.json', 'pnpm-lock.yaml',
    'pnpm-workspace.yaml', 'prisma.config.ts', 'prisma', 'apps', 'deploy'], { cwd: root, capture: true })
  for (const { name, image } of applications) {
    command('docker', ['build', '--pull=false', '--label', 'org.opencontainers.image.revision=' + commit,
      '-f', 'apps/' + name + '/Dockerfile', '-t', image, '.'], { cwd: root })
  }
  command('docker', ['run', '--rm', '--pull=never', applications[0].image, 'node', '-e',
    "require('reflect-metadata'); require('./dist/app.module.js')"])
  await mkdir(out, { recursive: true })
  const tar = join(out, 'mold-platform-images.tar')
  const pending = tar + '.partial'
  const images = [...applications.map(({ image }) => image), postgres]
  command('docker', ['image', 'save', '-o', pending, ...images])
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(pending)) hash.update(chunk)
  await rename(pending, tar)
  for (const file of ['compose.yml', '.env.example']) await copyFile(join(deploy, file), join(out, file))
  const env = join(deploy, '.env')
  if (existsSync(env) && !existsSync(join(out, '.env'))) await copyFile(env, join(out, '.env'))
  await writeFile(join(out, 'manifest.json'), JSON.stringify({
    commit, sourceDirty, builtAt: new Date().toISOString(), images, sha256: hash.digest('hex'),
  }, null, 2) + '\n')
  console.log('离线部署包已生成 ' + dirname(tar))
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 })
