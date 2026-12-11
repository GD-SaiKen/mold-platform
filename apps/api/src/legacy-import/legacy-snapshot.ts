import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Prisma } from '@/generated/prisma/client'

export type LegacyRow = Record<string, Prisma.JsonValue | undefined>
export interface LegacySnapshot {
  users: LegacyRow[]
  molds: LegacyRow[]
  repairs: LegacyRow[]
}

export function record(value: unknown): value is LegacyRow {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function rows(value: unknown): value is LegacyRow[] {
  return Array.isArray(value) && value.every(record)
}

export async function readLegacySnapshot(path: string) {
  const bytes = await readFile(path)
  const digest = createHash('sha256').update(bytes).digest('hex')
  let value: unknown
  try {
    value = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('快照须为有效的 UTF-8 JSON 文件')
  }
  if (!record(value) || !rows(value.users) || !rows(value.molds) || !rows(value.repairs)) {
    throw new Error('快照须包含 users、molds、repairs 三组主数据')
  }
  return { digest, snapshot: { users: value.users, molds: value.molds, repairs: value.repairs } }
}
