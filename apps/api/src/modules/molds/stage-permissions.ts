import type { UserPermissionsVo } from '@/modules/auth/vo/current-user.vo'
import { stageFields } from './stage-definitions'

export function writableStageFields(permissions: UserPermissionsVo, stage: { code: string; role: string }) {
  if (permissions.admin || permissions.supervisorRoles.includes(stage.role)) return [...stageFields]
  const grant = permissions.fieldGrants[stage.code]
  return stageFields.filter((field) => grant?.includes(field))
}
