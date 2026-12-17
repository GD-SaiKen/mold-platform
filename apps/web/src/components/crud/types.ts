export interface CrudColumn {
  prop: string
  label: string
  minWidth?: number
  format?: (value: unknown) => string
}

export interface CrudFilter {
  key: string
  label: string
  type?: 'text' | 'select' | 'date' | 'month'
  options?: { label: string; value: string }[]
}

export interface CrudField extends Omit<CrudFilter, 'type'> {
  type?: CrudFilter['type'] | 'textarea'
  required?: boolean
  disabled?: boolean
}
