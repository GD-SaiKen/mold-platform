<template>
  <ElTable class="crud-table" :data="rows" row-key="id" empty-text="暂无记录">
    <ElTableColumn v-for="column in columns" :key="column.prop" :prop="column.prop"
      :label="column.label" :min-width="column.minWidth">
      <template #default="{ row }">
        <slot :name="'col-' + column.prop" :row="row">
          {{ column.format ? column.format(row[column.prop]) : (row[column.prop] ?? '—') }}
        </slot>
      </template>
    </ElTableColumn>
    <ElTableColumn v-if="$slots.actions" label="操作" min-width="132">
      <template #default="{ row }"><slot name="actions" :row="row" /></template>
    </ElTableColumn>
  </ElTable>
</template>

<script setup lang="ts" generic="Row extends { id: string }">
import type { CrudColumn } from './types'

defineProps<{ rows: Row[]; columns: CrudColumn[] }>()
</script>
