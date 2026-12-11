import { applyDecorators, type Type } from '@nestjs/common'
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger'

export function ApiWrappedResponse(model: Type<unknown>, array = false) {
  const item = { $ref: getSchemaPath(model) }
  return applyDecorators(
    ApiExtraModels(model),
    ApiOkResponse({
      schema: {
        type: 'object',
        required: ['code', 'data', 'msg', 'message'],
        properties: {
          code: { type: 'integer', example: 200 },
          data: array ? { type: 'array', items: item } : item,
          msg: { type: 'string', example: 'success' },
          message: { type: 'string', example: '操作成功' },
        },
      },
    }),
  )
}
