import { spawnSync } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'

export function command(file, args, options = {}) {
  const { capture = false, output, ...settings } = options
  const descriptor = output ? openSync(output, 'wx', 0o600) : undefined
  try {
    const result = spawnSync(file, args, {
      ...settings, encoding: 'utf8',
      stdio: capture ? ['ignore', 'pipe', 'ignore'] : descriptor === undefined ? 'inherit' : ['ignore', descriptor, 'inherit'],
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(file + ' ' + args[0] + ' 执行失败，退出码 ' + result.status)
    return capture ? result.stdout.trim() : undefined
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}
