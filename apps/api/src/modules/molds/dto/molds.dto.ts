import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString,
  Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested,
} from 'class-validator'
import { PaginationDto } from '@/common/http/pagination.dto'
import { ValidBusinessDate } from '@/common/time/date-field'
import { moldRoles, moldStatuses } from '@/modules/molds/stage-definitions'

export class MoldQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional({ enum: moldStatuses }) @IsOptional() @IsIn(moldStatuses) status?: string
  @ApiPropertyOptional()
  @Transform(({ value }) => value === '1' || value === 'true' ? true : value === '0' || value === 'false' ? false : value)
  @IsOptional() @IsBoolean() mine?: boolean
}

class AssignmentDto {
  @ApiProperty({ enum: moldRoles }) @IsIn(moldRoles) role!: string
  @ApiProperty({ type: String, nullable: true }) @ValidateIf((_object, value) => value !== null)
  @IsString() @MinLength(1) @MaxLength(128) userId!: string | null
}

export class CreateMoldDto {
  @ApiProperty() @IsString() @MaxLength(100) @MinLength(1) code!: string
  @ApiProperty() @IsString() @MaxLength(120) @MinLength(1) species!: string
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsString() @MaxLength(120) category?: string
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsString() @MaxLength(120) partNo?: string
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsString() @MaxLength(120) material?: string
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsString() @MaxLength(160) productName?: string
  @ApiPropertyOptional() @ValidateIf((_object, value) => value !== undefined) @IsString() @MaxLength(4000) remark?: string
  @ApiPropertyOptional({ type: [AssignmentDto] })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => AssignmentDto)
  assignments?: AssignmentDto[]
}

export class VersionDto {
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) version!: number
}

export class PatchMoldDto extends PartialType(OmitType(CreateMoldDto, ['code'] as const), { skipNullProperties: false }) {
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) version!: number
  @ApiPropertyOptional({ enum: moldStatuses }) @ValidateIf((_object, value) => value !== undefined)
  @IsIn(moldStatuses) status?: string
}

export class PatchStageDto extends VersionDto {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() planDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() startDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @ValidBusinessDate() completeDate?: string | null
  @ApiPropertyOptional({ minimum: 0, maximum: 100 }) @ValidateIf((_object, value) => value !== undefined)
  @IsInt() @Min(0) @Max(100) progress?: number
}
