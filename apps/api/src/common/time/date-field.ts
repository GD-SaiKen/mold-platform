import { ValidateBy, type ValidationOptions } from 'class-validator'
import { isBusinessDate } from './business-date'

export function ValidBusinessDate(options?: ValidationOptions) {
  return ValidateBy({
    name: 'businessDate',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && isBusinessDate(value),
      defaultMessage: (context) => (context?.property ?? '日期') + ' 应为有效的 YYYY-MM-DD 日期',
    },
  }, options)
}

export function dateValue(value: string | null): Date | null {
  return value === null ? null : new Date(value + 'T00:00:00.000Z')
}

export function dateString(value: Date | null): string | null {
  return value?.toISOString().slice(0, 10) ?? null
}
