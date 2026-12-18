/** 按单写入 DTO；未知字段由全局 whitelist 拒绝，目标节点由命令服务复核。 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsOptional, IsString, Min } from 'class-validator'
import { MaintenanceSiteDto } from './maintenance-ledger-query.dto'

export class MaintenanceOrderCreateDto extends MaintenanceSiteDto {
  @ApiPropertyOptional() @IsOptional() @IsString() no?: string
  @ApiPropertyOptional() @IsOptional() @IsString() moldNo?: string
  @ApiPropertyOptional() @IsOptional() @IsString() partNo?: string
  @ApiPropertyOptional() @IsOptional() @IsString() partName?: string
  @ApiPropertyOptional() @IsOptional() @IsString() abnormalType?: string
  @ApiPropertyOptional() @IsOptional() @IsString() priority?: string
  @ApiPropertyOptional() @IsOptional() @IsString() queueNo?: string
  @ApiPropertyOptional() @IsOptional() @IsString() defect?: string
  @ApiPropertyOptional() @IsOptional() @IsString() reporter?: string
  @ApiPropertyOptional() @IsOptional() @IsString() repairer?: string
  @ApiPropertyOptional() @IsOptional() @IsString() confirmer?: string
  @ApiPropertyOptional() @IsOptional() @IsString() reporterId?: string | null
  @ApiPropertyOptional() @IsOptional() @IsString() repairerId?: string | null
  @ApiPropertyOptional() @IsOptional() @IsString() confirmerId?: string | null
  @ApiPropertyOptional() @IsOptional() @IsString() dept?: string
  @ApiPropertyOptional() @IsOptional() @IsString() openDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() reqDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() urgentDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() firstReplyDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() replyDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() arriveDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() trialDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() confirmDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() result?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cause?: string
  @ApiPropertyOptional() @IsOptional() @IsString() action?: string
  @ApiPropertyOptional() @IsOptional() @IsString() remark?: string
  @ApiPropertyOptional() @IsOptional() @IsString() acceptDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() acceptResult?: string
  @ApiPropertyOptional() @IsOptional() @IsString() acceptRemark?: string
}
export class MaintenanceOrderUpdateDto extends MaintenanceOrderCreateDto {
  @ApiProperty() @IsInt() @Min(1) version!: number
}
export class MaintenanceOrderVersionDto extends MaintenanceSiteDto {
  @ApiProperty() @IsInt() @Min(1) version!: number
}
export class MaintenanceOrderAcceptanceDto extends MaintenanceOrderVersionDto {
  @ApiProperty() @IsString() result!: string
  @ApiPropertyOptional() @IsOptional() @IsString() acceptDate?: string
  @ApiPropertyOptional() @IsOptional() @IsString() remark?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cause?: string
}
