<template>
  <div class="repair-form">
    <section v-for="group in groups" :key="group.title">
      <h2 v-if="order">{{ group.title }}</h2>
      <CrudForm v-model="model" :fields="group.fields" :label-width="128" @submit="emit('submit')">
        <template v-for="field in group.fields.filter((item) => item.disabled)" :key="field.key" #[`field-${field.key}`]>
          <span class="readonly-field">{{ displayValue(field.key) }}</span>
        </template>
      </CrudForm>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { repairAccounts, type RepairDetail } from '@/api/repairs'
import type { UserOption } from '@/api/users'
import CrudForm from '@/components/crud/crud-form.vue'
import type { CrudField } from '@/components/crud/types'
import { repairFieldGroups } from './repair-form'

const props = defineProps<{ order?: RepairDetail; users: UserOption[]; canAssign?: boolean }>()
const model = defineModel<Record<string, string>>({ required: true })
const emit = defineEmits<{ submit: [] }>()
const accountKeys = new Set<string>(repairAccounts)
const createKeys = new Set(['partNo', 'partName', 'abnormalType', 'priority', 'defect', 'reqDate'])
const accountNames = { reporterId: 'reporterName', repairerId: 'repairerName', confirmerId: 'confirmerName' } as const

const groups = computed<{ title: string; fields: CrudField[] }[]>(() => {
  const available: { title: string; fields: CrudField[] }[] = repairFieldGroups.map(({ title, fields }) => ({ title, fields: fields
    .filter(({ key }) => props.order || createKeys.has(key) || (props.canAssign && key !== 'reporterId' && accountKeys.has(key)))
    .map((field) => {
      const options = accountKeys.has(field.key) ? props.users.map(({ id, displayName }) => ({ value: id, label: displayName })) : field.options
      const current = props.order?.[field.key]
      const label = displayValue(field.key)
      if (accountKeys.has(field.key) && current && options && !options.some((item) => item.value === current)) {
        options.unshift({ label, value: current })
      }
      return { ...field, options, disabled: !!props.order && !props.order.writableFields.includes(field.key) }
    }) }))
  if (!props.order) available[0].fields.unshift({ key: 'moldNo', label: '实际模号', required: true })
  return available.filter((group) => group.fields.length > 0)
})

function displayValue(field: string) {
  if (field in accountNames) return props.order?.[accountNames[field as keyof typeof accountNames]] || '—'
  return model.value[field] || '—'
}
</script>

<style scoped>
.repair-form {
  display: grid;
  gap: 12px;
}
.repair-form h2 {
  font-size: 16px;
  margin: 10px 0;
}
.readonly-field {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
@media (max-width: 640px) {
  .repair-form :deep(.el-form-item) {
    display: block;
  }
  .repair-form :deep(.el-form-item__label) {
    justify-content: flex-start;
  }
}
</style>
