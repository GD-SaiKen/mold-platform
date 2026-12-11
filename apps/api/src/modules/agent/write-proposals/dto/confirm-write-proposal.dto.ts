import { ApiProperty } from '@nestjs/swagger'
import { IsIn } from 'class-validator'

export const writeDecisions = ['confirm', 'reject'] as const
export type WriteDecision = typeof writeDecisions[number]

export class ConfirmWriteProposalDto {
  @ApiProperty({ enum: writeDecisions }) @IsIn(writeDecisions) decision!: WriteDecision
}
