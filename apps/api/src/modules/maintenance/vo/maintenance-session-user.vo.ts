/**
 * @file 维护平台会话身份
 * @description 只暴露当前维护人员及其厂区，不暴露主账号角色或凭据
 * @author Codex
 * @date 2026-12-16
 */
import { ApiProperty } from '@nestjs/swagger'

export class MaintenanceSessionUserVo {
  @ApiProperty() id!: string
  @ApiProperty() username!: string
  @ApiProperty() name!: string
  @ApiProperty({ type: [String] }) sites!: string[]
  @ApiProperty() mustChangePassword!: boolean
}
