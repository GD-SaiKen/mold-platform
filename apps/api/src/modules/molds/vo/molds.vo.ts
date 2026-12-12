import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { moldRoles, moldStatuses, stageFields } from '@/modules/molds/stage-definitions'

export class MoldAssignmentVo {
  @ApiProperty({ enum: moldRoles }) role!: string
  @ApiProperty({ type: String, nullable: true }) userId!: string | null
  @ApiProperty() displayName!: string
}

export class MoldStageVo {
  @ApiProperty() id!: string
  @ApiProperty() code!: string
  @ApiProperty() name!: string
  @ApiProperty({ enum: moldRoles }) role!: string
  @ApiProperty({ type: String, nullable: true }) planDate!: string | null
  @ApiProperty({ type: String, nullable: true }) startDate!: string | null
  @ApiProperty({ type: String, nullable: true }) completeDate!: string | null
  @ApiProperty() progress!: number
  @ApiProperty() version!: number
  @ApiProperty() delayed!: boolean
  @ApiProperty({ type: String, nullable: true }) updatedBy!: string | null
  @ApiProperty({ type: String, nullable: true }) reportedAt!: string | null
  @ApiProperty({ enum: stageFields, isArray: true }) writableFields!: string[]
  @ApiProperty() invalidPlan!: boolean
  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  legacyDates?: Record<string, string>
}

export class MoldSummaryVo {
  @ApiProperty() id!: string
  @ApiProperty() code!: string
  @ApiProperty() species!: string
  @ApiProperty() category!: string
  @ApiProperty() partNo!: string
  @ApiProperty() productName!: string
  @ApiProperty({ enum: moldStatuses }) status!: string
  @ApiProperty() progress!: number
  @ApiProperty() delayedCount!: number
  @ApiProperty() doneCount!: number
  @ApiProperty() version!: number
  @ApiProperty({ type: [MoldAssignmentVo] }) assignments!: MoldAssignmentVo[]
}

export class MoldDetailVo extends MoldSummaryVo {
  @ApiProperty() material!: string
  @ApiProperty() remark!: string
  @ApiProperty({ type: [String] }) products!: string[]
  @ApiProperty({ type: [MoldStageVo] }) stages!: MoldStageVo[]
}

export class MoldListVo {
  @ApiProperty({ type: [MoldSummaryVo] }) list!: MoldSummaryVo[]
  @ApiProperty() total!: number
  @ApiProperty() page!: number
  @ApiProperty() pageSize!: number
}

export class MoldBoardPageVo extends MoldListVo {
  @ApiProperty({ type: [MoldDetailVo] }) declare list: MoldDetailVo[]
}
