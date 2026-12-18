/**
 * @file 维护 V2 台账响应
 * @description 描述工单展示、近期日志及月汇总的公开字段
 * @author Codex
 * @date 2026-12-17
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class MaintenanceOrderActionsVo {
  @ApiProperty() claim!: boolean
  @ApiProperty() urge!: boolean
  @ApiProperty() accept!: boolean
  @ApiProperty() delete!: boolean
}

class MaintenanceSlaVo {
  @ApiProperty({ type: String, nullable: true }) replyDue!: string | null
  @ApiProperty({ type: Boolean, nullable: true }) replyOk!: boolean | null
  @ApiProperty({ type: String, nullable: true }) trialDue!: string | null
  @ApiProperty({ type: Boolean, nullable: true }) trialOk!: boolean | null
  @ApiProperty({ type: String, nullable: true }) confirmDue!: string | null
  @ApiProperty({ type: Boolean, nullable: true }) confirmOk!: boolean | null
  @ApiProperty() overdueReply!: boolean
  @ApiProperty() overdueClose!: boolean
  @ApiProperty({ type: Number, nullable: true }) cycleDays!: number | null
  @ApiProperty({ type: Number, nullable: true }) ageDays!: number | null
}

class MaintenanceJudgeVo {
  @ApiProperty() n!: string
  @ApiProperty() t!: string
  @ApiProperty() u!: string
  @ApiProperty() v!: string
  @ApiProperty() w!: string
  @ApiProperty() pr!: string
  @ApiProperty() jump!: boolean
}

class MaintenanceLogChangeVo {
  @ApiProperty() field!: string
  @ApiPropertyOptional({ nullable: true }) from?: string | number | boolean | null
  @ApiPropertyOptional({ nullable: true }) to?: string | number | boolean | null
}

class MaintenanceLogVo {
  @ApiPropertyOptional() actorId?: string
  @ApiPropertyOptional({ type: [MaintenanceLogChangeVo] }) changes?: MaintenanceLogChangeVo[]
  @ApiPropertyOptional() at?: string
  @ApiPropertyOptional() by?: string
  @ApiPropertyOptional() action?: string
  @ApiPropertyOptional() field?: string
  @ApiPropertyOptional() label?: string
  @ApiPropertyOptional({ oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }], nullable: true })
  from?: string | number | boolean | null

  @ApiPropertyOptional({ oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }], nullable: true })
  to?: string | number | boolean | null
}

export class MaintenanceOrderVo {
  @ApiProperty() id!: string
  @ApiProperty() version!: number
  @ApiProperty({ type: String, nullable: true }) reporterId!: string | null
  @ApiProperty({ type: String, nullable: true }) repairerId!: string | null
  @ApiProperty({ type: String, nullable: true }) confirmerId!: string | null
  @ApiProperty() no!: string
  @ApiProperty() moldNo!: string
  @ApiProperty() partNo!: string
  @ApiProperty() partName!: string
  @ApiProperty() site!: string
  @ApiProperty() abnormalType!: string
  @ApiProperty() priority!: string
  @ApiProperty() queueNo!: string
  @ApiProperty() defect!: string
  @ApiProperty() reporter!: string
  @ApiProperty() dept!: string
  @ApiProperty() repairer!: string
  @ApiProperty() repairDept!: string
  @ApiProperty() confirmer!: string
  @ApiProperty({ type: String, nullable: true }) openDate!: string | null
  @ApiProperty({ type: String, nullable: true }) reqDate!: string | null
  @ApiProperty({ type: String, nullable: true }) firstReplyDate!: string | null
  @ApiProperty({ type: String, nullable: true }) replyDate!: string | null
  @ApiProperty({ type: String, nullable: true }) arriveDate!: string | null
  @ApiProperty({ type: String, nullable: true }) trialDate!: string | null
  @ApiProperty({ type: String, nullable: true }) confirmDate!: string | null
  @ApiProperty({ type: String, nullable: true }) urgentDate!: string | null
  @ApiProperty() result!: string
  @ApiProperty() cause!: string
  @ApiProperty() action!: string
  @ApiProperty() remark!: string
  @ApiProperty({ type: String, nullable: true }) acceptDate!: string | null
  @ApiProperty() acceptResult!: string
  @ApiProperty() acceptRemark!: string
  @ApiProperty() urgeCount!: number
  @ApiProperty({ type: String, nullable: true }) lastUrgeAt!: string | null
  @ApiProperty() source!: string
  @ApiProperty({ type: String, nullable: true }) updatedAt!: string | null
  @ApiProperty() updatedBy!: string
  @ApiProperty() status!: string
  @ApiProperty({ type: MaintenanceSlaVo }) sla!: MaintenanceSlaVo
  @ApiProperty({ type: MaintenanceJudgeVo }) judge!: MaintenanceJudgeVo
  @ApiProperty({ type: [String] }) perms!: string[]
  @ApiProperty() myRole!: string
}

export class MaintenanceOrderDetailVo extends MaintenanceOrderVo {
  @ApiProperty({ type: MaintenanceOrderActionsVo }) actions!: MaintenanceOrderActionsVo
  @ApiProperty({ type: [MaintenanceLogVo] }) log!: MaintenanceLogVo[]
}

export class MaintenancePageVo {
  @ApiProperty({ type: [MaintenanceOrderVo] }) list!: MaintenanceOrderVo[]
  @ApiProperty() total!: number
  @ApiProperty() page!: number
  @ApiProperty() pageSize!: number
}

class MaintenanceLedgerTotalVo {
  @ApiProperty() orders!: number
}

class MaintenanceLedgerBucketVo extends MaintenanceLedgerTotalVo {
  @ApiProperty() key!: string
}

export class MaintenanceLedgerSummaryVo {
  @ApiProperty({ type: [MaintenanceLedgerBucketVo] }) buckets!: MaintenanceLedgerBucketVo[]
  @ApiProperty({ type: MaintenanceLedgerTotalVo }) totals!: MaintenanceLedgerTotalVo
  @ApiProperty() missingMoldCount!: number
  @ApiProperty() today!: string
  @ApiProperty() site!: string
  @ApiProperty({ enum: ['month'] }) granularity!: 'month'
}
