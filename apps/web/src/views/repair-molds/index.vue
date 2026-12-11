<template>
  <section class="workspace-page">
    <div class="view-actions">
      <ElCheckbox v-model="open">仅有在途工单</ElCheckbox>
    </div>
    <Crud :columns="columns" :filters="filters" :context="{ open }" :load="listRepairMolds">
      <template #col-moldNo="{ row }">
        <RouterLink :to="{ name: 'repairs', query: { moldNo: row.moldNo } }">{{ row.moldNo }}</RouterLink>
      </template>
      <template #col-latestNo="{ row }">
        <RouterLink :to="{ name: 'repair-detail', params: { id: row.latestId } }">{{ row.latestNo }}</RouterLink>
      </template>
    </Crud>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { listRepairMolds } from '@/api/repairs'
import Crud from '@/components/crud/crud.vue'
import type { CrudColumn, CrudFilter } from '@/components/crud/types'

const open = ref(false)
const filters: CrudFilter[] = [{ key: 'q', label: '实际模号、品号或品名' }]
const columns: CrudColumn[] = [
  { prop: 'moldNo', label: '实际模号', minWidth: 125 }, { prop: 'partNo', label: '品号', minWidth: 105 },
  { prop: 'partName', label: '品名', minWidth: 120 }, { prop: 'count', label: '报修数' },
  { prop: 'open', label: '在途' }, { prop: 'ng', label: 'NG' },
  { prop: 'latestNo', label: '最新单号', minWidth: 115 }, { prop: 'latestDate', label: '最新开单日', minWidth: 110 },
  { prop: 'latestStatus', label: '最新状态', minWidth: 90 },
  { prop: 'repairers', label: '维修人', minWidth: 130, format: (value) => Array.isArray(value) && value.length ? value.join('、') : '—' },
]
</script>
