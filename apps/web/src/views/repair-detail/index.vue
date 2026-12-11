<template>
  <section v-loading="loading" class="workspace-page">
    <RouterLink :to="{ name: 'repairs' }">返回维修台账</RouterLink>
    <ElAlert v-if="failed" title="读取维修单失败" type="error" :closable="false" />
    <ElButton v-if="failed" @click="load(true)">重试</ElButton>
    <template v-if="order">
      <header class="view-actions">
        <div>
          <h1>{{ order.no }} · {{ order.moldNo }}</h1>
          <ElTag>{{ order.status }}</ElTag>
        </div>
        <div class="repair-detail__actions">
          <ElButton v-if="order.canClaim" type="primary" :disabled="conflict || busy" @click="mutate('claim')">接单</ElButton>
          <ElButton v-if="order.canRework" type="warning" :disabled="conflict || busy" @click="mutate('rework')">发起返修</ElButton>
          <ElButton v-if="session.user?.permissions.admin && !order.original && !order.rework"
            type="danger" plain :disabled="conflict || busy" @click="removeOpen = true">删除</ElButton>
        </div>
      </header>
      <nav class="view-actions" aria-label="相关维修单">
        <RouterLink :to="{ name: 'repairs', query: { moldNo: order.moldNo } }">查看同模号工单</RouterLink>
        <RouterLink v-if="order.original" :to="{ name: 'repair-detail', params: { id: order.original.id } }">
          原单 {{ order.original.no }}
        </RouterLink>
        <RouterLink v-if="order.rework" :to="{ name: 'repair-detail', params: { id: order.rework.id } }">
          返修单 {{ order.rework.no }}
        </RouterLink>
      </nav>
      <dl class="detail-facts repair-detail__panel">
        <div v-for="item in slaRows" :key="item.label">
          <dt>{{ item.label }}</dt>
          <dd>{{ item.due ?? '—' }} <ElTag :type="item.type" size="small">{{ item.status }}</ElTag></dd>
        </div>
        <div><dt>待结案超时</dt><dd>{{ order.sla.overdueClose ? '已超时' : '—' }}</dd></div>
      </dl>
      <div class="repair-detail__panel">
        <ElAlert v-if="conflict" title="维修单已更新。请刷新后核对草稿再提交。" type="warning" :closable="false" />
        <ElButton v-if="conflict" @click="load(true)">刷新维修单</ElButton>
        <RepairOrderForm v-model="draft" :order="order" :users="users" @submit="mutate('save')" />
        <ElButton v-if="order.writableFields.length" type="primary" :disabled="conflict || !dirty"
          :loading="busy" @click="mutate('save')">保存维修单</ElButton>
      </div>
      <section class="repair-detail__panel">
        <h2>变更记录</h2>
        <ElEmpty v-if="!order.history.length" description="暂无变更记录" :image-size="44" />
        <ElTimeline v-else>
          <ElTimelineItem v-for="row in order.history" :key="row.id" :timestamp="formatTime(row.at)">
            <strong>{{ row.actorName || '系统' }} · {{ actionLabels[row.action] || row.action }}</strong>
            <ul>
              <li v-for="(value, field) in row.changes" :key="field">
                {{ repairFieldLabels[field] || field }} {{ describeChange(value) }}
              </li>
            </ul>
          </ElTimelineItem>
        </ElTimeline>
      </section>
    </template>
    <BaseDialog v-model="removeOpen" title="删除维修单" width="min(90vw, 420px)"
      confirm-text="删除" :loading="busy" @confirm="mutate('delete')">确定删除 {{ order?.no }}？</BaseDialog>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { claimRepair, deleteRepair, getRepair, reworkRepair, updateRepair, type RepairDetail } from '@/api/repairs'
import { getUserOptions, type UserOption } from '@/api/users'
import BaseDialog from '@/components/base-dialog/base-dialog.vue'
import RepairOrderForm from '@/components/repair-order-form/repair-order-form.vue'
import { repairFieldLabels, repairPatch, repairValues } from '@/components/repair-order-form/repair-form'
import { useSession } from '@/stores/session'
import { RequestError } from '@/utils/request'

const route = useRoute()
const router = useRouter()
const session = useSession()
const order = ref<RepairDetail>()
const draft = ref<Record<string, string>>({})
const users = ref<UserOption[]>([])
const busy = ref(false)
const loading = ref(false)
const failed = ref(false)
const conflict = ref(false)
const removeOpen = ref(false)
const dirty = computed(() => order.value && repairPatch(order.value, draft.value))
const actionLabels: Record<string, string> = { create: '报修', update: '更新', claim: '接单', rework: '发起返修', delete: '删除', legacy: '历史记录' }
let requestId = 0

const slaRows = computed(() => {
  const sla = order.value?.sla
  if (!sla) return []
  return [
    { label: '回复截止', due: sla.replyDue, ok: sla.replyOk, overdue: sla.overdueReply },
    { label: '试模截止', due: sla.trialDue, ok: sla.trialOk, overdue: sla.overdueTrial },
    { label: '确认截止', due: sla.confirmDue, ok: sla.confirmOk, overdue: sla.overdueConfirm },
  ].map((item) => ({
    ...item, type: item.ok ? 'success' as const : item.ok === false || item.overdue ? 'danger' as const : 'info' as const,
    status: item.ok ? '及时' : item.ok === false ? '超期完成' : item.overdue ? '待处理超时' : '—',
  }))
})

function formatTime(value: string) {
  return new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}

function describeChange(value: unknown) {
  if (typeof value === 'object' && value !== null && 'from' in value && 'to' in value) {
    return String(value.from ?? '—') + ' → ' + String(value.to ?? '—')
  }
  return value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—')
}

async function load(preserve = false) {
  const id = String(route.params.id)
  const sequence = ++requestId
  const patch = preserve && order.value ? repairPatch(order.value, draft.value) : null
  loading.value = true
  failed.value = false
  try {
    const row = await getRepair(id)
    if (sequence !== requestId) return
    const values = repairValues(row)
    for (const key of row.writableFields) if (patch && key in patch) values[key] = patch[key] ?? ''
    draft.value = values
    order.value = row
    conflict.value = false
    if (!users.value.length && (session.user?.permissions.admin || session.user?.permissions.repairLeader)) {
      users.value = await getUserOptions().catch(() => [])
    }
  } catch {
    if (sequence === requestId) failed.value = true
  } finally {
    if (sequence === requestId) loading.value = false
  }
}

async function mutate(action: 'save' | 'claim' | 'rework' | 'delete') {
  if (!order.value || busy.value || conflict.value) return
  const { id, version } = order.value
  const patch = dirty.value
  if (action === 'save' && !patch) return
  busy.value = true
  try {
    if (action === 'rework') {
      const next = await reworkRepair(id, version)
      await router.push({ name: 'repair-detail', params: { id: next.id } })
      return
    }
    if (action === 'delete') {
      await deleteRepair(id, version)
      removeOpen.value = false
      await router.push({ name: 'repairs' })
      return
    }
    if (action === 'claim') await claimRepair(id, version)
    if (action === 'save' && patch) await updateRepair(id, patch)
    await load(action === 'claim')
    if (failed.value) conflict.value = true
  } catch (error) {
    if (error instanceof RequestError && error.status === 409) {
      conflict.value = true
      removeOpen.value = false
    }
  } finally {
    busy.value = false
  }
}

watch(() => route.params.id, (id) => {
  order.value = undefined
  draft.value = {}
  conflict.value = false
  if (id) void load()
  else requestId++
}, { immediate: true })
</script>

<style scoped>
.repair-detail__panel {
  background: white;
  border: 1px solid var(--edge);
  padding: clamp(12px, 2vw, 24px);
  margin: 12px 0;
}
.repair-detail__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.repair-detail__actions :deep(.el-button) {
  margin-left: 0;
}
.repair-detail__panel h2 {
  margin: 0 0 12px;
  font-size: 16px;
}
</style>
