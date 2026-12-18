<template>
  <section class="maintenance-order-form" aria-label="工单操作">
    <form @submit.prevent="save">
      <label v-for="field in visibleFields" :key="field.key">
        {{ field.label }}
        <select v-if="['repairer', 'confirmer'].includes(field.key)" v-model="draft[field.key + 'Id']" :aria-label="field.label">
          <option value="">未关联人员</option>
          <option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }}（{{ person.dept }} / {{ person.id }}）</option>
        </select>
        <select v-else-if="field.options" v-model="draft[field.key]" :aria-label="field.label">
          <option value="">待填写</option>
          <option v-for="value in field.options" :key="value" :value="value">{{ value }}</option>
        </select>
        <input v-else v-model="draft[field.key]" :aria-label="field.label" :type="field.date ? 'date' : 'text'">
      </label>
      <button v-if="visibleFields.length" :disabled="busy" type="submit">{{ order ? '保存变更' : '创建工单' }}</button>
    </form>
    <template v-if="order">
      <button v-if="order.actions?.claim" :disabled="busy" @click="act('claim')">接单</button>
      <button v-if="order.actions?.urge" :disabled="busy" @click="act('urge')">催办</button>
      <template v-if="order.actions?.accept">
        <label>验收结果<select v-model="acceptResult" aria-label="验收结果"><option>合格</option><option>不合格</option></select></label>
        <label>验收备注<input v-model="acceptRemark" aria-label="验收备注"></label>
        <button :disabled="busy" @click="act('accept')">提交验收</button>
      </template>
      <button v-if="order.actions?.delete" :disabled="busy" @click="remove">删除工单</button>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <section v-if="conflict" role="alert" aria-label="版本冲突">
      <p>工单已被其他人员修改，草稿已保留。请核对差异后重新保存。</p>
      <p v-for="key in changedKeys" :key="key">{{ key }}：服务器 {{ conflict[key as keyof OrderDetail] }}；草稿 {{ draft[key] }}</p>
      <button @click="rebase">已核对，使用最新版本</button>
    </section>
  </section>
</template>

<script setup lang="ts">
import type { OrderDetail } from '@/api/maintenance-ledger'
import type { OrderCommand, WorkPage } from '@/api/maintenance-work'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useMaintenanceLedgerApi } from '@/api/maintenance-ledger'
import { useMaintenanceWorkApi } from '@/api/maintenance-work'
import { useMaintenanceSession } from '@/stores/maintenance-session'
import { RequestError } from '@/utils/request'
import { rebaseDraft } from './order-draft'

const props = defineProps<{ order?: OrderDetail; capabilities?: WorkPage['capabilities'] }>()
const emit = defineEmits<{ saved: [id: string]; deleted: [] }>()
const session = useMaintenanceSession()
const api = useMaintenanceWorkApi()
const ledger = useMaintenanceLedgerApi()
const people = ref<{ id: string; name: string; dept: string }[]>([])
onMounted(async () => {
  if (session.site) people.value = await api.personnelOptions(session.site)
})
const draft = reactive<Record<string, string>>({})
const base = ref<Record<string, string>>({})
const version = ref(1)
const busy = ref(false)
const error = ref('')
const conflict = ref<OrderDetail>()
const acceptResult = ref('合格')
const acceptRemark = ref('')
const fields = [
  { key: 'no', label: '单号' }, { key: 'moldNo', label: '模号' }, { key: 'partNo', label: '品号' },
  { key: 'partName', label: '品名' }, { key: 'defect', label: '问题描述' },
  { key: 'abnormalType', label: '异常分类', options: ['生产异常', '末件报修', '模具改善', '投诉异常', '设变', '投诉报修'] },
  { key: 'openDate', label: '开单日期', date: true }, { key: 'reporter', label: '报修人' }, { key: 'dept', label: '报修部门' },
  { key: 'reqDate', label: '企划要求日期', date: true }, { key: 'priority', label: '优先级', options: ['普通', '特急'] },
  { key: 'queueNo', label: '顺序' }, { key: 'firstReplyDate', label: '首次回复日期', date: true },
  { key: 'repairer', label: '维修人' }, { key: 'replyDate', label: '承诺日期', date: true },
  { key: 'arriveDate', label: '到车间日期', date: true }, { key: 'trialDate', label: '试模日期', date: true },
  { key: 'confirmDate', label: '确认日期', date: true }, { key: 'confirmer', label: '确认人' },
  { key: 'result', label: '判定结果', options: ['OK', 'NG'] }, { key: 'cause', label: '原因' },
  { key: 'action', label: '处理措施' }, { key: 'remark', label: '备注' }, { key: 'urgentDate', label: '特急日期', date: true },
]
const createKeys = ['no', 'moldNo', 'partNo', 'partName', 'defect', 'abnormalType', 'openDate', 'reqDate', 'priority', 'remark']
const visibleFields = computed(() => fields.filter(field => props.order ? props.order.perms.includes(field.key) : createKeys.includes(field.key)))
const changedKeys = computed(() => visibleFields.value.map(field => ['repairer', 'confirmer'].includes(field.key) ? field.key + 'Id' : field.key)
  .filter(key => draft[key] !== base.value[key]))
watch(() => props.order, order => {
  for (const field of fields) draft[field.key] = String(order?.[field.key as keyof OrderDetail] ?? '')
  draft.repairerId = order?.repairerId || ''; draft.confirmerId = order?.confirmerId || ''
  if (!order) { draft.priority = '普通'; draft.openDate = new Date().toISOString().slice(0, 10) }
  base.value = { ...draft }; version.value = order?.version || 1; conflict.value = undefined
}, { immediate: true })
async function execute(kind: OrderCommand['kind'], values: OrderCommand['fields']) {
  if (busy.value || !session.site) return
  busy.value = true; error.value = ''
  try {
    const result = await api.submitOrder({ kind, site: session.site, id: props.order?.id,
      version: props.order ? version.value : undefined, fields: values })
    emit('saved', result.id)
  } catch (caught) {
    if (caught instanceof RequestError && caught.stale) return
    error.value = caught instanceof Error ? caught.message : '工单保存失败'
    if (caught instanceof RequestError && caught.status === 409 && props.order) {
      conflict.value = await ledger.getOrder(props.order.id, session.site)
    }
  } finally { busy.value = false }
}
function save() {
  const keys = props.order ? changedKeys.value : visibleFields.value.map(field => field.key).filter(key => draft[key])
  if (!keys.length) return
  return execute(props.order ? 'update' : 'create', Object.fromEntries(keys.map(key => [key, draft[key] || null])))
}
function act(kind: 'claim' | 'urge' | 'accept') {
  return execute(kind, kind === 'accept' ? { result: acceptResult.value, remark: acceptRemark.value } : {})
}
function rebase() {
  if (!conflict.value) return
  version.value = conflict.value.version
  const latest = Object.fromEntries(fields.map(field => [field.key, String(conflict.value?.[field.key as keyof OrderDetail] ?? '')]))
  latest.repairerId = conflict.value.repairerId || ''; latest.confirmerId = conflict.value.confirmerId || ''
  base.value = rebaseDraft(draft, base.value, latest)
  conflict.value = undefined
}
async function remove() {
  if (!window.confirm('确认软删除此工单？编号及历史仍将保留。')) return
  await execute('delete', {})
  if (!error.value) emit('deleted')
}
</script>

<style lang="scss" scoped>
.maintenance-order-form {
  display: grid;
  gap: 12px;
  form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
  }
  label {
    display: grid;
    gap: 6px;
  }
  input, select, button {
    box-sizing: border-box;
    min-height: 44px;
    max-width: 100%;
  }
}
</style>
