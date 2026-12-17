<template>
  <div v-if="narrow" class="crud-cards">
    <ElEmpty v-if="!rows.length" description="暂无记录" :image-size="48" />
    <article v-for="row in rows" :key="row.id">
      <dl>
        <div v-for="column in mobileColumns ?? columns" :key="column.prop">
          <dt>{{ column.label }}</dt>
          <dd>
            <slot :name="'col-' + column.prop" :row="row">{{ display(row, column) }}</slot>
          </dd>
        </div>
      </dl>
      <slot name="actions" :row="row" />
    </article>
  </div>
  <ElTable v-else class="crud-table" :data="rows" row-key="id" empty-text="暂无记录">
    <ElTableColumn v-for="column in columns" :key="column.prop" :prop="column.prop"
      :label="column.label" :min-width="column.minWidth">
      <template #default="{ row }">
        <slot v-if="row?.id" :name="'col-' + column.prop" :row="row">
          {{ display(row, column) }}
        </slot>
      </template>
    </ElTableColumn>
    <ElTableColumn v-if="$slots.actions" label="操作" min-width="132">
      <template #default="{ row }"><slot v-if="row?.id" name="actions" :row="row" /></template>
    </ElTableColumn>
  </ElTable>
</template>

<script setup lang="ts" generic="Row extends { id: string }">
import type { CrudColumn } from './types'
import { useMediaQuery } from '@/utils/use-media-query'

defineProps<{ rows: Row[]; columns: CrudColumn[]; mobileColumns?: CrudColumn[] }>()
const narrow = useMediaQuery('(max-width: 640px)')

function display(row: Row, column: CrudColumn) {
  const value = row[column.prop as keyof Row]
  return column.format ? column.format(value) : value === '' ? '—' : value ?? '—'
}
</script>

<style scoped>
.crud-cards article {
  background: white;
  border-bottom: 1px solid var(--edge);
  padding: 10px 14px;
}
.crud-cards dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
  margin: 4px 0;
  overflow-wrap: anywhere;
}
.crud-cards dt {
  color: var(--muted);
  font-size: 12px;
}
.crud-cards dd {
  margin: 3px 0;
}
</style>
