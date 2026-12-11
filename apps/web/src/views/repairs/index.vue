<template>
  <section class="workspace-page">
    <div class="view-actions">
      <ElRadioGroup v-model="scope" aria-label="维修台账范围">
        <ElRadioButton value="all">全部</ElRadioButton>
        <ElRadioButton value="mine">我的待办</ElRadioButton>
        <ElRadioButton value="open">在途</ElRadioButton>
        <ElRadioButton value="overdue">超期</ElRadioButton>
      </ElRadioGroup>
      <ElButton type="primary" @click="start">新增报修</ElButton>
    </div>
    <ElAlert v-if="moldNo" :title="'实际模号 ' + moldNo" type="info" @close="router.replace({ name: 'repairs' })" />
    <Crud :columns="columns" :filters="filters" :context="{ scope, moldNo }" :load="listRepairs">
      <template #col-no="{ row }">
        <RouterLink :to="{ name: 'repair-detail', params: { id: row.id } }">{{ row.no }}</RouterLink>
      </template>
      <template #col-priority="{ row }">
        <ElTag :type="row.priority === '特急' ? 'danger' : 'info'" size="small">{{ row.priority }}</ElTag>
      </template>
    </Crud>
    <BaseDrawer v-model="open" title="新增报修" size="min(100%, 550px)" confirm-text="提交报修"
      :dirty="dirty" :loading="saving" @confirm="save">
      <RepairOrderForm v-model="draft" :users="users" :can-assign="canAssign" @submit="save" />
    </BaseDrawer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { abnormalTypes, createRepair, listRepairs, repairStatuses, type RepairScope } from '@/api/repairs'
import { getUserOptions, type UserOption } from '@/api/users'
import BaseDrawer from '@/components/base-drawer/base-drawer.vue'
import Crud from '@/components/crud/crud.vue'
import type { CrudColumn, CrudFilter } from '@/components/crud/types'
import RepairOrderForm from '@/components/repair-order-form/repair-order-form.vue'
import { repairDraftIssue, selectOptions } from '@/components/repair-order-form/repair-form'
import { useSession } from '@/stores/session'
import { feedback } from '@/utils/feedback'

const route = useRoute()
const router = useRouter()
const session = useSession()
const canAssign = computed(() => !!(session.user?.permissions.admin || session.user?.permissions.repairLeader))
const scope = ref<RepairScope>('all')
const moldNo = computed(() => typeof route.query.moldNo === 'string' ? route.query.moldNo : undefined)
const open = ref(false)
const saving = ref(false)
const draft = ref<Record<string, string>>({})
const users = ref<UserOption[]>([])
const dirty = computed(() => Object.entries(draft.value).some(([key, value]) =>
  value && (key !== 'priority' || value !== '普通') && (key !== 'moldNo' || value !== moldNo.value)))
const filters = computed<CrudFilter[]>(() => [
  { key: 'q', label: '单号、模号、品名或人员' },
  { key: 'status', label: '状态', type: 'select', options: selectOptions(repairStatuses) },
  { key: 'abnormalType', label: '异常分类', type: 'select', options: selectOptions(abnormalTypes) },
  { key: 'repairerId', label: '维修人', type: 'select',
    options: users.value.map(({ id, displayName }) => ({ value: id, label: displayName })) },
  { key: 'from', label: '开单起始日', type: 'date' }, { key: 'to', label: '开单截止日', type: 'date' },
])
const columns: CrudColumn[] = [
  { prop: 'no', label: '维修单号', minWidth: 118 }, { prop: 'moldNo', label: '实际模号', minWidth: 115 },
  { prop: 'partName', label: '品名', minWidth: 130 }, { prop: 'status', label: '状态', minWidth: 85 },
  { prop: 'priority', label: '优先级' }, { prop: 'abnormalType', label: '异常分类', minWidth: 90 },
  { prop: 'repairerName', label: '维修人', minWidth: 95 }, { prop: 'openDate', label: '开单日期', minWidth: 105 },
  { prop: 'reqDate', label: '企划要求完成日', minWidth: 125 },
]

function start() {
  draft.value = { moldNo: moldNo.value ?? '', priority: '普通' }
  open.value = true
}

async function save() {
  if (saving.value) return
  const issue = repairDraftIssue(draft.value)
  if (issue) return feedback('error', issue)
  const { moldNo, partNo, partName, defect, priority, abnormalType, reqDate, repairerId, confirmerId } = draft.value
  saving.value = true
  try {
    const row = await createRepair({
      moldNo, partNo, partName, defect, priority: priority || '普通', abnormalType, reqDate: reqDate || null,
      repairerId: repairerId || undefined, confirmerId: confirmerId || undefined,
    })
    open.value = false
    await router.push({ name: 'repair-detail', params: { id: row.id } })
  } catch {
    // The request layer reports the error.
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  try {
    users.value = await getUserOptions()
  } catch {
    // The request layer reports the error.
  }
})
</script>
