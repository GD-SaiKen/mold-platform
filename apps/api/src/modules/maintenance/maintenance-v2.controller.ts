/**
 * @file 维护 V2 台账接口
 * @description 以维护 Cookie 读取工单、台账汇总和全部命中的 CSV
 * @author Codex
 * @date 2026-12-17
 */
import type { Request } from 'express'

import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Query, Req, StreamableFile } from '@nestjs/common'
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
import { MaintenanceRepository } from './maintenance.repository'
import { MaintenanceAccessService } from './maintenance-access.service'
import { MaintenanceCommandService, type OrderCommand } from './maintenance-command.service'
import { MaintenanceOrderAcceptanceDto, MaintenanceOrderCreateDto, MaintenanceOrderUpdateDto, MaintenanceOrderVersionDto } from './dto/write-order.dto'
import { OrderResultVo } from './vo/order-result.vo'
import { MaintenanceWorkService } from './maintenance-work.service'

@ApiTags('生产模具维护 V2')
@ApiCookieAuth(maintenanceCookie)
@SessionAccess('public')
@Controller('maintenance/v2')
export class MaintenanceV2Controller {
  constructor(private readonly queries: MaintenanceQueryService, private readonly transactions: MaintenanceRepository,
    private readonly access: MaintenanceAccessService, private readonly commands: MaintenanceCommandService,
    private readonly work: MaintenanceWorkService) {}

  @Get('todos')
  @Header('Cache-Control', 'no-store')
  @ApiWrappedResponse(MaintenancePageVo)
  todos(@Req() req: Request, @Query() query: FindMaintenanceOrdersDto) {
    return this.work.page(maintenanceCookieDigest(req.headers.cookie), query, 'todos')
  }

  @Get('plans')
  @Header('Cache-Control', 'no-store')
  @ApiWrappedResponse(MaintenancePageVo)
  plans(@Req() req: Request, @Query() query: FindMaintenanceOrdersDto) {
    return this.work.page(maintenanceCookieDigest(req.headers.cookie), query, 'plans')
  }

  @Get('molds')
  @Header('Cache-Control', 'no-store')
  @ApiWrappedResponse(MaintenancePageVo)
  molds(@Req() req: Request, @Query() query: FindMaintenanceOrdersDto) {
    return this.work.page(maintenanceCookieDigest(req.headers.cookie), query, 'molds')
  }

  @Get('molds/:moldKey/repairs')
  @Header('Cache-Control', 'no-store')
  moldHistory(@Req() req: Request, @Param('moldKey') key: string, @Query() query: FindMaintenanceOrdersDto) {
    return this.work.history(maintenanceCookieDigest(req.headers.cookie), key, query)
  }

  @Get('personnel-options')
  @Header('Cache-Control', 'no-store')
  personnelOptions(@Req() req: Request, @Query() query: FindMaintenanceOrdersDto) {
    return this.work.personnelOptions(maintenanceCookieDigest(req.headers.cookie), query.site ?? '')
  }

  @Post('repairs')
  @HttpCode(200)
  @ApiWrappedResponse(OrderResultVo)
  create(@Req() req: Request, @Body() body: MaintenanceOrderCreateDto) { return this.write(req, { ...body }, 'create') }

  @Patch('repairs/:id')
  @ApiWrappedResponse(OrderResultVo)
  update(@Req() req: Request, @Param('id') id: string, @Body() body: MaintenanceOrderUpdateDto) { return this.write(req, { ...body }, 'update', id) }

  @Delete('repairs/:id')
  @ApiWrappedResponse(OrderResultVo)
  remove(@Req() req: Request, @Param('id') id: string, @Body() body: MaintenanceOrderVersionDto) { return this.write(req, { ...body }, 'delete', id) }

  @Post('repairs/:id/claims')
  @HttpCode(200)
  @ApiWrappedResponse(OrderResultVo)
  claim(@Req() req: Request, @Param('id') id: string, @Body() body: MaintenanceOrderVersionDto) { return this.write(req, { ...body }, 'claim', id) }

  @Post('repairs/:id/urges')
  @HttpCode(200)
  @ApiWrappedResponse(OrderResultVo)
  urge(@Req() req: Request, @Param('id') id: string, @Body() body: MaintenanceOrderVersionDto) { return this.write(req, { ...body }, 'urge', id) }

  @Post('repairs/:id/acceptances')
  @HttpCode(200)
  @ApiWrappedResponse(OrderResultVo)
  accept(@Req() req: Request, @Param('id') id: string, @Body() body: MaintenanceOrderAcceptanceDto) { return this.write(req, { ...body }, 'accept', id) }

  private write(req: Request, body: Record<string, unknown>, kind: OrderCommand['kind'], id?: string) {
    return this.transactions.run(true, async tx => {
      const access = await this.access.resolveAccess(tx, maintenanceCookieDigest(req.headers.cookie), String(body?.site || req.query.site || ''))
      const result = await this.commands.execute(tx, access, { kind, id, body, requireVersion: true })
      return { id: result.id, version: result.version, operation: result.operation }
    })
  }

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
