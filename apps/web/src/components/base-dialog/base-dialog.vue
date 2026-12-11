<template>
  <BaseOverlay v-model="open" mode="dialog" v-bind="$attrs">
    <slot />
    <template #footer-extra><slot name="footer-extra" /></template>
  </BaseOverlay>
</template>

<script setup lang="ts">
import BaseOverlay from '@/components/base-overlay/base-overlay.vue'
defineOptions({ inheritAttrs: false })
const open = defineModel<boolean>({ required: true })
</script>
