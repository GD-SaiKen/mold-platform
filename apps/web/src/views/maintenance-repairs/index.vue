<template>
  <section class="maintenance-repairs" aria-label="工单列表">
    <RouterLink v-if="route.name === 'maintenance-molds' && route.query.moldKey"
      :to="{ query: { ...route.query, moldKey: undefined, page: undefined, id: undefined } }">返回模具归集</RouterLink>
    <Crud :key="revision" :columns="moldGroups ? groupColumns : columns" :mobile-columns="moldGroups ? groupColumns : mobileColumns" :filters="filters"
      :query="query" :load="load" @query-change="changeQuery">
      <template #filters-actions>
        <ElButton v-if="capabilities?.report" @click="creating = true">新建工单</ElButton>
        <ElButton plain type="success" :loading="exporting" @click="exportCsv">导出 CSV</ElButton>
      </template>
      <template #col-status="{ row }">
        <ElTag :type="row.status === '已结案' ? 'success' : row.status === '待返修' ? 'danger' : 'info'">
          {{ row.status }}
        </ElTag>
      </template>
      <template #col-no="{ row }">
        <RouterLink class="maintenance-repairs__detail-link" :to="detailLocation(row.id)"
                    :aria-label="'详情 ' + (workPage ? row.id : (row.no || row.id))">
          {{ row.no || '单号待补' }}
        </RouterLink>
      </template>
      <template #col-moldKey="{ row }">
        <RouterLink :to="{ query: { ...route.query, moldKey: row.moldKey, page: undefined } }"
          :aria-label="'追溯 ' + row.moldKey">{{ row.moldKey }}</RouterLink>
      </template>
      <template #col-orderCount="{ row }"><span :aria-label="'工单数 ' + row.moldKey">{{ row.orderCount }}</span></template>
      <template v-for="cell in planFields" :key="cell.key" #[`col-${cell.key}`]="{ row }">
        <MaintenancePlanCell v-if="route.name === 'maintenance-plans'" :order="row" :field="cell.key" :label="cell.label" @saved="refreshPlan" />
        <span v-else>{{ row[cell.key] }}</span>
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
      <template v-else-if="detail">
        <MaintenanceDetail :order="detail" />
        <MaintenanceOrderForm :order="detail" :capabilities="capabilities" @saved="saved" @deleted="closeDetail" />
      </template>
    </BaseDrawer>
    <BaseDrawer v-model="creating" title="新建工单" size="min(100%, 720px)">
      <MaintenanceOrderForm v-if="creating" :capabilities="capabilities" @saved="saved" />
    </BaseDrawer>
  </section>
</template>

<script setup lang="ts">
import { ElButton, ElTag } from 'element-plus'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMaintenanceWorkApi, type WorkPage } from '@/api/maintenance-work'
import { useMaintenanceSession } from '@/stores/maintenance-session'
import MaintenanceOrderForm from '@/components/maintenance-order-form/maintenance-order-form.vue'
import MaintenancePlanCell from '@/components/maintenance-order-form/maintenance-plan-cell.vue'

import BaseDrawer from '@/components/base-drawer/base-drawer.vue'
import Crud from '@/components/crud/crud.vue'
import type { CrudColumn, CrudFilter } from '@/components/crud/types'
import MaintenanceDetail from '@/components/maintenance-detail/maintenance-detail.vue'

import { useLedger } from './use-ledger'

const { query, load, changeQuery, id, detail, detailLoading, detailError, detailLocation, closeDetail, loadDetail,
  exportCsv, exporting, exportError } = useLedger()
const session = useMaintenanceSession()
const router = useRouter()
const route = useRoute()
const workPage = route.name !== 'maintenance-repairs'
const moldGroups = computed(() => route.name === 'maintenance-molds' && !route.query.moldKey)
const groupColumns: CrudColumn[] = [{ prop: 'moldKey', label: '模具编号' }, { prop: 'orderCount', label: '工单数' }]
const planFields = [{ key: 'reqDate', label: '企划要求日期' }, { key: 'priority', label: '优先级' },
  { key: 'queueNo', label: '顺序' }, { key: 'firstReplyDate', label: '首次回复日期' }, { key: 'urgentDate', label: '特急日期' }]
async function refreshPlan() { revision.value++; await session.retrySummary() }
const revision = ref(0)
const creating = ref(false)
const capabilities = ref<WorkPage['capabilities']>()
onMounted(async () => {
  if (!session.site) return
  const result = await useMaintenanceWorkApi().listWork('todos', { site: session.site, page: 1, pageSize: 1 })
  capabilities.value = result.capabilities
})
async function saved(orderId: string) {
  creating.value = false
  revision.value++
  await router.replace(detailLocation(orderId))
  await loadDetail()
  await session.retrySummary()
}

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
  ...(route.name === 'maintenance-plans' ? planFields.filter(field => field.key !== 'priority')
    .map(field => ({ prop: field.key, label: field.label, minWidth: 160 })) : []),
]
const mobileColumns = columns.filter(column =>
  ['no', 'moldNo', 'status', 'openDate', 'defect', 'repairer', ...(route.name === 'maintenance-plans' ? planFields.map(field => field.key) : [])].includes(column.prop))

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
