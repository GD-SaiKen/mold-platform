export type ListQuery = { page: number; pageSize: number }
export type CrudQuery = ListQuery & Record<string, string | number | boolean | undefined>

export function createListQuery<T extends object>(filters: T): T & ListQuery {
  return { ...filters, page: 1, pageSize: 20 }
}

export function nextListQuery<T extends ListQuery>(query: T, changes: Partial<T>): T {
  return { ...query, ...changes, page: changes.page ?? 1 }
}
