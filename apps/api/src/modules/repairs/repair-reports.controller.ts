import { Controller, Get, Query } from '@nestjs/common'
import { ApiCookieAuth, ApiOkResponse, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator'
import { PaginationDto } from '@/common/http/pagination.dto'
import { ValidBusinessDate } from '@/common/time/date-field'
import { granularities, type Granularity } from './repair-metrics'
import { RepairReportsService } from './repair-reports.service'

class RangeDto {
  @ApiPropertyOptional() @IsOptional() @ValidBusinessDate() from?: string
  @ApiPropertyOptional() @IsOptional() @ValidBusinessDate() to?: string
}

class SummaryDto extends RangeDto {
  @ApiPropertyOptional({ enum: granularities }) @IsOptional() @IsIn(granularities) granularity?: Granularity
}

class RepairMoldsQuery extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) q?: string
  @ApiPropertyOptional()
  @Transform(({ value }) => value === 'true' || value === '1' ? true : value === 'false' || value === '0' ? false : value)
  @IsOptional() @IsBoolean() open?: boolean
}

@ApiTags('维修统计')
@ApiCookieAuth()
@Controller()
export class RepairReportsController {
  constructor(private readonly reports: RepairReportsService) {}

  @Get('repairs/stats')
  @ApiOkResponse({ description: '维修 SLA、分布与人员统计' })
  stats(@Query() range: RangeDto) {
    return this.reports.stats(range)
  }

  @Get('repairs/summary')
  @ApiOkResponse({ description: '维修分期汇总' })
  summary(@Query() query: SummaryDto) {
    return this.reports.summary(query)
  }

  @Get('repair-molds')
  @ApiOkResponse({ description: '按实际模号归集的维修历史' })
  molds(@Query() query: RepairMoldsQuery) {
    return this.reports.molds(query)
  }
}
