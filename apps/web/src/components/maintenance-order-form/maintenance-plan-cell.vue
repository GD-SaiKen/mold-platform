<template>
  <span v-if="!order.perms?.includes(field)">{{ order[field as keyof OrderDetail] || '—' }}</span>
  <span v-else>
    <select v-if="field === 'priority'" v-model="draft[field]" :disabled="busy" :aria-label="label + ' ' + order.id" @change="save">
      <option>普通</option><option>特急</option>
    </select>
    <input v-else v-model="draft[field]" :type="field.endsWith('Date') ? 'date' : 'number'"
      :aria-label="label + ' ' + order.id" :disabled="busy" @keydown.enter.prevent="save">
    <span v-if="error" role="alert">{{ error }}</span>
    <section v-if="latest" role="alert" aria-label="版本冲突">
      <p>草稿已保留。{{ field }}：服务器 {{ latest[field as keyof OrderDetail] }}；草稿 {{ draft[field] }}</p>
      <button @click="rebase">已核对，使用最新版本</button>
    </section>
  </span>
</template>
<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { type OrderDetail, useMaintenanceLedgerApi } from '@/api/maintenance-ledger'
import { useMaintenanceWorkApi } from '@/api/maintenance-work'
import { useMaintenanceSession } from '@/stores/maintenance-session'
import { RequestError } from '@/utils/request'
import { rebaseDraft } from './order-draft'
const props = defineProps<{ order: OrderDetail; field: string; label: string }>()
const emit = defineEmits<{ saved: [] }>()
const session = useMaintenanceSession()
const api = useMaintenanceWorkApi()
const ledger = useMaintenanceLedgerApi()
const draft = reactive<Record<string, string>>({})
let baseline: Record<string, string> = {}
const version = ref(1)
const latest = ref<OrderDetail>()
const error = ref('')
const busy = ref(false)
let epoch = 0
watch(() => session.site, () => { epoch++; latest.value = undefined; error.value = ''; busy.value = false })
watch(() => props.order, order => {
  epoch++
  busy.value = false; error.value = ''
  draft[props.field] = String(order[props.field as keyof OrderDetail] ?? '')
  baseline = { ...draft }; version.value = order.version; latest.value = undefined
}, { immediate: true })
function rebase() {
  if (!latest.value) return
  baseline = rebaseDraft(draft, baseline, { [props.field]: String(latest.value[props.field as keyof OrderDetail] ?? '') })
  version.value = latest.value.version; latest.value = undefined
}
async function save() {
  if (busy.value || !session.site || latest.value || draft[props.field] === baseline[props.field]) return
  busy.value = true; error.value = ''
  const sequence = epoch
  const site = session.site
  const id = props.order.id
  try {
    await api.submitOrder({ kind: 'update', site, id, version: version.value,
      fields: { [props.field]: draft[props.field] || null } })
    if (sequence !== epoch || site !== session.site) return
    emit('saved')
  } catch (caught) {
    if (sequence !== epoch || site !== session.site) return
    if (caught instanceof RequestError && caught.stale) return
    error.value = caught instanceof Error ? caught.message : '保存失败'
    if (caught instanceof RequestError && caught.status === 409) {
      const current = await ledger.getOrder(id, site)
      if (sequence === epoch && site === session.site) latest.value = current
    }
  } finally { if (sequence === epoch) busy.value = false }
}
</script>
