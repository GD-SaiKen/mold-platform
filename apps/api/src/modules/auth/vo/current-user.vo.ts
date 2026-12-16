import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class UserPermissionsVo {
  @ApiProperty() admin!: boolean
  @ApiProperty() canCreateMolds!: boolean
  @ApiProperty() repairTeam!: boolean
  @ApiProperty() repairLeader!: boolean
  @ApiProperty({ type: [String] }) supervisorRoles!: string[]
  @ApiProperty({ type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } })
  fieldGrants!: Record<string, string[]>
}

export class CurrentUserVo {
  @ApiProperty() id!: string
  @ApiProperty() username!: string
  @ApiProperty() displayName!: string
  @ApiProperty({ type: [String] }) roles?: string[]
  @ApiPropertyOptional() legacyRole?: string
  @ApiPropertyOptional() legacyPosition?: number
  @ApiProperty() mustChangePassword!: boolean
  @ApiProperty() canManageCredentials!: boolean
  @ApiProperty({ type: UserPermissionsVo }) permissions!: UserPermissionsVo
}
