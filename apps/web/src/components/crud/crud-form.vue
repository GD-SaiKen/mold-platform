<template>
  <ElForm class="crud-form" label-position="right" :label-width="labelWidth ?? 96" @submit.prevent="emit('submit')">
    <ElFormItem v-for="field in fields" :key="field.key" :label="field.label"
      :for="'field-' + field.key" :required="field.required">
      <slot :name="'field-' + field.key" :field="field">
        <ElSelect v-if="field.type === 'select'" :id="'field-' + field.key" :model-value="model[field.key]"
          :disabled="field.disabled" clearable @update:model-value="change(field.key, $event)">
          <ElOption v-for="option in field.options" :key="option.value" v-bind="option" />
        </ElSelect>
        <ElInput v-else :id="'field-' + field.key" :model-value="model[field.key] ?? ''"
          :type="field.type ?? 'text'" :disabled="field.disabled" :required="field.required"
          @update:model-value="change(field.key, $event)" />
      </slot>
    </ElFormItem>
    <slot />
  </ElForm>
</template>

<script setup lang="ts">
import type { CrudField } from './types'

defineProps<{ fields: CrudField[]; labelWidth?: number }>()
const model = defineModel<Record<string, string>>({ required: true })
const emit = defineEmits<{ submit: [] }>()

function change(key: string, value: string | undefined) {
  model.value = { ...model.value, [key]: value ?? '' }
}
</script>
