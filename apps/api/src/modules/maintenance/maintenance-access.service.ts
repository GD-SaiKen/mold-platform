/**
 * @file 维护 V2 访问控制
 * @description 同一事务内验证维护绑定、改密状态与当前厂区权限
 * @author Codex
 * @date 2026-12-17
 */
import type { Prisma } from '@/generated/prisma/client'

import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common'
import { businessDate } from '@/common/time/business-date'

import { MaintenanceIdentityService, maintenanceSites } from './maintenance-identity.service'
import { createMaintenanceRules, type MaintenancePermissions, type MaintenancePersonnel } from './maintenance-read-rules'

export type MaintenanceAccess = {
  personnel: MaintenancePersonnel
  site: string
  permissions: MaintenancePermissions
  today: string
}

@Injectable()
export class MaintenanceAccessService {
  constructor(private readonly identities: MaintenanceIdentityService) {}

  async resolveAccess(tx: Prisma.TransactionClient, digest: string, site: string): Promise<MaintenanceAccess> {
    if (!digest) throw new UnauthorizedException('请先登录')
    const { actor, profile } = await this.identities.resolveSession('cookie', digest, tx)
    if (actor.mustChangePassword) throw new ForbiddenException('请先修改密码')
    const account = await tx.maintenanceAccount.findUnique({ where: { id: profile.id }, select: { payload: true } })
    if (!account) throw new UnauthorizedException('维护平台账号或会话无效')
    return this.forPersonnel(profile.id, account.payload as Record<string, unknown>, site)
  }

  /** 仅接收已由会话桥接验证过的人员，不能从请求姓名推断身份。 */
  forPersonnel(id: string, payload: Record<string, unknown>, site: string): MaintenanceAccess {
    if (payload.disabled || payload.mustChangePwd) throw new ForbiddenException('账号停用或需要修改密码')
    const sites = maintenanceSites(payload)
    const effectiveSite = site || sites[0]
    if (!sites.includes(effectiveSite)) throw new ForbiddenException('无权访问所选厂区')
    const personnel: MaintenancePersonnel = {
      id,
      name: typeof payload.name === 'string' ? payload.name : '',
      dept: typeof payload.dept === 'string' ? payload.dept : '',
      wr: typeof payload.wr === 'string' ? payload.wr : undefined,
      wrYz: typeof payload.wrYz === 'string' || payload.wrYz === null ? payload.wrYz : undefined,
      title: typeof payload.title === 'string' ? payload.title : undefined,
      admin: Boolean(payload.admin),
      repairLeader: Boolean(payload.repairLeader),
    }
    const today = businessDate(new Date())
    const permissions = createMaintenanceRules({ users: [] }, today).capabilities(personnel, effectiveSite)
    return { personnel, site: effectiveSite, permissions, today }
  }
}
