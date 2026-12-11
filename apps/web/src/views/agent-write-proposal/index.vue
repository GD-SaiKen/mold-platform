<template>
  <section v-loading="loading" class="workspace-page proposal">
    <template v-if="proposal">
      <div class="view-actions">
        <h2>{{ proposal.moldCode }} · {{ proposal.stageCode }} {{ proposal.stageName }}</h2>
        <ElTag>{{ statusText[proposal.status] }}</ElTag>
      </div>
      <dl class="detail-facts">
        <div><dt>有效期（北京时间）</dt><dd>{{ dateTime.format(new Date(proposal.expiresAt)) }}</dd></div>
        <div><dt>模具详情</dt><dd><RouterLink :to="{ name: 'mold-detail', params: { id: proposal.moldId } }">
          {{ proposal.moldCode }}
        </RouterLink></dd></div>
      </dl>
      <div class="proposal__table">
        <table>
          <thead><tr><th scope="col">字段</th><th scope="col">原值</th><th scope="col">修改后</th></tr></thead>
          <tbody>
            <tr v-for="(change, field) in proposal.changes" :key="field">
              <th scope="row">{{ fieldText[field] }}</th>
              <td>{{ valueText(change?.from, '未填写') }}</td>
              <td>{{ valueText(change?.to, '清空') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ElAlert v-if="proposal.reason" :title="proposal.reason" type="warning" :closable="false" />
      <div v-if="proposal.status === 'pending'" class="view-actions">
        <ElButton type="primary" :disabled="saving" @click="open('confirm')">审阅并确认</ElButton>
        <ElButton :disabled="saving" @click="open('reject')">拒绝草稿</ElButton>
      </div>
    </template>
    <template v-else-if="error">
      <ElAlert :title="error" type="error" :closable="false" />
      <ElButton @click="reload">重试</ElButton>
    </template>
    <BaseDialog v-model="dialogOpen" :title="decision === 'confirm' ? '确认工序写入' : '拒绝工序草稿'"
      :confirm-text="decision === 'confirm' ? '确认写入' : '确认拒绝'" :loading="saving" @confirm="submit">
      {{ decision === 'confirm' ? '提交后将按上方差异更新工序。' : '拒绝后，草稿会结束，工序数据保持原值。' }}
    </BaseDialog>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { decideWriteProposal, getWriteProposal, type ProposalStatus, type WriteDecision, type WriteProposal } from '@/api/agent'
import type { StageField } from '@/api/molds'
import BaseDialog from '@/components/base-dialog/base-dialog.vue'
import { RequestError } from '@/utils/request'

const route = useRoute()
const proposal = ref<WriteProposal>()
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const dialogOpen = ref(false)
const decision = ref<WriteDecision>('confirm')
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' })
const fieldText: Record<StageField, string> = { planDate: '计划日期', startDate: '开始日期', completeDate: '完成日期', progress: '进度' }
const statusText: Record<ProposalStatus, string> = {
  pending: '待确认', applied: '已写入', rejected: '已拒绝', expired: '已过期', invalidated: '已失效',
}
let sequence = 0

function valueText(value: string | number | null | undefined, empty: string) {
  return typeof value === 'number' ? value + '%' : value ?? empty
}

async function reload() {
  const id = String(route.params.id)
  const current = ++sequence
  loading.value = true
  error.value = ''
  try {
    const next = await getWriteProposal(id)
    if (current === sequence) proposal.value = next
  } catch (failure) {
    if (current !== sequence) return
    proposal.value = undefined
    error.value = failure instanceof RequestError ? failure.message : '读取草稿失败'
  } finally {
    if (current === sequence) loading.value = false
  }
}

function open(value: WriteDecision) {
  decision.value = value
  dialogOpen.value = true
}

async function submit() {
  const draft = proposal.value
  if (!dialogOpen.value || saving.value || draft?.status !== 'pending') return
  const current = sequence
  saving.value = true
  try {
    const next = await decideWriteProposal(draft.id, decision.value)
    if (current === sequence) {
      proposal.value = next
      dialogOpen.value = false
    }
  } catch (failure) {
    if (current === sequence && failure instanceof RequestError && [403, 404, 409].includes(failure.status ?? 0)) {
      dialogOpen.value = false
      await reload()
    }
  } finally {
    saving.value = false
  }
}

watch(() => route.params.id, () => {
  dialogOpen.value = false
  proposal.value = undefined
  void reload()
}, { immediate: true })
</script>

<style scoped>
.proposal { min-height: 120px; }
.proposal__table { overflow-x: auto; margin: 12px 0; }
.proposal table { width: 100%; border-collapse: collapse; background: white; }
.proposal th, .proposal td { padding: 10px 14px; border: 1px solid var(--edge); text-align: left; }
</style>
