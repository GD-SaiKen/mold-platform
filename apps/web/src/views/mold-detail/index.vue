<template>
  <section class="workspace-page">
    <RouterLink :to="{ name: 'molds' }">返回新模台账</RouterLink>
    <ElAlert v-if="failed" title="读取模具详情失败" type="error" :closable="false" />
    <ElButton v-if="failed" @click="reload">重试</ElButton>
    <div v-loading="loading" class="mold-detail">
      <template v-if="mold">
        <div class="view-actions">
          <h1>{{ mold.code }} · {{ mold.species }}</h1>
          <ElTag>{{ mold.status }}</ElTag>
        </div>
        <dl class="detail-facts">
          <div><dt>品号</dt><dd>{{ mold.partNo || '—' }}</dd></div>
          <div><dt>品名</dt><dd>{{ mold.productName || '—' }}</dd></div>
          <div><dt>类别</dt><dd>{{ mold.category || '—' }}</dd></div>
          <div><dt>材质</dt><dd>{{ mold.material || '—' }}</dd></div>
          <div v-for="role in moldRoles" :key="role">
            <dt>{{ role }}</dt><dd>{{ mold.assignments.find((item) => item.role === role)?.displayName || '—' }}</dd>
          </div>
          <div><dt>总进度</dt><dd>{{ mold.progress }}%</dd></div>
          <div><dt>完成 / 延期工序</dt><dd>{{ mold.doneCount }} / {{ mold.delayedCount }}</dd></div>
          <div v-if="mold.remark"><dt>备注</dt><dd>{{ mold.remark }}</dd></div>
        </dl>
        <h2>工序填报</h2>
        <StageEditor :key="mold.id" :mold-id="mold.id" :stages="mold.stages" :reload="reload" />
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { getMold, moldRoles, type MoldDetail } from '@/api/molds'
import StageEditor from '@/components/stage-editor/stage-editor.vue'

const route = useRoute()
const mold = ref<MoldDetail>()
const failed = ref(false)
const loading = ref(false)
let requestId = 0

async function reload() {
  const id = String(route.params.id)
  const sequence = ++requestId
  loading.value = true
  failed.value = false
  try {
    const result = await getMold(id)
    if (sequence !== requestId) return false
    mold.value = result
    return true
  } catch {
    if (sequence === requestId) failed.value = true
    return false
  } finally {
    if (sequence === requestId) loading.value = false
  }
}

watch(() => route.params.id, () => {
  mold.value = undefined
  void reload()
}, { immediate: true })
</script>

<style scoped>
.mold-detail {
  min-height: 100px;
  margin-top: 12px;
  padding: clamp(12px, 2vw, 24px);
  background: white;
  border: 1px solid var(--edge);
}
</style>
