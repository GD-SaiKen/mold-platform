<template>
  <section class="workspace-page">
    <div class="view-actions">
      <ElRadioGroup v-model="scope" aria-label="台账范围">
        <ElRadioButton value="all">全部模具</ElRadioButton>
        <ElRadioButton value="mine">我的任务</ElRadioButton>
      </ElRadioGroup>
      <ElButton v-if="admin || session.user?.permissions.canCreateMolds" type="primary" @click="edit()">新建模具</ElButton>
    </div>
    <Crud ref="ledger" :columns="columns" :filters="filters" :context="{ mine: scope === 'mine' }" :load="listMolds">
      <template #col-code="{ row }">
        <RouterLink :to="{ name: 'mold-detail', params: { id: row.id } }">{{ row.code }}</RouterLink>
      </template>
      <template #col-assignments="{ row }">
        {{ assignmentsLabel(row) }}
      </template>
      <template v-if="admin" #actions="{ row }">
        <ElButton link type="primary" @click="edit(row.id)">编辑</ElButton>
        <ElButton link type="danger" @click="target = row">删除</ElButton>
      </template>
    </Crud>
    <BaseDrawer v-model="open" :title="current ? '编辑模具' : '新建模具'" size="min(100%, 520px)"
      :dirty="dirty" :loading="saving" @confirm="save">
      <CrudForm v-model="draft" :fields="fields" @submit="save" />
      <ElAlert v-if="conflict" title="资料已更新，请重新打开编辑后核对" type="warning" :closable="false" />
    </BaseDrawer>
    <BaseDialog :model-value="!!target" title="删除模具" confirm-text="删除" width="min(90vw, 420px)"
      :loading="saving" @update:model-value="target = null" @confirm="remove">
      确定删除 {{ target?.code }}？
    </BaseDialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { createMold, deleteMold, getMold, listMolds, moldRoles, moldStatuses, updateMold,
  type MoldDetail, type MoldSummary } from '@/api/molds'
import { getUserOptions, type UserOption } from '@/api/users'
import BaseDialog from '@/components/base-dialog/base-dialog.vue'
import BaseDrawer from '@/components/base-drawer/base-drawer.vue'
import Crud from '@/components/crud/crud.vue'
import CrudForm from '@/components/crud/crud-form.vue'
import type { CrudColumn, CrudField, CrudFilter } from '@/components/crud/types'
import { useSession } from '@/stores/session'
import { feedback } from '@/utils/feedback'
import { RequestError } from '@/utils/request'

const router = useRouter()
const session = useSession()
const admin = computed(() => !!session.user?.permissions.admin)
const ledger = ref<{ refresh: () => Promise<void> }>()
const scope = ref('all')
const current = ref<MoldDetail | null>(null)
const target = ref<MoldSummary | null>(null)
const users = ref<UserOption[]>([])
const open = ref(false)
const opening = ref(false)
const saving = ref(false)
const conflict = ref(false)
const baseline = ref<Record<string, string>>({})
const draft = ref<Record<string, string>>({})
const dirty = computed(() => Object.keys(draft.value).some((key) => draft.value[key] !== baseline.value[key]))
const statusOptions = moldStatuses.map((value) => ({ label: value, value }))
const filters: CrudFilter[] = [
  { key: 'q', label: '模具编码、机种、品号或品名' },
  { key: 'status', label: '状态', type: 'select', options: statusOptions },
]
const columns: CrudColumn[] = [
  { prop: 'code', label: '模具编码', minWidth: 120 },
  { prop: 'species', label: '机种', minWidth: 100 },
  { prop: 'partNo', label: '品号', minWidth: 100 },
  { prop: 'productName', label: '品名', minWidth: 110 },
  { prop: 'status', label: '状态', minWidth: 85 },
  { prop: 'progress', label: '进度', format: (value) => value + '%' },
  { prop: 'doneCount', label: '完成工序' }, { prop: 'delayedCount', label: '延期工序' },
  { prop: 'assignments', label: '责任分配', minWidth: 190 },
]
const fields = computed<CrudField[]>(() => [
  { key: 'code', label: '模具编码', required: true, disabled: !!current.value },
  { key: 'species', label: '机种', required: true },
  { key: 'category', label: '类别' }, { key: 'partNo', label: '品号' },
  { key: 'productName', label: '品名' }, { key: 'material', label: '材质' },
  { key: 'remark', label: '备注', type: 'textarea' },
  ...(current.value ? [{ key: 'status', label: '状态', type: 'select' as const, options: statusOptions }] : []),
  ...moldRoles.map((role) => {
    const assigned = current.value?.assignments.find((item) => item.role === role)
    const options = users.value.map(({ id, displayName }) => ({ label: displayName, value: id }))
    if (assigned?.userId && !options.some((item) => item.value === assigned.userId)) {
      options.unshift({ label: assigned.displayName, value: assigned.userId })
    }
    return { key: role, label: role, type: 'select' as const, options }
  }),
])

function assignmentsLabel(row: MoldSummary) {
  return row.assignments.filter((item) => item.displayName)
    .map((item) => item.role + ' · ' + item.displayName).join(' / ') || '—'
}

async function edit(id?: string) {
  if (opening.value) return
  opening.value = true
  try {
    const [row, options] = await Promise.all([id ? getMold(id) : null, getUserOptions()])
    current.value = row
    users.value = options
    baseline.value = Object.fromEntries(fields.value.map(({ key }) => [
      key, moldRoles.includes(key) ? row?.assignments.find((item) => item.role === key)?.userId ?? '' :
        (row?.[key as keyof MoldDetail] as string | undefined) ?? '',
    ]))
    draft.value = { ...baseline.value }
    conflict.value = false
    open.value = true
  } catch {
    // The request layer reports the error.
  } finally {
    opening.value = false
  }
}

async function save() {
  if (saving.value || conflict.value) return
  const { code, species, category, partNo, productName, material, remark, status } = draft.value
  if (!code?.trim() || !species?.trim()) {
    feedback('error', '请填写模具编码和机种')
    return
  }
  const assignments = moldRoles.filter((role) => draft.value[role] !== baseline.value[role])
    .map((role) => ({ role, userId: draft.value[role] || null }))
  const input = { species: species.trim(), category, partNo, productName, material, remark, assignments }
  saving.value = true
  try {
    if (current.value) {
      await updateMold(current.value.id, { ...input, status, version: current.value.version })
      open.value = false
      await ledger.value?.refresh()
    } else {
      const mold = await createMold({ ...input, code: code.trim() })
      open.value = false
      await router.push({ name: 'mold-detail', params: { id: mold.id } })
    }
  } catch (error) {
    if (error instanceof RequestError && error.status === 409 && current.value) conflict.value = true
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (!target.value || saving.value) return
  const { id, version } = target.value
  saving.value = true
  try {
    await deleteMold(id, version)
    target.value = null
    await ledger.value?.refresh()
  } catch (error) {
    if (error instanceof RequestError && error.status === 409) {
      target.value = null
      await ledger.value?.refresh()
    }
  } finally {
    saving.value = false
  }
}
</script>
