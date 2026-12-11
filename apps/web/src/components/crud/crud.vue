<template>
  <section class="crud">
    <ElForm class="crud__filters" inline @submit.prevent="apply">
      <ElFormItem v-for="field in filters" :key="field.key">
        <ElSelect v-if="field.type === 'select'" v-model="values[field.key]" :aria-label="field.label" :placeholder="field.label" clearable>
          <ElOption v-for="option in field.options" :key="option.value" v-bind="option" />
        </ElSelect>
        <ElInput v-else v-model="values[field.key]" :aria-label="field.label" :placeholder="field.label" :type="field.type ?? 'text'" clearable />
      </ElFormItem>
      <div class="crud__actions">
        <ElButton type="primary" plain native-type="submit">查询</ElButton>
        <ElButton type="danger" plain @click="reset">重置</ElButton>
        <slot name="filters-actions" />
      </div>
    </ElForm>
    <div v-loading="loading" class="crud__results">
      <template v-if="failed">
        <ElAlert title="查询失败" type="error" :closable="false" />
        <ElButton type="primary" plain @click="refresh">重试</ElButton>
      </template>
      <CrudTable v-else :rows="rows" :columns="columns">
        <template v-if="$slots.actions" #actions="{ row }"><slot name="actions" :row="row" /></template>
        <template v-for="column in customColumns" :key="column.prop" #[slotName(column.prop)]="{ row }">
          <slot :name="slotName(column.prop)" :row="row" />
        </template>
      </CrudTable>
    </div>
    <ElPagination class="crud__pagination" :current-page="query.page" :page-size="query.pageSize"
      :total="total" layout="prev, pager, next, total" :pager-count="5"
      @update:current-page="changePage" />
  </section>
</template>

<script setup lang="ts" generic="Row extends { id: string }">
import { computed, reactive, ref, shallowRef, useSlots, watch } from 'vue'
import type { Page } from '@/utils/request'
import CrudTable from './crud-table.vue'
import { createListQuery, nextListQuery, type ListQuery } from './list-query'
import type { CrudColumn, CrudFilter } from './types'

const props = defineProps<{
  columns: CrudColumn[]
  filters: CrudFilter[]
  initial?: Record<string, string>
  context?: Record<string, string | boolean | undefined>
  load: (query: ListQuery & Record<string, string | number | boolean | undefined>) => Promise<Page<Row>>
}>()
const slots = useSlots()
const slotName = (field: string) => 'col-' + field
const customColumns = computed(() => props.columns.filter((column) => slots[slotName(column.prop)]))
const values = reactive<Record<string, string>>({ ...props.initial })
const query = ref(createListQuery<Record<string, string | number | boolean | undefined>>({ ...values, ...props.context }))
const rows = shallowRef<Row[]>([])
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
let version = 0

function apply() {
  query.value = createListQuery({ ...values, ...props.context })
}

function reset() {
  for (const field of props.filters) values[field.key] = props.initial?.[field.key] ?? ''
  apply()
}

function changePage(page: number) {
  if (page !== query.value.page) query.value = nextListQuery(query.value, { page })
}

async function refresh() {
  const current = ++version
  loading.value = true
  failed.value = false
  try {
    const result = await props.load(query.value)
    if (current === version) {
      rows.value = result.list
      total.value = result.total
      const last = Math.max(1, Math.ceil(result.total / query.value.pageSize))
      if (query.value.page > last) changePage(last)
    }
  } catch {
    if (current === version) failed.value = true
  } finally {
    if (current === version) loading.value = false
  }
}
watch(() => props.context, apply, { deep: true })
watch(query, refresh, { immediate: true })
defineExpose({ refresh })
</script>

<style lang="scss" scoped>
.crud {
  &__filters,
  &__results,
  &__pagination {
    background: white;
    border: 1px solid var(--edge);
  }

  &__filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 14px;
    margin-bottom: 10px;

    :deep(.el-form-item) {
      width: min(205px, 100%);
      margin: 0;
    }
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;

    :deep(.el-button) {
      margin-left: 0;
    }
  }

  &__results {
    min-height: 96px;
  }

  &__pagination {
    overflow: auto;
    justify-content: flex-end;
    padding: 10px;
    border-top: 0;
  }

  @media (max-width: 520px) {
    &__filters :deep(.el-form-item) {
      flex: 1 1 138px;
    }
  }
}
</style>
