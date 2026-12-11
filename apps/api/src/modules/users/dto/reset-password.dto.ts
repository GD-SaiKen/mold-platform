import { ApiProperty } from '@nestjs/swagger'
import { IsString, Length } from 'class-validator'

export class ResetPasswordDto {
  @ApiProperty({ writeOnly: true, minLength: 8, maxLength: 72 })
  @IsString()
  @Length(8, 72)
  temporaryPassword!: string
}
