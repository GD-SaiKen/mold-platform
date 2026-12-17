<template>
  <section class="maintenance-repairs" aria-label="工单列表">
    <Crud :columns="columns" :mobile-columns="mobileColumns" :filters="filters"
      :query="query" :load="load" @query-change="changeQuery">
      <template #filters-actions>
        <ElButton plain type="success" :loading="exporting" @click="exportCsv">导出 CSV</ElButton>
      </template>
      <template #col-status="{ row }">
        <ElTag :type="row.status === '已结案' ? 'success' : row.status === '待返修' ? 'danger' : 'info'">
          {{ row.status }}
        </ElTag>
      </template>
      <template #col-no="{ row }">
        <RouterLink class="maintenance-repairs__detail-link" :to="detailLocation(row.id)"
                    :aria-label="'详情 ' + (row.no || row.id)">
          {{ row.no || '单号待补' }}
        </RouterLink>
      </template>
    </Crud>
    <p v-if="exportError" class="maintenance-repairs__error" role="alert">{{ exportError }}</p>
    <BaseDrawer :model-value="Boolean(id)" title="工单详情" size="min(100%, 720px)" read-only
                @update:model-value="open => { if (!open) closeDetail() }">
      <p v-if="detailLoading" role="status">正在加载工单详情…</p>
      <div v-else-if="detailError" role="alert">
        <p>{{ detailError }}</p>
        <ElButton plain type="primary" @click="loadDetail">重试详情</ElButton>
      </div>
      <MaintenanceDetail v-else-if="detail" :order="detail" />
    </BaseDrawer>
  </section>
</template>

<script setup lang="ts">
import { ElButton, ElTag } from 'element-plus'

import BaseDrawer from '@/components/base-drawer/base-drawer.vue'
import Crud from '@/components/crud/crud.vue'
import type { CrudColumn, CrudFilter } from '@/components/crud/types'
import MaintenanceDetail from '@/components/maintenance-detail/maintenance-detail.vue'

import { useLedger } from './use-ledger'

const { query, load, changeQuery, id, detail, detailLoading, detailError, detailLocation, closeDetail, loadDetail,
  exportCsv, exporting, exportError } = useLedger()

const columns: CrudColumn[] = [
  { prop: 'no', label: '单号', minWidth: 140 },
  { prop: 'moldNo', label: '模具编号', minWidth: 112 },
  { prop: 'partNo', label: '品号', minWidth: 112 },
  { prop: 'partName', label: '品名', minWidth: 132 },
  { prop: 'status', label: '状态', minWidth: 100 },
  { prop: 'openDate', label: '开单日期', minWidth: 112 },
  { prop: 'abnormalType', label: '异常分类', minWidth: 108 },
  { prop: 'priority', label: '优先级', minWidth: 85 },
  { prop: 'defect', label: '问题描述', minWidth: 156 },
  { prop: 'reporter', label: '报修人', minWidth: 100 },
  { prop: 'dept', label: '报修部门', minWidth: 112 },
  { prop: 'repairer', label: '维修人', minWidth: 100 },
]
const mobileColumns = columns.filter(column =>
  ['no', 'moldNo', 'status', 'openDate', 'defect', 'repairer'].includes(column.prop))

function options(...values: string[]) {
  return values.map(value => ({ label: value, value }))
}

const filters: CrudFilter[] = [
  { key: 'mine', label: '提报范围', type: 'select', options: [
    { label: '我报的', value: '1' }, { label: '本部门', value: 'dept' },
  ] },
  { key: 'month', label: '开单月份', type: 'month' },
  { key: 'status', label: '状态', type: 'select', options: options(
    '待接单', '已接单', '维修中', '待试模', '待确认', '待判定', '已结案', '待返修',
  ) },
  { key: 'missing', label: '待补信息', type: 'select', options: [
    { label: '仅缺模号', value: 'mold' }, { label: '仅缺单号', value: 'no' },
    { label: '仅缺品号／品名', value: 'part' }, { label: '任一待补', value: 'any' },
  ] },
  { key: 'q', label: '单号／模具／品号／品名／问题／人员' },
  { key: 'scope', label: '维修范围', type: 'select', options: [
    { label: '在修', value: 'open' }, { label: '超期', value: 'overdue' },
  ] },
  { key: 'type', label: '异常分类', type: 'select', options: options('生产异常', '末件报修', '模具改善', '投诉异常', '设变', '投诉报修', '待补') },
  { key: 'dept', label: '报修或承接部门' },
  { key: 'repairer', label: '维修人' },
  { key: 'moldNo', label: '模具编号（精确）' },
  { key: 'pri', label: '优先级', type: 'select', options: options('特急', '普通') },
  { key: 'judge', label: '判定', type: 'select', options: [
    { label: '有未按时', value: 'bad' }, { label: '跳票', value: 'jump' },
    { label: '回复未按时', value: 'n_no' }, { label: '企划未按时', value: 't_no' },
    { label: '试模不及时', value: 'u_no' }, { label: '确认不及时', value: 'v_no' },
  ] },
  { key: 'from', label: '开单起日', type: 'date' },
  { key: 'to', label: '开单止日', type: 'date' },
  { key: 'accept', label: '验收', type: 'select', options: [{ label: '待验收', value: '1' }] },
]
</script>

<style lang="scss" scoped>
.maintenance-repairs {
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 0 clamp(16px, 3vw, 32px) 16px;

  &__detail-link {
    display: inline-flex;
    align-items: center;
    min-height: 32px;
    padding: 0 12px;
    border: 1px solid var(--el-color-success-light-5);
    border-radius: 4px;
    background: var(--el-color-success-light-9);
    color: var(--el-color-success-dark-2);
    text-decoration: none;

    &:hover,
    &:focus-visible {
      text-decoration: underline;
    }
  }

  &__error {
    position: sticky;
    bottom: 0;
    margin: 0;
    padding: 10px;
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger-dark-2);
  }

  @media (max-width: 640px) {
    &__detail-link {
      width: fit-content;
      min-height: 44px;
    }
  }
}
</style>
