/**
 * @file 维护台账共用展示规则
 * @description 声明原版状态、时效、字段权限和 CSV 投影的类型边界
 * @author Codex
 * @date 2026-12-17
 */
import type { MaintenanceRow } from './maintenance-snapshot'
import type { MaintenanceOrderVo } from '@/modules/maintenance/vo/maintenance-page.vo'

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

export const { createMaintenanceRules, ledgerCsvLines }: {
  createMaintenanceRules: (db: { users: PersonnelDepartment[] }, today: string) => {
    capabilities: (personnel: MaintenancePersonnel, site: string) => MaintenancePermissions
    repairView: (personnel: MaintenancePersonnel, row: MaintenanceRow) => CalculatedOrderFields
  }
  ledgerCsvLines: (orders: MaintenanceOrderVo[], includeId: boolean) => string[]
} = require('./maintenance-rules.cjs')
