/**
 * @file 维护工单状态与字段授权
 * @description 锁定两厂可写矩阵、八态派生、身份核验及旧版一致性
 * @author Codex
 * @date 2026-12-17
 */
import type { MaintenanceAccess } from './maintenance-access.service'
import type { MaintenancePersonnel } from './maintenance-read-rules'
import type { MaintenanceRow } from './maintenance-snapshot'
import type { MaintenancePolicyFunctions } from './domain/maintenance-policy'

import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createMaintenanceRules } from './maintenance-read-rules'
import { capabilitiesOf, policyFor, writeRoleOf } from './domain/maintenance-policy'
import { statusOf } from './domain/maintenance-status'

function access(personnel: MaintenancePersonnel, site: string): MaintenanceAccess {
  return { personnel, site, permissions: createMaintenanceRules({ users: [] }, '2026-12-17')
    .capabilities(personnel, site), today: '2026-12-17' }
}

const admin: MaintenancePersonnel = {
  id: 'u-admin', name: '管理员', dept: '制造工程', wr: '', admin: true, repairLeader: false,
}
const lead: MaintenancePersonnel = {
  id: 'u-lead', name: '主管甲', dept: '制造工程', title: '主管', admin: false, repairLeader: false,
}
const planUser: MaintenancePersonnel = {
  id: 'u-jh', name: '计划甲', dept: '前制程计划', wr: '计划', admin: false, repairLeader: false,
}
const worker: MaintenancePersonnel = {
  id: 'u-zg', name: '制工甲', dept: '制造工程', wr: '制工', admin: false, repairLeader: false,
}
const repairTeam: MaintenancePersonnel = {
  id: 'u-mf', name: '模房甲', dept: '模具维修', wr: '模房', admin: false, repairLeader: false,
}

it('siteFieldMatrix', () => {
  const plastic = { id: 'r-plastic', site: '注塑' }
  const die = { id: 'r-die', site: '压铸' }

  // 压铸计划只查阅：企划要求日、修模顺序归压铸模房，首次回复归压铸制工与模房
  const diePlan = policyFor(access({ id: 'u-yz-jh', name: '压铸计划', dept: '前制程计划', wr: '',
    wrYz: '计划', admin: false, repairLeader: false }, '压铸'), die)
  expect(diePlan.fields).not.toContain('reqDate')
  expect(diePlan.fields).toEqual([])

  // 注塑计划：企划要求日、修模顺序、首次回复归计划；结案后仍可回填这三项
  expect(policyFor(access(planUser, '注塑'), plastic).fields)
    .toEqual(['urgentDate', 'queueNo', 'priority', 'reqDate', 'firstReplyDate'])
  expect(policyFor(access(planUser, '注塑'), { id: 'r-done', site: '注塑', result: 'OK',
    trialDate: '2026-12-05', confirmDate: '2026-12-06' }).fields)
    .toEqual(['urgentDate', 'queueNo', 'priority'])

  // 注塑制工不写首次回复；压铸制工与压铸模房共享首次回复；企划要求日仍归压铸模房
  expect(policyFor(access(worker, '注塑'), plastic).fields)
    .not.toEqual(expect.arrayContaining(['firstReplyDate']))
  expect(policyFor(access(worker, '注塑'), plastic).fields).not.toContain('reqDate')
  const dieWorker = policyFor(access({ id: 'u-yz-zg', name: '压铸制工', dept: '制造工程', wr: '',
    wrYz: '制工', admin: false, repairLeader: false }, '压铸'), die)
  expect(dieWorker.fields).toContain('firstReplyDate')
  expect(dieWorker.fields).not.toContain('reqDate')
  const dieRepair = access({ id: 'u-yz-mf', name: '压铸模房', dept: '模具维修', wr: '',
    wrYz: '模房', admin: false, repairLeader: false }, '压铸')
  expect(policyFor(dieRepair, { id: 'r-die', site: '压铸', repairerId: 'u-yz-mf', repairer: '压铸模房' }).fields)
    .toEqual(['firstReplyDate', 'replyDate', 'arriveDate', 'repairer', 'reqDate', 'priority', 'queueNo'])
  expect(policyFor(dieRepair, die).fields)
    .toEqual(['repairer', 'firstReplyDate', 'reqDate', 'priority', 'queueNo', 'replyDate', 'arriveDate'])

  // 管理员不限，系统计算列不可写
  const adminFields = policyFor(access(admin, '注塑'), plastic).fields
  expect(adminFields).toEqual(['openDate', 'reqDate', 'firstReplyDate', 'replyDate', 'arriveDate', 'trialDate',
    'confirmDate', 'acceptDate', 'urgentDate', 'no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'priority',
    'queueNo', 'defect', 'reporter', 'dept', 'repairer', 'confirmer', 'result', 'cause', 'action', 'remark',
    'acceptResult', 'acceptRemark'])
  for (const computed of ['status', 'sla', 'judge', 'perms', 'myRole', 'repairDept', 'urgeCount', 'updatedAt']) {
    expect(adminFields).not.toContain(computed)
  }

  // 本人例外：报修人待接单可补报信息，结案后可验收
  const reporter = access({ id: 'u-rep', name: '报修甲', dept: '生产', wr: '制工', admin: false,
    repairLeader: false }, '注塑')
  const waiting = { id: 'r-wait', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产' }
  expect(policyFor(reporter, waiting).fields).toEqual(['partNo', 'partName', 'abnormalType', 'defect', 'remark',
    'no', 'moldNo', 'openDate', 'cause', 'action', 'reporter', 'dept'])
  expect(policyFor(reporter, { id: 'r-done', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产',
    result: 'OK', trialDate: '2026-12-05', confirmDate: '2026-12-06' }).fields).toEqual(['no', 'moldNo'])

  // 同部门例外：同部门不因部门相同拿到待接单补报；同部门的制工凭角色补报，查阅人员无写入列
  const colleague = access({ id: 'u-peer', name: '同部丙', dept: '生产', wr: '制工', admin: false,
    repairLeader: false }, '注塑')
  expect(policyFor(colleague, { id: 'r-wait', site: '注塑', reporterId: '别人', reporter: '报修甲',
    dept: '生产' }).fields)
    .toEqual(['no', 'moldNo', 'openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
      'defect', 'reporter', 'dept'])
  const viewer = access({ id: 'u-read', name: '查阅甲', dept: '生产', admin: false, repairLeader: false }, '注塑')
  expect(policyFor(viewer, { id: 'r-wait', site: '注塑', reporterId: '别人', reporter: '报修甲',
    dept: '生产' }).fields).toEqual([])
  expect(policyFor(viewer, { id: 'r-done', site: '注塑', reporterId: '别人', reporter: '报修甲',
    dept: '生产', result: 'OK', trialDate: '2026-12-05', confirmDate: '2026-12-06' }).fields).toEqual([])

  // 主管：确认人与验收等管理动作不受节点限制
  expect(policyFor(access(lead, '注塑'), plastic).fields)
    .toEqual(['acceptDate', 'confirmer', 'acceptResult', 'acceptRemark'])

  // 人员 ID 核验授权：人员 ID 为主；历史姓名仅用于保留原显示与既有归集
  const named = access({ id: 'u-rep', name: '报修甲', dept: '生产', wr: '制工', admin: false,
    repairLeader: false }, '注塑')
  expect(policyFor(named, { id: 'r-old', site: '注塑', reporter: '报修甲', dept: '生产' }).fields)
    .toEqual(['no', 'moldNo', 'openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
      'defect', 'reporter', 'dept'])
  // 工单带人员 ID 时以 ID 为准：同名但 ID 属于他人，不再按姓名授权
  expect(policyFor(access({ id: 'u-rep', name: '报修甲', dept: '其他部门', wr: '制工', admin: false,
    repairLeader: false }, '注塑'), { id: 'r-old', site: '注塑', reporterId: 'u-other', reporter: '报修甲',
      dept: '生产' }).fields)
    .toEqual(['no', 'moldNo', 'openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
      'defect', 'reporter', 'dept'])

  // 八态及 NG 优先：OK、NG 优先于任何节点日期
  const statusRow = (fields: Record<string, string>) => ({ id: 'r-status', site: '注塑', ...fields })
  expect(statusOf(statusRow({}))).toBe('待接单')
  expect(statusOf(statusRow({ repairer: '模房甲' }))).toBe('已接单')
  expect(statusOf(statusRow({ firstReplyDate: '2026-12-03' }))).toBe('维修中')
  expect(statusOf(statusRow({ replyDate: '2026-12-03', repairer: '模房甲' }))).toBe('维修中')
  expect(statusOf(statusRow({ arriveDate: '2026-12-04', replyDate: '2026-12-03' }))).toBe('待试模')
  expect(statusOf(statusRow({ trialDate: '2026-12-05', arriveDate: '2026-12-04' }))).toBe('待确认')
  expect(statusOf(statusRow({ confirmDate: '2026-12-06', trialDate: '2026-12-05' }))).toBe('待判定')
  expect(statusOf(statusRow({ result: 'OK', confirmDate: '2026-12-06', trialDate: '2026-12-05' }))).toBe('已结案')
  expect(statusOf(statusRow({ result: 'NG', confirmDate: '2026-12-06', trialDate: '2026-12-05' }))).toBe('待返修')
  expect(statusOf(statusRow({ result: 'NG' }))).toBe('待返修')
  expect(policyFor(access(admin, '注塑'), statusRow({ result: 'NG', trialDate: '2026-12-05' })).status)
    .toBe('待返修')

  // 节点收口：维修人只在已接单至待试模可填回复与到车间，之后交回制工与确认人
  const repairer = access(repairTeam, '注塑')
  const repairerRow = (fields: Record<string, string>) => policyFor(repairer, { id: 'r-repair', site: '注塑',
    reporterId: 'u-rep', reporter: '报修甲', dept: '生产', repairerId: 'u-mf', repairer: '模房甲', ...fields })
  expect(repairerRow({}).fields).toEqual(['replyDate', 'arriveDate'])
  expect(repairerRow({ firstReplyDate: '2026-12-03' }).fields).toEqual(['replyDate', 'arriveDate'])
  expect(repairerRow({ arriveDate: '2026-12-04' }).fields).toEqual(['replyDate', 'arriveDate'])
  expect(repairerRow({ trialDate: '2026-12-05' }).fields).toEqual([])
  expect(repairerRow({ result: 'OK', trialDate: '2026-12-05', confirmDate: '2026-12-06' }).fields).toEqual([])
  expect(policyFor(access({ id: 'u-mf2', name: '模房乙', dept: '模具维修', wr: '模房', admin: false,
    repairLeader: false }, '注塑'), { id: 'r-repair', site: '注塑', reporterId: 'u-rep', dept: '生产',
    repairerId: 'u-mf', repairer: '模房甲', firstReplyDate: '2026-12-03' }).fields).toEqual([])
  expect(policyFor(access(worker, '注塑'), { id: 'r-repair', site: '注塑', reporterId: 'u-rep', dept: '生产',
    repairerId: 'u-mf', repairer: '模房甲', trialDate: '2026-12-05', confirmer: '他人' }).fields)
    .toEqual(['no', 'moldNo', 'openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
      'defect', 'reporter', 'dept', 'trialDate', 'confirmDate', 'result'])
})

it('未注入原 CJS 在人员 ID 与姓名一致时保持字段兼容', () => {
  const users: MaintenancePersonnel[] = [
    admin, lead, planUser, worker, repairTeam,
    { id: 'u-zg2', name: '制工乙', dept: '制造工程', wr: '制工', admin: false, repairLeader: false },
    { id: 'u-mf2', name: '模房乙', dept: '模具维修', wr: '模房', admin: false, repairLeader: false },
    { id: 'u-yz-zg', name: '压铸制工', dept: '制造工程', wr: '', wrYz: '制工', admin: false, repairLeader: false },
    { id: 'u-yz-mf', name: '压铸模房', dept: '模具维修', wr: '', wrYz: '模房', admin: false, repairLeader: false },
    { id: 'u-yz-jh', name: '压铸计划', dept: '前制程计划', wr: '', wrYz: '计划', admin: false, repairLeader: false },
    { id: 'u-rep', name: '报修甲', dept: '生产', wr: '制工', admin: false, repairLeader: false },
    { id: 'u-peer', name: '同部丙', dept: '生产', wr: '制工', admin: false, repairLeader: false },
    { id: 'u-read', name: '查阅甲', dept: '生产', admin: false, repairLeader: false },
  ]
  const rows: MaintenanceRow[] = [
    { id: 'r1', site: '压铸', reporterId: 'u-zg', reporter: '制工甲', dept: '制造工程', repairerId: 'u-yz-mf',
      repairer: '压铸模房', confirmerId: 'u-zg2', confirmer: '制工乙', replyDate: '2026-12-05' },
    { id: 'r2', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产' },
    { id: 'r3', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产', result: 'OK',
      trialDate: '2026-12-05', confirmDate: '2026-12-06', repairerId: 'u-mf', repairer: '模房甲' },
    { id: 'r4', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产', result: 'NG',
      trialDate: '2026-12-05' },
    { id: 'r5', site: '注塑', reporterId: 'u-read', reporter: '查阅甲', dept: '生产', repairerId: 'u-mf',
      repairer: '模房甲', arriveDate: '2026-12-04' },
    { id: 'r6', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产', repairerId: 'u-mf',
      repairer: '模房甲', trialDate: '2026-12-05' },
    { id: 'r7', site: '压铸', reporterId: 'u-yz-zg', reporter: '压铸制工', dept: '制造工程' },
    { id: 'r8', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产', repairerId: 'u-mf',
      repairer: '模房甲', confirmDate: '2026-12-06' },
  ]
  const { createMaintenanceRules: createLegacyRules } = require('./maintenance-rules.cjs')
  const rules = createLegacyRules({ users }, '2026-12-17')
  for (const row of rows) {
    for (const personnel of users) {
      const legacy = rules.repairView(personnel, row)
      const current = policyFor(access(personnel, row.site as string), row)
      expect({ id: row.id, user: personnel.id, status: current.status, fields: current.fields })
        .toEqual({ id: row.id, user: personnel.id, status: legacy.status, fields: legacy.perms })
    }
  }
})

it('历史姓名不授予本人权限，匹配人员 ID 才授予本人权限', () => {
  const aged: MaintenancePersonnel = { id: 'u-rep', name: '报修甲', dept: '生产', wr: '制工', admin: false,
    repairLeader: false }
  // 无 ID 只保留独立角色权限，与旧 CJS 姓名授权有意不同
  expect(policyFor(access(aged, '注塑'), { id: 'r-legacy', site: '注塑', reporter: '报修甲', dept: '生产' }).fields)
    .toEqual(['no', 'moldNo', 'openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
      'defect', 'reporter', 'dept'])
  // 同一历史姓名但人员 ID 归属他人：姓名不再授权
  expect(policyFor(access(aged, '注塑'), { id: 'r-id', site: '注塑', reporterId: 'u-other', reporter: '报修甲',
    dept: '生产' }).fields)
    .toEqual(['no', 'moldNo', 'openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
      'defect', 'reporter', 'dept'])
  // 人员 ID 为本人的单，即使历史姓名不同也按本人授权
  expect(policyFor(access(aged, '注塑'), { id: 'r-id', site: '注塑', reporterId: 'u-rep', reporter: '旧姓名',
    dept: '生产' }).fields)
    .toEqual(['partNo', 'partName', 'abnormalType', 'defect', 'remark', 'no', 'moldNo', 'openDate', 'cause',
      'action', 'reporter', 'dept'])
})

it('同名不同 ID 或无 ID 的维修人不能获得本人节点字段', () => {
  for (const repairerId of [undefined, '', 'other-person']) {
    const row: MaintenanceRow = { id: 'r-identity', site: '注塑', repairer: repairTeam.name }
    if (repairerId !== undefined) row.repairerId = repairerId
    const policy = policyFor(access(repairTeam, '注塑'), row)
    expect(policy.fields).toEqual([])
    expect(policy.role).not.toBe('维修人')
  }
  const own = policyFor(access(repairTeam, '注塑'), {
    id: 'r-own', site: '注塑', repairerId: repairTeam.id, repairer: '历史旧姓名',
  })
  expect(own.fields).toEqual(['replyDate', 'arriveDate'])
  expect(own.role).toBe('维修人')
})

it('策略明确返回 actions 数组契约', () => {
  expect(policyFor(access(admin, '注塑'), { id: 'r-actions' })).toHaveProperty('actions', [])
})

it('通过 handleMaintenance 参数注入 TypeScript 规则，旧页输出不变', async () => {
  const personnel = { id: 'u-rep', username: 'repair-a', name: '报修甲', dept: '生产', admin: false,
    repairLeader: false, wr: '计划', site: '注塑' }
  const row = { id: 'r1', site: '注塑', reporterId: 'u-rep', reporter: '报修甲', dept: '生产',
    repairerId: 'u-mf', repairer: '模房甲', firstReplyDate: '2026-12-03' }
  const digest = createHash('sha256').update('policy-session-token').digest('hex')
  const state = { users: [personnel], repairs: [row], attendance: {},
    sessions: { [digest]: { userId: 'u-rep', createdAt: Date.now() } }, retired: [] }
  const request = { method: 'GET', url: '/api/repairs/r1',
    headers: { authorization: 'Bearer policy-session-token' }, body: {} }
  const credentials = { verify: vi.fn(), hash: vi.fn() }
  const existing = await handleMaintenance(request, state, credentials, new Set())
  const injected = await handleMaintenance(request, state, credentials, new Set(), undefined, undefined,
    { statusOf, policyFor, capabilitiesOf, writeRoleOf })
  expect(existing.status).toBe(200)
  expect(injected.status).toBe(200)
  expect(injected.body).toBe(existing.body)
  expect(JSON.parse(existing.body)).toMatchObject({ repair: { status: '维修中', myRole: '报修人',
    perms: ['urgentDate', 'queueNo', 'priority', 'reqDate', 'firstReplyDate'] } })
})

type MaintenanceHandler = (
  request: { method: string; url: string; headers: { authorization?: string }; body: object },
  state: object,
  credentials: object,
  revocations: Set<string>,
  queries?: undefined,
  identity?: undefined,
  policy?: MaintenancePolicyFunctions,
) => Promise<{ status: number; body: string }>

const handleMaintenance: MaintenanceHandler = require('./maintenance-rules.cjs')
