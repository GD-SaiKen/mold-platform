import { Injectable } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import { dateString } from '@/common/time/date-field'

@Injectable()
export class RepairReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async activeOrders() {
    const rows = await this.prisma.repairOrder.findMany({
      where: { delFlag: 0 },
      select: {
        id: true, no: true, moldNo: true, partNo: true, partName: true, abnormalType: true, result: true,
        openDate: true, reqDate: true, firstReplyDate: true, replyDate: true, arriveDate: true, trialDate: true, confirmDate: true,
        sourceOrder: true, orderSequence: true, repairerId: true, repairerName: true,
      },
    })
    return rows.map((row) => ({
      ...row, openDate: dateString(row.openDate), reqDate: dateString(row.reqDate),
      firstReplyDate: dateString(row.firstReplyDate), replyDate: dateString(row.replyDate),
      arriveDate: dateString(row.arriveDate), trialDate: dateString(row.trialDate), confirmDate: dateString(row.confirmDate),
    }))
  }
}

export type ReportOrder = Awaited<ReturnType<RepairReportsRepository['activeOrders']>>[number]
