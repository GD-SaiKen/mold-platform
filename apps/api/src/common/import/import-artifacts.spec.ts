import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { requireAuthoritativeReplace, writeExclusiveJson } from './import-artifacts'

describe('authoritative import artifacts', () => {
  it.each([
    [{ confirmed: false, backup: 'backup.json', password: 'secret' }, '必须显式确认权威替换'],
    [{ confirmed: true, password: 'secret' }, '必须提供替换前备份路径'],
    [{ confirmed: true, backup: 'backup.json' }, '必须通过环境变量提供统一密码'],
  ])('rejects unsafe replacement input %#', (input, message) => {
    expect(() => requireAuthoritativeReplace(input)).toThrow(message)
  })

  it('returns the validated backup path and password', () => {
    expect(requireAuthoritativeReplace({
      confirmed: true,
      backup: 'backup.json',
      password: 'secret',
    })).toEqual({ backup: 'backup.json', password: 'secret' })
  })

  it('writes bigint values as strings and never overwrites an artifact', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mold-import-artifacts-'))
    const path = join(directory, 'nested', 'report.json')

    await writeExclusiveJson(path, { count: 1n })
    const original = await readFile(path, 'utf8')

    expect(original).toBe('{\n  "count": "1"\n}\n')
    await expect(writeExclusiveJson(path, { count: 2n })).rejects.toMatchObject({ code: 'EEXIST' })
    await expect(readFile(path, 'utf8')).resolves.toBe(original)
  })
})
