import type { CurrentUser } from '@/api/auth'
import type { MoldDetail, MoldStage, StageField, StagePatch } from '@/api/molds'
import { businessToday } from './presentation'
import { accountId, read, readPages, userOptions, write } from './client'

export function sourcePosition(a: { legacyPosition?: number | null }, b: { legacyPosition?: number | null }) {
  return (a.legacyPosition ?? Number.MAX_SAFE_INTEGER) - (b.legacyPosition ?? Number.MAX_SAFE_INTEGER)
}

export function originalDate(stage: MoldStage, field: 'planDate' | 'startDate' | 'completeDate') {
  return stage[field] || stage.legacyDates?.[field] || ''
}

export function isOriginalStageDelayed(stage: MoldStage, today = businessToday()) {
  const plan = originalDate(stage, 'planDate')
  return plan && !originalDate(stage, 'completeDate') && plan < today && stage.progress < 100
}

function displayMold(mold: MoldDetail) {
  const today = businessToday()
  const active = mold.stages.filter((stage) =>
    originalDate(stage, 'planDate') || originalDate(stage, 'startDate') || originalDate(stage, 'completeDate') || stage.progress > 0)
  return {
    ...mold,
    progress: active.length ? Math.round(active.reduce((total, stage) => total + stage.progress, 0) / active.length) : 0,
    doneCount: mold.stages.filter((stage) => originalDate(stage, 'completeDate')).length,
    delayedCount: mold.stages.filter((stage) => isOriginalStageDelayed(stage, today)).length,
    assignments: Object.fromEntries(mold.assignments.map(({ role, displayName }) => [role, displayName])),
    stages: mold.stages.map((stage) => ({
      ...stage, planDate: stage.planDate ?? '', startDate: stage.startDate ?? '', completeDate: stage.completeDate ?? '',
    })),
  }
}

type DisplayMold = ReturnType<typeof displayMold>
type MoldDraft = Pick<MoldDetail, 'species' | 'category' | 'partNo' | 'material' | 'productName' | 'remark'> & {
  assignments: Record<string, string>
}

const resource = (id: string) => '/molds/' + encodeURIComponent(id)

export async function board(mine = false) {
  const { list } = await readPages<MoldDetail>('/molds/board', { mine })
  return list.map(displayMold)
}

export async function getMold(id: string) {
  return displayMold(await read<MoldDetail>(resource(id)))
}

export async function directory() {
  const [stages, { list: users }] = await Promise.all([
    read<Pick<MoldStage, 'code' | 'name' | 'role'>[]>('/molds/stages'),
    readPages<CurrentUser>('/users/permissions'),
  ])
  return {
    stages,
    users: users.sort(sourcePosition).map((user) => ({ name: user.displayName, role: user.legacyRole ?? user.roles?.[0] ?? '', ...user.permissions })),
  }
}

export async function createMold({ assignments, ...fields }: MoldDraft & { code: string }) {
  const people = await userOptions()
  await write('POST', '/molds', {
    ...fields,
    assignments: Object.entries(assignments).filter(([, name]) => name)
      .map(([role, name]) => ({ role, userId: accountId(people, name, role) })),
  })
}

export async function saveMold(mold: DisplayMold, { assignments, ...fields }: MoldDraft & { status: string }) {
  const changedAssignments = Object.entries(assignments).filter(([role, name]) => name !== (mold.assignments[role] ?? ''))
  const changes: Record<string, unknown> =
    Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== mold[key as keyof typeof fields]))
  if (changedAssignments.length) {
    const people = await userOptions()
    changes.assignments = changedAssignments.map(([role, name]) => ({ role, userId: accountId(people, name) }))
  }
  if (!Object.keys(changes).length) return false
  await write('PATCH', resource(mold.id), { ...changes, version: mold.version })
  return true
}

export function removeMold(mold: DisplayMold) {
  return write('DELETE', resource(mold.id), { version: mold.version })
}

export async function saveStage(mold: DisplayMold, code: string, fields: Partial<Record<StageField, string | number>>) {
  const stage = mold.stages.find((item) => item.code === code)
  if (!stage) throw new Error('工序不存在')
  const changes = Object.fromEntries(stage.writableFields.flatMap((field) => {
    const value = fields[field]
    return value === undefined || value === stage[field] ? [] : [[field, value === '' ? null : value]]
  })) as Partial<StagePatch>
  if (!Object.keys(changes).length) return false
  await write('PATCH', resource(mold.id) + '/stages/' + encodeURIComponent(code), {
    ...changes, version: stage.version,
  } satisfies StagePatch)
  for (const field of Object.keys(changes)) {
    if (stage.legacyDates) delete stage.legacyDates[field]
  }
  Object.assign(stage, Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value ?? ''])),
    { version: stage.version + 1 })
  return true
}
