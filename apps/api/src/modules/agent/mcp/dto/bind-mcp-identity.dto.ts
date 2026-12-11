import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'

export class BindMcpIdentityDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(512) issuer!: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(255) subject!: string
  @ApiProperty() @IsUUID() userId!: string
}
