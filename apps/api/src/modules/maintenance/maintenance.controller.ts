/**
 * @file 生产模具维护平台接口
 * @description 保留 3100 原版页面的裸 JSON、Bearer 与下载协议
 * @author Codex
 * @date 2026-12-16
 */
import type { Request, Response } from 'express'

import { All, Controller, Get, Req, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger'
import { SkipResponseWrap } from '@/common/http/skip-response-wrap'
import { SessionAccess } from '@/modules/auth/session.guard'
import { MaintenanceLedgerQueryDto } from '@/modules/maintenance/dto/maintenance-ledger-query.dto'

import { MaintenanceService } from './maintenance.service'

/** 3100 通配仅覆盖既有资源，其他路径由 Nest 按标准路由处理。 */
const LEGACY_RESOURCES = [
  'auth', 'login', 'logout', 'me', 'changepwd', 'bootstrap', 'stats', 'assess', 'native-report',
  'summary', 'todo', 'repair-molds', 'week-plan', 'repairs', 'users', 'attendance',
  'report.xlsx', 'assess.xlsx', 'assess.csv', 'export.csv',
]

@ApiTags('生产模具维护')
@ApiBearerAuth()
@SessionAccess('public')
@Controller('maintenance')
@SkipResponseWrap()
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get('repairs')
  @ApiOperation({ summary: '按授权厂区查询修模单', description: '3100 兼容列表，分页偏移从 0 开始' })
  @ApiQuery({ type: MaintenanceLedgerQueryDto })
  @ApiOkResponse({ schema: { example: { total: 0, offset: 0, limit: 25, repairs: [], today: '2026-12-16' } } })
  repairs(@Req() req: Request, @Res() res: Response) {
    return this.handle(req, res)
  }

  @Get('repairs/:id')
  @ApiOperation({ summary: '查看修模单及最近 30 条日志' })
  detail(@Req() req: Request, @Res() res: Response) {
    return this.handle(req, res)
  }

  @Get('summary')
  @ApiOperation({ summary: '查询维护汇总', description: 'view=ledger 时只返回月份和缺模号计数' })
  @ApiQuery({ name: 'view', required: false, enum: ['ledger'] })
  summary(@Req() req: Request, @Res() res: Response) {
    return this.handle(req, res)
  }

  @Get('export.csv')
  @ApiOperation({ summary: '导出满足筛选条件的全部工单或期间汇总' })
  @ApiQuery({ type: MaintenanceLedgerQueryDto })
  @ApiQuery({ name: 'kind', required: false, enum: ['ledger', 'summary'] })
  @ApiOkResponse({ content: { 'text/csv': { schema: { type: 'string' } } } })
  exportCsv(@Req() req: Request, @Res() res: Response) {
    return this.handle(req, res)
  }

  @All(['', ...LEGACY_RESOURCES.map(resource => resource + '{/*resource}')])
  @ApiExcludeEndpoint()
  compatibility(@Req() req: Request, @Res() res: Response) {
    return this.handle(req, res)
  }

  private async handle(req: Request, res: Response) {
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
      return res.status(405).set('Allow', 'GET, POST, PUT, DELETE').json({ error: '请求方法不受支持' })
    }
    if (req.body !== undefined && (req.body === null || Array.isArray(req.body) || typeof req.body !== 'object')) {
      return res.status(400).json({ error: '请求体须是 JSON 对象' })
    }
    const response = await this.maintenance.handle({
      url: req.originalUrl, method: req.method, headers: { authorization: req.get('authorization'), cookie: req.get('cookie') }, body: req.body ?? {},
    })
    return res.status(response.status).set(response.headers).set('Cache-Control', 'no-store').send(response.body)
  }
}
