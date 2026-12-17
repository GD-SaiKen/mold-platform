/**
 * @file 维护台账查询参数
 * @description 3100 兼容列表与导出共用的查询字段
 * @author Codex
 * @date 2026-12-16
 */
import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsOptional, IsString, Min } from 'class-validator'

export class MaintenanceSiteDto {
  @ApiPropertyOptional() @IsOptional() @IsString() site?: string
}

export class MaintenanceOrderFiltersDto extends MaintenanceSiteDto {
  @ApiPropertyOptional() @IsOptional() @IsString() scope?: string
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() type?: string
  @ApiPropertyOptional() @IsOptional() @IsString() repairer?: string
  @ApiPropertyOptional() @IsOptional() @IsString() moldNo?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional() @IsOptional() @IsString() from?: string
  @ApiPropertyOptional() @IsOptional() @IsString() to?: string
  @ApiPropertyOptional() @IsOptional() @IsString() dept?: string
  @ApiPropertyOptional() @IsOptional() @IsString() mine?: string
  @ApiPropertyOptional() @IsOptional() @IsString() accept?: string
  @ApiPropertyOptional() @IsOptional() @IsString() pri?: string
  @ApiPropertyOptional() @IsOptional() @IsString() missing?: string
  @ApiPropertyOptional() @IsOptional() @IsString() judge?: string
}

export class MaintenanceLedgerQueryDto extends MaintenanceOrderFiltersDto {
  @ApiPropertyOptional({ default: 60, maximum: 300 })
  @IsInt()
  @Min(1)
  limit = 60

  @ApiPropertyOptional({ default: 0 })
  @IsInt()
  @Min(0)
  offset = 0
}
