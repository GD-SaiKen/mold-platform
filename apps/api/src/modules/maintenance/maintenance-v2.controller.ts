/**
 * @file 维护 V2 台账接口
 * @description 以维护 Cookie 读取工单、台账汇总和全部命中的 CSV
 * @author Codex
 * @date 2026-12-17
 */
import type { Request } from 'express'

import { Controller, Get, Header, Param, Query, Req, StreamableFile } from '@nestjs/common'
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ApiWrappedResponse } from '@/common/http/api-wrapped-response'
import { SessionAccess } from '@/modules/auth/session.guard'
import { FindMaintenanceOrdersDto } from '@/modules/maintenance/dto/find-maintenance-orders.dto'
import { MaintenanceOrderFiltersDto, MaintenanceSiteDto } from '@/modules/maintenance/dto/maintenance-ledger-query.dto'
import {
  MaintenanceLedgerSummaryVo, MaintenanceOrderDetailVo, MaintenancePageVo,
} from '@/modules/maintenance/vo/maintenance-page.vo'

import { MaintenanceQueryService } from './maintenance-query.service'
import { maintenanceCookie, maintenanceCookieDigest } from './maintenance.service'

@ApiTags('生产模具维护 V2')
@ApiCookieAuth(maintenanceCookie)
@SessionAccess('public')
@Controller('maintenance/v2')
export class MaintenanceV2Controller {
  constructor(private readonly queries: MaintenanceQueryService) {}

  @Get('repairs')
  @Header('Cache-Control', 'no-store')
  @ApiWrappedResponse(MaintenancePageVo)
  repairs(@Req() req: Request, @Query() query: FindMaintenanceOrdersDto) {
    return this.queries.findOrders(maintenanceCookieDigest(req.headers.cookie), query)
  }

  @Get('repairs/:id')
  @Header('Cache-Control', 'no-store')
  @ApiWrappedResponse(MaintenanceOrderDetailVo)
  detail(@Req() req: Request, @Param('id') id: string, @Query() query: MaintenanceSiteDto) {
    return this.queries.findOrder(maintenanceCookieDigest(req.headers.cookie), query.site, id)
  }

  @Get('ledger-summary')
  @Header('Cache-Control', 'no-store')
  @ApiWrappedResponse(MaintenanceLedgerSummaryVo)
  summary(@Req() req: Request, @Query() query: MaintenanceSiteDto) {
    return this.queries.ledgerSummary(maintenanceCookieDigest(req.headers.cookie), query.site)
  }

  @Get('ledger.csv')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '按台账条件导出全部工单', description: '成功返回 UTF-8 BOM 的 CSV 文件，失败使用标准信封' })
  @ApiOkResponse({ content: { 'text/csv': { schema: { type: 'string' } } } })
  async exportCsv(@Req() req: Request, @Query() query: MaintenanceOrderFiltersDto) {
    const { body, today } = await this.queries.exportOrders(maintenanceCookieDigest(req.headers.cookie), query)
    return new StreamableFile(Buffer.from(body), {
      type: 'text/csv; charset=utf-8',
      disposition: "attachment; filename*=UTF-8''" + encodeURIComponent('修模台账-' + today + '.csv'),
    })
  }
}
