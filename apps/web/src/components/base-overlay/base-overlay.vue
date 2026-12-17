<template>
  <component
    :is="mode === 'drawer' ? ElDrawer : ElDialog"
    v-bind="$attrs"
    :model-value="modelValue"
    :before-close="beforeClose"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <slot />
    <template #footer>
      <slot name="footer-extra" />
      <ElButton :disabled="loading" @click="beforeClose(() => emit('update:modelValue', false))">{{ readOnly ? '关闭' : '取消' }}</ElButton>
      <ElButton v-if="!readOnly" type="primary" :loading="loading" @click="emit('confirm')">{{ confirmText }}</ElButton>
    </template>
  </component>
</template>

<script setup lang="ts">
import { ElDialog, ElDrawer, ElMessageBox } from 'element-plus'

defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{
  mode?: 'drawer' | 'dialog'
  modelValue: boolean
  dirty?: boolean
  loading?: boolean
  confirmText?: string
  readOnly?: boolean
}>(), { mode: 'drawer', confirmText: '保存' })
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; confirm: [] }>()

async function beforeClose(done: () => void) {
  if (props.loading) return
  if (props.dirty) {
    try {
      await ElMessageBox.confirm('有未保存的修改，确定关闭？', '关闭确认', { type: 'warning' })
    } catch {
      return
    }
  }
  done()
}
</script>
