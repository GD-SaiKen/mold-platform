/**
 * @file 维护平台菜单
 * @description 独立维护入口和路由名称
 * @author Codex
 * @date 2026-12-17
 */
export const maintenanceMenu = [
  { name: 'maintenance-home', label: '工作台' },
  { name: 'maintenance-repairs', label: '工单台账' },
  { name: 'maintenance-todos', label: '我的待办' },
  { name: 'maintenance-plans', label: '修模计划' },
  { name: 'maintenance-molds', label: '按模追溯' },
] as const
