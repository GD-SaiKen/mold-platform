const entries = [
  { path: '/molds', label: '新模台账', section: '新模进度' },
  { path: '/molds/achievement', label: '新模达成率', section: '新模进度' },
  { path: '/agent/notifications', label: '站内提醒', section: '新模进度' },
  { path: '/repairs', label: '维修台账', section: '旧模维修' },
  { path: '/repair-molds', label: '按模号查询', section: '旧模维修' },
  { path: '/repair-stats', label: '维修统计', section: '旧模维修' },
  { path: '/users/permissions', label: '权限一览', section: '系统管理', admin: true },
]

export function visibleMenu(admin: boolean) {
  return entries.filter((entry) => !entry.admin || admin)
}
