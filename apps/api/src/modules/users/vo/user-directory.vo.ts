import { ApiProperty } from '@nestjs/swagger'
import { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'

export class UserOptionVo {
  @ApiProperty() id!: string
  @ApiProperty() displayName!: string
  @ApiProperty({ type: [String] }) roles!: string[]
  @ApiProperty() repairTeam!: boolean
}

export class UserPermissionRowVo extends CurrentUserVo {
  @ApiProperty({ type: [String] }) declare roles: string[]
}

export class UserPermissionsPageVo {
  @ApiProperty({ type: [UserPermissionRowVo] }) list!: UserPermissionRowVo[]
  @ApiProperty() total!: number
  @ApiProperty() page!: number
  @ApiProperty() pageSize!: number
}
