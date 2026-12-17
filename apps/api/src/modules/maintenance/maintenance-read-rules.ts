/**
 * @file 维护台账共用展示规则
 * @description 声明原版状态、时效、字段权限和 CSV 投影的类型边界，并注入 TypeScript 策略
 * @author Codex
 * @date 2026-12-17
 */
import type { MaintenanceRow } from './maintenance-snapshot'
import type { MaintenanceOrderVo } from '@/modules/maintenance/vo/maintenance-page.vo'

import { capabilitiesOf, policyFor, writeRoleOf, type MaintenancePolicyFunctions } from './domain/maintenance-policy'
import { statusOf } from './domain/maintenance-status'

type PersonnelDepartment = { name: string; dept: string | null }

export type MaintenancePersonnel = PersonnelDepartment & {
  id: string
  wr?: string
  wrYz?: string | null
  title?: string
  admin: boolean
  repairLeader: boolean
}

export type MaintenancePermissions = {
  dept: string
  report: boolean
  repair: boolean
  confirm: boolean
  manage: boolean
  admin: boolean
}

type CalculatedOrderFields = Pick<MaintenanceOrderVo, 'repairDept' | 'status' | 'sla' | 'judge' | 'perms' | 'myRole'>

type MaintenanceRules = {
  capabilities: (personnel: MaintenancePersonnel, site: string) => MaintenancePermissions
  repairView: (personnel: MaintenancePersonnel, row: MaintenanceRow) => CalculatedOrderFields
}

type CreateMaintenanceRules = (db: { users: PersonnelDepartment[] }, today: string) => MaintenanceRules

const rulesModule: {
  createMaintenanceRules: (db: { users: PersonnelDepartment[] }, today: string, policy?: MaintenancePolicyFunctions) => MaintenanceRules
  ledgerCsvLines: (orders: MaintenanceOrderVo[], includeId: boolean) => string[]
} = require('./maintenance-rules.cjs')

/** TypeScript 域模块注入旧规则工厂：状态、能力与字段授权与旧页共用同一实现。 */
const maintenancePolicy: MaintenancePolicyFunctions = { statusOf, policyFor, capabilitiesOf, writeRoleOf }

export const createMaintenanceRules: CreateMaintenanceRules = (db, today) =>
  rulesModule.createMaintenanceRules(db, today, maintenancePolicy)

export const ledgerCsvLines: (orders: MaintenanceOrderVo[], includeId: boolean) => string[] =
  rulesModule.ledgerCsvLines
