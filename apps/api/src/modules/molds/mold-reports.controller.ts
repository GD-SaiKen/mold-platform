import { Controller, Get, Query, StreamableFile } from '@nestjs/common'
import { ApiCookieAuth, ApiOkResponse, ApiProduces, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator'
import { achievementDimensions, type AchievementDimension, MoldReportsService } from './mold-reports.service'

class AchievementQuery {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(9999) year?: number
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) month?: number
}

class ExportQuery extends AchievementQuery {
  @ApiProperty({ enum: achievementDimensions }) @IsIn(achievementDimensions) dimension!: AchievementDimension
}

const excelType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

@ApiTags('新模报表')
@ApiCookieAuth()
@Controller('molds')
export class MoldReportsController {
  constructor(private readonly reports: MoldReportsService) {}

  @Get('achievement')
  @ApiOkResponse({ description: '月度、人员、逐月人员与工序达成率' })
  achievement(@Query() filter: AchievementQuery) {
    return this.reports.achievement(filter)
  }

  @Get('achievement/export')
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async csv(@Query() filter: ExportQuery) {
    return new StreamableFile(await this.reports.csv(filter, filter.dimension), {
      type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="mold-achievement-' + filter.dimension + '.csv"',
    })
  }

  @Get('weekly-report')
  @ApiProduces(excelType)
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async weekly() {
    return new StreamableFile(await this.reports.weekly(), {
      type: excelType, disposition: 'attachment; filename="mold-weekly-report.xlsx"',
    })
  }
}
