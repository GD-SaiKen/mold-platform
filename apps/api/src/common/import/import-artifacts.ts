import { mkdir, open } from 'node:fs/promises'
import { dirname } from 'node:path'

export type AuthoritativeBackupWriter<T> = (value: T) => Promise<void>

export function requireAuthoritativeReplace(input: {
  confirmed: boolean
  backup?: string
  password?: string
}): { backup: string; password: string } {
  if (!input.confirmed) {
    throw new Error('必须显式确认权威替换')
  }
  if (!input.backup?.trim()) {
    throw new Error('必须提供替换前备份路径')
  }
  if (!input.password) {
    throw new Error('必须通过环境变量提供统一密码')
  }

  return { backup: input.backup, password: input.password }
}

export async function writeExclusiveJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const handle = await open(path, 'wx', 0o600)

  try {
    const json = JSON.stringify(value, (_key, current: unknown) =>
      typeof current === 'bigint' ? current.toString(10) : current, 2)
    await handle.writeFile(`${json}\n`, 'utf8')
  } finally {
    await handle.close()
  }
}
