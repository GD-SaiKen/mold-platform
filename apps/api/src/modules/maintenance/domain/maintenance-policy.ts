/**
 * @file 维护工单字段授权
 * @description 提取自 maintenance-rules.cjs 的两厂写入矩阵、能力、节点与字段授权
 * @author Codex
 * @date 2026-12-17
 */
import type { MaintenanceAccess } from '@/modules/maintenance/maintenance-access.service'
import type { MaintenancePersonnel } from '@/modules/maintenance/maintenance-read-rules'
import type { MaintenanceRow } from '@/modules/maintenance/maintenance-snapshot'

import { statusOf } from './maintenance-status'

/** 状态节点：只有未结束的工单可继续填报。 */
const CLOSED = ['已结案', '待返修']
/** 试模判定节点。 */
const JUDGE_NODES = ['待试模', '待确认', '待判定']
/** 维修方节点：接单后至到车间。 */
const REPAIR_NODES = ['已接单', '维修中', '待试模']
/** 平台已知的两个厂区；缺失按注塑解释。 */
export const sites = ['注塑', '压铸']
/** 走制工权限矩阵的部门（严格名单制下已不生效，保留旧兼容口径）。 */
const WR_BY_DEPT: Record<string, string> = { '制造工程': '制工', '模具维修': '模房', '前制程计划': '计划' }
/** 严格名单制开关：只有显式写入角色可写。 */
const WR_STRICT = true
/** 主管岗位关键字。 */
const MANAGER_TITLES = ['经理', '副理', '主管', '副主管', '组长', '总工程师', '厂长', '课长']

/** 日期类可写字段（与旧版 REPAIR_DATE_FIELDS 同序）。 */
export const maintenanceDateFields = ['openDate', 'reqDate', 'firstReplyDate', 'replyDate', 'arriveDate',
  'trialDate', 'confirmDate', 'acceptDate', 'urgentDate']
/** 文本类可写字段（与旧版 REPAIR_TEXT_FIELDS 同序）。 */
export const maintenanceTextFields = ['no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'priority', 'queueNo',
  'defect', 'reporter', 'dept', 'repairer', 'confirmer', 'result', 'cause', 'action', 'remark', 'acceptResult',
  'acceptRemark']
/** 全部可授权字段：日期在前、文本在后，与旧版 REPAIR_ALL_FIELDS 一致。 */
export const maintenanceFields = [...maintenanceDateFields, ...maintenanceTextFields]
/** 原表公式列，平台同名计算，谁都不能手填。 */
export const writeComputed = ['按模房首次回复是否按时', '按企划要求是否按时', '车间试模是否及时',
  '确认是否及时', '首次回复是否跳票', '引用']
/** 平台扩展列：确认人 / 验收，仅主管（manage）或管理员可写。 */
const MGMT_FIELDS = ['confirmer', 'acceptDate', 'acceptResult', 'acceptRemark']

/** 注塑写入矩阵：逐列照搬《各组人员的权限清单.xlsx》表1。 */
const WRITE_BY_ROLE: Record<string, string[]> = {
  '制工': ['no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'openDate',
    'trialDate', 'confirmDate', 'result', 'remark', 'defect', 'reporter', 'dept'],
  '模房': ['repairer', 'replyDate', 'arriveDate'],
  '计划': ['reqDate', 'priority', 'queueNo', 'firstReplyDate', 'urgentDate'],
}
/** 压铸写入矩阵：逐列照搬《压铸平台各组人员的权限清单.xlsx》sheet1。 */
const WRITE_BY_ROLE_YZ: Record<string, string[]> = {
  '制工': ['no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'cause', 'action',
    'openDate', 'trialDate', 'confirmDate', 'result', 'remark', 'defect', 'reporter', 'dept', 'firstReplyDate'],
  '模房': ['repairer', 'reqDate', 'priority', 'queueNo', 'replyDate', 'arriveDate', 'firstReplyDate', 'urgentDate'],
  '计划': [],
}

/** 按厂区取写入矩阵；压铸用独立矩阵，计划组无写入列。 */
export function writeMatrixOf(site: string) {
  return site === '压铸' ? WRITE_BY_ROLE_YZ : WRITE_BY_ROLE
}

/** 取工单所属厂区，存量单无 site 时默认注塑。 */
export function siteOf(row: MaintenanceRow | undefined): string {
  return (row && typeof row.site === 'string' && row.site) || '注塑'
}

/** 夹在旧人员记录上的厂区字段（旧快照里可能带 site / sites / siteScopeExplicit）。 */
type SiteScopedPersonnel = MaintenancePersonnel & {
  site?: string
  sites?: unknown
  siteScopeExplicit?: boolean
}

/** 用户可进入的厂区，管理员为双厂区；显式 sites 优先。 */
export function userSitesOf(u: SiteScopedPersonnel | undefined) {
  if (!u) return []
  if (Array.isArray(u.sites) && (u.siteScopeExplicit || !u.admin)) {
    return u.sites.filter((s): s is string => typeof s === 'string' && sites.includes(s))
  }
  if (u.admin) return sites.slice()
  const site = u.site || '注塑'
  return sites.includes(site) ? [site] : []
}

/**
 * 写入角色：压铸按 wrYz 显式配置，不回退注塑 wr；注塑显式 wr 优先，管理员兜底。
 * @param u - 当前维护人员（可为空）
 * @param [site] - 厂区；缺省按注塑
 * @returns 制工 / 模房 / 计划 / 管理员 / 空
 */
export function writeRoleOf(u: MaintenancePersonnel | undefined, site?: string): string {
  if (!u) return ''
  if (site === '压铸') {
    if (u.wrYz !== undefined) return u.wrYz ?? ''
    return u.admin ? '管理员' : ''
  }
  if (u.wr) return u.wr
  if (u.admin) return '管理员'
  if (WR_STRICT) return ''
  return WR_BY_DEPT[u.dept || ''] || ''
}

/**
 * 岗位能力：开单/维修/判定归写入角色，主管/管理员另有确认人与验收。
 * @param u - 当前维护人员
 * @param [site] - 厂区
 * @returns dept/report/repair/confirm/manage/admin
 */
export function capabilitiesOf(u: MaintenancePersonnel, site?: string) {
  const admin = !!u.admin
  const wr = writeRoleOf(u, site)
  const manager = admin || !!u.repairLeader
    || (u.dept === '制造工程' && MANAGER_TITLES.includes(u.title || ''))
  return {
    dept: u.dept || '',
    report: admin || wr === '制工',
    repair: admin || wr === '模房',
    confirm: admin || wr === '制工',
    manage: manager,
    admin,
  }
}

/**
 * 字段归属：本角色按矩阵可写的字段集合，受节点与本人限制。
 * 授权以人员 ID 为准，历史姓名只在工单没有对应 ID 时保留旧口径。
 */
function identityOf(personnel: MaintenancePersonnel, row: MaintenanceRow) {
  const idMatches = (id: unknown) => typeof id === 'string' && id !== '' && id === personnel.id
  const nameMatches = (name: unknown) =>
    typeof name === 'string' && name !== '' && name === personnel.name
  return {
    isReporter: row.reporterId ? idMatches(row.reporterId) : nameMatches(row.reporter),
    isRepairer: row.repairerId ? idMatches(row.repairerId) : nameMatches(row.repairer),
    isConfirmer: row.confirmerId ? idMatches(row.confirmerId) : nameMatches(row.confirmer),
  }
}

/**
 * 字段归属矩阵的第二关：非本角色的列即使节点允许也不可写（管理员除外）。
 * @param personnel - 当前维护人员
 * @param access - 当前访问上下文（厂区、权限）
 * @param field - 待判断字段
 * @param row - 工单行
 * @returns 该字段是否可写
 */
export function canWriteField(personnel: MaintenancePersonnel, access: MaintenanceAccess, field: string,
  row: MaintenanceRow): boolean {
  const caps = access.permissions
  if (caps.admin) return true
  const site = access.site
  const role = writeRoleOf(personnel, site)
  if (field === 'repairer') return role === '模房'
  if (field === 'no' || field === 'moldNo') return role === '制工'
  if (field === 'urgentDate') return site === '压铸' ? role === '模房' : role === '计划'
  if (caps.manage && MGMT_FIELDS.includes(field)) return true
  const own = writeMatrixOf(site)[role] || []
  if (!own.includes(field)) return false
  if (personnel.wr || personnel.wrYz !== undefined) return true
  if (WR_STRICT || !row) return false
  if (role === '模房') return row.repairerId ? row.repairerId === personnel.id
    : row.repairer === personnel.name || (!row.repairer && field === 'repairer')
  if (role === '制工') return row.reporterId ? row.reporterId === personnel.id
    : row.reporter === personnel.name || (!row.reporter && field === 'dept')
  return false
}

/**
 * 字段授权：按人员 ID、角色和厂区核验节点与字段，规则与旧版 repairPerm 逐项一致。
 * 人员 ID 优先；工单未带对应人员 ID 时沿用历史姓名（既有归集）。
 * @param access - 当前访问上下文（人员、厂区、权限）
 * @param row - 兼容旧快照的工单行
 * @returns fields 可写字段、status 派生状态、role 角色文案
 */
export function policyFor(access: MaintenanceAccess, row: MaintenanceRow) {
  const personnel = access.personnel
  const site = siteOf(row)
  const caps = access.permissions
  const st = statusOf(row)
  const { isReporter, isRepairer, isConfirmer } = identityOf(personnel, row)
  const sameDept = !!personnel.dept && row.dept === personnel.dept
  const open = !CLOSED.includes(st)
  const f = new Set<string>()

  if (caps.admin || caps.manage) {
    maintenanceFields.forEach((k) => f.add(k))
  } else {
    if ((isReporter || (sameDept && caps.manage)) && st === '待接单') {
      ['partNo', 'partName', 'abnormalType', 'priority', 'reqDate', 'defect', 'remark'].forEach((k) => f.add(k))
    }
    if ((isReporter || sameDept) && (st === '已结案' || st === '待返修')) {
      ['acceptDate', 'acceptResult', 'acceptRemark'].forEach((k) => f.add(k))
    }
    if (caps.repair && !row.repairer && open) f.add('repairer')
    if (isRepairer && REPAIR_NODES.includes(st)) {
      ['firstReplyDate', 'replyDate', 'arriveDate'].forEach((k) => f.add(k))
      if (caps.confirm) ['trialDate', 'confirmDate', 'result', 'action'].forEach((k) => f.add(k))
    }
    if (caps.confirm && (isConfirmer || !row.confirmer) && JUDGE_NODES.includes(st)) {
      ['trialDate', 'confirmDate', 'result', 'action'].forEach((k) => f.add(k))
    }
  }

  const wrRole = writeRoleOf(personnel, site)
  if (site === '压铸') {
    if (wrRole === '制工') { f.add('no'); f.add('moldNo'); f.add('firstReplyDate') }
    if (open && wrRole === '制工') {
      ['openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
        'defect', 'reporter', 'dept'].forEach((k) => f.add(k))
      if (JUDGE_NODES.includes(st)) {
        ['trialDate', 'confirmDate', 'result'].forEach((k) => f.add(k))
      }
    }
    if (wrRole === '模房') { f.add('repairer'); f.add('firstReplyDate') }
    if (open && wrRole === '模房') {
      ['reqDate', 'priority', 'queueNo', 'replyDate', 'arriveDate'].forEach((k) => f.add(k))
    }
  } else {
    if (wrRole === '制工') { f.add('no'); f.add('moldNo') }
    if (wrRole === '计划') { f.add('urgentDate'); f.add('queueNo'); f.add('priority') }
    if (open && wrRole === '制工') {
      ['openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
        'defect', 'reporter', 'dept'].forEach((k) => f.add(k))
      if (JUDGE_NODES.includes(st)) {
        ['trialDate', 'confirmDate', 'result'].forEach((k) => f.add(k))
      }
    }
    if (open && wrRole === '计划') {
      ['reqDate', 'priority', 'firstReplyDate', 'urgentDate'].forEach((k) => f.add(k))
    }
  }

  if (!caps.admin) {
    Array.from(f).forEach((k) => { if (!canWriteField(personnel, access, k, row)) f.delete(k) })
  }

  const wrName = writeRoleOf(personnel, site)
  const role = caps.admin ? (wrName && wrName !== '管理员' ? '管理员·' + wrName : '管理员')
    : caps.manage ? '部门主管'
      : isRepairer ? '维修人'
        : isConfirmer ? '试模确认人'
          : isReporter ? '报修人'
            : sameDept ? '同部门同事' : '查看'
  const shownRole = (role === '查看' && f.size) ? (wrName || '相关人') + '填单' : role
  return { fields: Array.from(f), status: st, role: shownRole, dept: personnel.dept || '', caps }
}

/** 旧版 repairView 使用的字段集合签名，供 CJS 注入时保持输出一致。 */
export type MaintenancePolicyFunctions = {
  statusOf: (row: MaintenanceRow) => string
  policyFor: (access: MaintenanceAccess, row: MaintenanceRow) => {
    fields: string[]; status: string; role: string; dept?: string; caps?: unknown
  }
  capabilitiesOf: (personnel: MaintenancePersonnel, site?: string) => {
    dept: string; report: boolean; repair: boolean; confirm: boolean; manage: boolean; admin: boolean
  }
  writeRoleOf: (personnel: MaintenancePersonnel | undefined, site?: string) => string
}
