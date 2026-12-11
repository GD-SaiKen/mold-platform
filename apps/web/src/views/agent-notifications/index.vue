<template>
  <section class="workspace-page">
    <Crud :columns="columns" :filters="[]" :load="listAgentNotifications">
      <template #col-moldCode="{ row }">
        <RouterLink :to="{ name: 'mold-detail', params: { id: row.moldId } }">{{ row.moldCode }}</RouterLink>
      </template>
    </Crud>
  </section>
</template>

<script setup lang="ts">
import { listAgentNotifications } from '@/api/agent'
import Crud from '@/components/crud/crud.vue'
import type { CrudColumn } from '@/components/crud/types'

const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' })
const columns: CrudColumn[] = [
  { prop: 'moldCode', label: '模具编码', minWidth: 130 },
  { prop: 'stageName', label: '工序', minWidth: 120 },
  { prop: 'message', label: '提醒', minWidth: 280 },
  { prop: 'occurredAt', label: '事件时间（北京时间）', minWidth: 180,
    format: (value) => dateTime.format(new Date(String(value))) },
]
</script>
