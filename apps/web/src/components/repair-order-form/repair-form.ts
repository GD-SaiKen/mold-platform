import { abnormalTypes, repairAccounts, repairDates, repairPriorities, type RepairDetail, type RepairField,
  type RepairPatch } from '@/api/repairs'
import type { CrudField } from '@/components/crud/types'

export const selectOptions = (values: string[]) => values.map((value) => ({ value, label: value }))
const nullableFields = new Set<string>([...repairDates, ...repairAccounts, 'result'])

export const repairFieldGroups: { title: string; fields: (CrudField & { key: RepairField })[] }[] = [
  { title: '报修信息', fields: [
    { key: 'partNo', label: '品号' }, { key: 'partName', label: '品名' },
    { key: 'abnormalType', label: '异常分类', type: 'select', options: selectOptions(abnormalTypes) },
    { key: 'priority', label: '优先级', type: 'select', options: selectOptions(repairPriorities) },
    { key: 'defect', label: '问题描述', type: 'textarea' },
    { key: 'reqDate', label: '企划要求完成日', type: 'date' },
    { key: 'openDate', label: '开单日期', type: 'date' },
    { key: 'reporterId', label: '报修人', type: 'select' },
  ] },
  { title: '责任分配', fields: [
    { key: 'repairerId', label: '维修人', type: 'select' },
    { key: 'confirmerId', label: '确认人', type: 'select' },
  ] },
  { title: '模房处理', fields: [
    { key: 'firstReplyDate', label: '首次回复日', type: 'date' },
    { key: 'replyDate', label: '承诺完成日', type: 'date' },
    { key: 'arriveDate', label: '到车间日期', type: 'date' },
    { key: 'cause', label: '原因', type: 'textarea' }, { key: 'action', label: '维修措施', type: 'textarea' },
  ] },
  { title: '试模与确认', fields: [
    { key: 'trialDate', label: '试模日期', type: 'date' },
    { key: 'confirmDate', label: '确认日期', type: 'date' },
    { key: 'result', label: '判定', type: 'select', options: selectOptions(['OK', 'NG']) },
    { key: 'remark', label: '备注', type: 'textarea' },
  ] },
]
export const repairFieldLabels = Object.fromEntries(repairFieldGroups.flatMap(({ fields }) =>
  fields.map(({ key, label }) => [key, label])))

export function repairDraftIssue(model: Record<string, string>) {
  if (!model.moldNo?.trim()) return '请填写实际模号'
  if (![model.partNo, model.partName, model.defect].some((item) => item?.trim())) return '请填写品号、品名或问题描述'
  return null
}

export function repairValues(order: RepairDetail) {
  return Object.fromEntries(repairFieldGroups.flatMap(({ fields }) => fields.map(({ key }) => [key, order[key] ?? ''])))
}

export function repairPatch(order: RepairDetail, model: Record<string, string>): RepairPatch | null {
  const changed = order.writableFields.flatMap((field) => {
    const value = model[field]
    if (value === undefined || value === (order[field] ?? '')) return []
    return [[field, nullableFields.has(field) && !value ? null : value]]
  })
  return changed.length ? { version: order.version, ...Object.fromEntries(changed) } : null
}
