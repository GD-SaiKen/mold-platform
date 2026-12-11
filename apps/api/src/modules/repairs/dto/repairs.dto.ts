import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength, ValidateIf } from 'class-validator'
import { PaginationDto } from '@/common/http/pagination.dto'
import { ValidBusinessDate } from '@/common/time/date-field'
import { abnormalTypes, repairPriorities, repairStatuses, type RepairStatus } from '../repair-status'

export const repairScopes = ['all', 'mine', 'open', 'overdue'] as const

export class RepairQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) q?: string
  @ApiPropertyOptional({ enum: repairStatuses }) @IsOptional() @IsIn(repairStatuses) status?: RepairStatus
  @ApiPropertyOptional({ example: '待接单,已接单,维修中' })
  @Transform(({ value }) => typeof value === 'string' ? value.split(',') : value)
  @IsOptional() @IsArray() @ArrayMaxSize(repairStatuses.length) @IsIn(repairStatuses, { each: true })
  statuses?: RepairStatus[]
  @ApiPropertyOptional({ enum: abnormalTypes }) @IsOptional() @IsIn(abnormalTypes) abnormalType?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(128) repairerId?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) repairerName?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) moldNo?: string
  @ApiPropertyOptional() @IsOptional() @ValidBusinessDate() from?: string
  @ApiPropertyOptional() @IsOptional() @ValidBusinessDate() to?: string
  @ApiPropertyOptional({ enum: repairScopes }) @IsOptional() @IsIn(repairScopes) scope?: typeof repairScopes[number]
}

export class RepairVersionDto {
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) version!: number
}

export class CreateRepairDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(150) moldNo!: string
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(150) partNo?: string
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(180) partName?: string
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(4000) defect?: string
  @ApiPropertyOptional({ enum: [...abnormalTypes, ''] })
  @ValidateIf((_, value) => value !== undefined) @IsIn([...abnormalTypes, '']) abnormalType?: string
  @ApiPropertyOptional({ enum: repairPriorities })
  @ValidateIf((_, value) => value !== undefined) @IsIn(repairPriorities) priority?: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() reqDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MinLength(1) @MaxLength(128) repairerId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MinLength(1) @MaxLength(128) confirmerId?: string | null
}

export class CreateUnidentifiedRepairDto extends OmitType(CreateRepairDto, ['moldNo', 'confirmerId'] as const) {
  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(4000)
  remark?: string
}

export class PatchRepairDto extends PartialType(OmitType(CreateRepairDto, ['moldNo'] as const), { skipNullProperties: false }) {
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) version!: number
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() openDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() firstReplyDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() replyDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() arriveDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() trialDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() confirmDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsIn(['OK', 'NG']) result?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MinLength(1) @MaxLength(128) reporterId?: string | null
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(4000) cause?: string
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(4000) action?: string
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(4000) remark?: string
}
