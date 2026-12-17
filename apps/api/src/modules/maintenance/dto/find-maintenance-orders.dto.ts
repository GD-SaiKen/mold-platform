/**
 * @file 维护 V2 工单查询
 * @description 台账列表采用标准页码，CSV 使用共用筛选条件
 * @author Codex
 * @date 2026-12-17
 */
import { IntersectionType } from '@nestjs/swagger'
import { PaginationDto } from '@/common/http/pagination.dto'

import { MaintenanceOrderFiltersDto } from './maintenance-ledger-query.dto'

export class FindMaintenanceOrdersDto extends IntersectionType(MaintenanceOrderFiltersDto, PaginationDto) {}
