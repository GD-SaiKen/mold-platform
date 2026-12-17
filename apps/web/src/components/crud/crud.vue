<template>
  <section class="crud">
    <ElForm class="crud__filters" inline @submit.prevent="apply">
      <ElFormItem v-for="field in filters" :key="field.key" :label="field.type === 'month' || field.type === 'date' ? field.label : undefined">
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
      <template v-if="error">
        <ElAlert :title="error" type="error" :closable="false" />
        <ElButton type="primary" plain @click="refresh">重试</ElButton>
      </template>
      <CrudTable v-else :rows="rows" :columns="columns" :mobile-columns="mobileColumns">
        <template v-if="$slots.actions" #actions="{ row }"><slot name="actions" :row="row" /></template>
        <template v-for="column in customColumns" :key="column.prop" #[slotName(column.prop)]="{ row }">
          <slot :name="slotName(column.prop)" :row="row" />
        </template>
      </CrudTable>
    </div>
    <ElPagination v-if="!query || (!error && total && activeQuery.page <= Math.ceil(total / activeQuery.pageSize))"
      class="crud__pagination" :current-page="activeQuery.page" :page-size="activeQuery.pageSize"
      :total="total" layout="prev, pager, next, total" :pager-count="5"
      @update:current-page="changePage" />
  </section>
</template>

<script setup lang="ts" generic="Row extends { id: string }">
import { computed, onScopeDispose, reactive, ref, shallowRef, useSlots, watch } from 'vue'
import { RequestError, type Page } from '@/utils/request'
import CrudTable from './crud-table.vue'
import { createListQuery, nextListQuery, type CrudQuery } from './list-query'
import type { CrudColumn, CrudFilter } from './types'

const props = defineProps<{
  columns: CrudColumn[]
  mobileColumns?: CrudColumn[]
  filters: CrudFilter[]
  initial?: Record<string, string>
  context?: Record<string, string | boolean | undefined>
  query?: CrudQuery
  load: (query: CrudQuery) => Promise<Page<Row>>
}>()
const emit = defineEmits<{ 'query-change': [query: CrudQuery] }>()
const slots = useSlots()
const slotName = (field: string) => 'col-' + field
const customColumns = computed(() => props.columns.filter((column) => slots[slotName(column.prop)]))
const values = reactive<Record<string, string>>({ ...props.initial })
const localQuery = ref<CrudQuery>(createListQuery({ ...values, ...props.context }))
const activeQuery = computed(() => props.query ?? localQuery.value)
const rows = shallowRef<Row[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
let version = 0
let correctionPage: number | undefined
let displayedQuery: CrudQuery | undefined

function setQuery(query: CrudQuery) {
  if (!props.query) localQuery.value = query
  emit('query-change', query)
}

function apply() {
  correctionPage = undefined
  setQuery(createListQuery({ ...values, ...props.context }))
}

function reset() {
  for (const field of props.filters) values[field.key] = props.initial?.[field.key] ?? ''
  apply()
}

function changePage(page: number) {
  if (page === activeQuery.value.page) return
  correctionPage = undefined
  setQuery(nextListQuery(activeQuery.value, { page }))
}

async function refresh() {
  const query = activeQuery.value
  const corrected = correctionPage === query.page
  correctionPage = undefined
  const current = ++version
  loading.value = true
  error.value = ''
  if (props.query && query !== displayedQuery) rows.value = []
  try {
    const result = await props.load(query)
    if (current === version) {
      const last = Math.max(1, Math.ceil(result.total / query.pageSize))
      if (props.query && !result.list.length && query.page > last && !corrected) {
        correctionPage = last
        setQuery(nextListQuery(query, { page: last }))
        return
      }
      displayedQuery = query
      rows.value = result.list
      total.value = result.total
      if (!props.query && query.page > last) changePage(last)
    }
  } catch (failure) {
    if (current === version && !(failure instanceof RequestError && failure.stale)) {
      error.value = props.query && failure instanceof RequestError ? failure.message || '查询失败' : '查询失败'
    }
  } finally {
    if (current === version) loading.value = false
  }
}
watch(() => props.context, apply, { deep: true })
watch(() => props.query, (current, previous) => {
  if (!current) return
  for (const field of props.filters) {
    if (!previous || current[field.key] !== previous[field.key]) {
      values[field.key] = String(current[field.key] ?? '')
    }
  }
}, { immediate: true })
watch(activeQuery, refresh, { immediate: true })
onScopeDispose(() => { version++ })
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

    &__pagination :deep(button),
    &__pagination :deep(.el-pager li) {
      min-height: 40px;
      min-width: 38px;
    }
  }
}
</style>
