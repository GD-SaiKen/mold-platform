import { SetMetadata } from '@nestjs/common'

export const skipResponseWrapKey = 'mold-platform:skip-response-wrap'
export const SkipResponseWrap = () => SetMetadata(skipResponseWrapKey, true)
