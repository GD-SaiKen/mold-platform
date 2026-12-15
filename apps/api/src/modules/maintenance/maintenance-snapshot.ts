import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'

const row = z.object({ id: z.string().regex(/^[\w-]+$/) }).catchall(z.json())
const account = row.extend({
  username: z.string().min(1),
  name: z.string().min(1),
})
const attendance = z.object({ rows: z.array(z.json()) }).catchall(z.json())
const snapshot = z.object({
  users: z.array(account),
  repairs: z.array(row),
  attendance: z.record(z.string().regex(/^\d{4}-\d{2}$/), attendance).default({}),
})

export type MaintenanceRow = z.infer<typeof row>
export type MaintenanceSnapshot = {
  users: MaintenanceRow[]
  repairs: MaintenanceRow[]
  attendance: Record<string, z.infer<typeof attendance>>
}

export async function readMaintenanceSnapshot(
  path: string,
  options: { credentialMode?: 'legacy' | 'replacement' } = {},
) {
  const bytes = await readFile(path)
  const result = snapshot.safeParse(JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')))
  if (!result.success) {
    throw new Error('维护平台快照格式无效：' + result.error.issues.map((issue) => issue.path.join('.')).slice(0, 12).join('、'))
  }
  const { users, repairs } = result.data
  if (options.credentialMode !== 'replacement' && users.some(({ salt, passwordHash }) =>
    typeof salt !== 'string' || !salt || typeof passwordHash !== 'string' || !/^[0-9a-f]{64}$/i.test(passwordHash))) {
    throw new Error('维护平台快照凭据格式无效')
  }
  if (new Set(users.map(({ id }) => id)).size !== users.length ||
      new Set(users.map(({ username }) => username)).size !== users.length ||
      new Set(repairs.map(({ id }) => id)).size !== repairs.length) {
    throw new Error('维护平台快照存在重复的人员标识、账号或工单标识')
  }
  // Old bearer sessions and unrelated export metadata are excluded from the import.
  const digest = createHash('sha256').update(JSON.stringify(result.data)).digest('hex')
  return { digest, data: result.data }
}
