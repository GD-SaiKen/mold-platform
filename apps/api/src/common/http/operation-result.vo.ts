import { ApiProperty } from '@nestjs/swagger'

export class OkVo {
  @ApiProperty({ example: true })
  ok!: true
}

export class UpdatedVo {
  @ApiProperty()
  id!: string

  @ApiProperty({ example: true })
  updated!: true
}

export class DeletedVo {
  @ApiProperty()
  id!: string

  @ApiProperty({ example: true })
  deleted!: true
}
