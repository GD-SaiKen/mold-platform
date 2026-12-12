import { ApiProperty } from '@nestjs/swagger'
import { IsString, Length, MaxLength, MinLength } from 'class-validator'

export class LoginDto {
  @ApiProperty()
  @IsString()
  @Length(1, 128)
  username!: string

  @ApiProperty({ writeOnly: true })
  @IsString()
  @Length(1, 1024)
  password!: string
}

export class ChangePasswordDto {
  @ApiProperty({ writeOnly: true })
  @IsString()
  @Length(1, 1024)
  oldPassword!: string

  @ApiProperty({ writeOnly: true, minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  newPassword!: string
}

export class LegacyChangePasswordDto extends ChangePasswordDto {
  @ApiProperty({ writeOnly: true, minLength: 6, maxLength: 72 })
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  declare newPassword: string
}
