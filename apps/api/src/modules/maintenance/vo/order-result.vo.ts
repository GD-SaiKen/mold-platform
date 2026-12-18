/** V2写入只返回标识、版本及操作；详情从既有详情端点读取。 */
import { ApiProperty } from '@nestjs/swagger'
export class OrderResultVo {
  @ApiProperty() id!: string
  @ApiProperty() version!: number
  @ApiProperty({ enum: ['create', 'update', 'delete', 'claim', 'urge', 'accept'] }) operation!: string
}
