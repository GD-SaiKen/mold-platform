import { BadRequestException } from '@nestjs/common'
import { dateString } from '@/common/time/date-field'
import type { RepairOrder } from '@/generated/prisma/client'
import type { repairDateFields, RepairField } from './repair-status'

type DateField = typeof repairDateFields[number]

export function validateRepairNodes(order: RepairOrder, fields: RepairField[]) {
  const touched = (keys: RepairField[]) => keys.some((field) => fields.includes(field))
  if (touched(['result', 'confirmDate']) && order.result && !order.confirmDate) {
    throw new BadRequestException('提交判定前须填写确认日期')
  }
  if (touched(['confirmDate', 'trialDate']) && order.confirmDate && !order.trialDate) {
    throw new BadRequestException('填写确认日期前须填写试模日期')
  }
  if (touched(['trialDate', 'arriveDate']) && order.trialDate && !order.arriveDate) {
    throw new BadRequestException('填写试模日期前须填写到车间日期')
  }
  const ordered: DateField[] = ['openDate', 'firstReplyDate', 'arriveDate', 'trialDate', 'confirmDate']
  for (const [index, earlier] of ordered.entries()) {
    for (const later of ordered.slice(index + 1)) {
      const from = dateString(order[earlier])
      const to = dateString(order[later])
      if (touched([earlier, later]) && from && to && from > to) {
        throw new BadRequestException('实际节点日期须按开单、首次回复、到车间、试模、确认顺序填写')
      }
    }
  }
}

export function requireRepairSubject(partNo: string, partName: string, defect: string) {
  if (![partNo, partName, defect].some((value) => value.trim())) {
    throw new BadRequestException('请至少填写品号、品名或问题描述中的一项')
  }
}
