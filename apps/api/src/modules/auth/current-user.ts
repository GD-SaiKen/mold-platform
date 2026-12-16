import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { Request } from 'express'
import type { Prisma } from '@/generated/prisma/client'
import type { CurrentUserVo } from './vo/current-user.vo'

export const currentUserSelect = {
  id: true,
  username: true,
  displayName: true,
  roles: true,
  legacyRole: true,
  legacyPosition: true,
  mustChangePassword: true,
  canManageCredentials: true,
  admin: true,
  canCreateMolds: true,
  repairTeam: true,
  repairLeader: true,
  supervisorRoles: true,
  fieldGrants: true,
} as const satisfies Prisma.UserSelect

type UserRecord = Prisma.UserGetPayload<{ select: typeof currentUserSelect }>

export function mapCurrentUser(user: UserRecord): CurrentUserVo {
  const grants = user.fieldGrants
  const fieldGrants: Record<string, string[]> = {}
  if (grants && typeof grants === 'object' && !Array.isArray(grants)) {
    for (const [stage, fields] of Object.entries(grants)) {
      if (Array.isArray(fields)) fieldGrants[stage] = fields.filter((value): value is string => typeof value === 'string')
    }
  }
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    roles: user.roles,
    legacyRole: user.legacyRole ?? (user.admin ? '管理员' : user.roles[0]),
    legacyPosition: user.legacyPosition ?? undefined,
    mustChangePassword: user.mustChangePassword,
    canManageCredentials: user.canManageCredentials,
    permissions: {
      admin: user.admin,
      canCreateMolds: user.canCreateMolds,
      repairTeam: user.repairTeam,
      repairLeader: user.repairLeader,
      supervisorRoles: user.supervisorRoles,
      fieldGrants,
    },
  }
}

export interface SessionRequest extends Request {
  user: CurrentUserVo
  sessionDigest: string
}

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<SessionRequest>().user,
)
