<template>
  <section v-loading="loading" class="workspace-page">
    <ElForm inline class="view-actions" @submit.prevent="load">
      <div>
        <ElFormItem label="计划年份">
          <ElInputNumber v-model="year" :min="1" :max="9999" :precision="0" />
        </ElFormItem>
        <ElFormItem label="计划月份">
          <ElSelect v-model="month" style="width: 108px">
            <ElOption label="全年" :value="0" />
            <ElOption v-for="value in 12" :key="value" :label="value + ' 月'" :value="value" />
          </ElSelect>
        </ElFormItem>
        <ElButton native-type="submit" type="primary" :loading="loading">查询</ElButton>
      </div>
      <ElButton :loading="exporting === 'weekly'" @click="exportReport('weekly')">下载 Excel 周报</ElButton>
    </ElForm>
    <ElAlert v-if="failed" title="读取达成率失败" type="error" :closable="false" />
    <template v-else-if="report">
      <dl class="detail-facts">
        <div><dt>试模打样达成率</dt><dd>{{ percent(report.total.rate) }}</dd></div>
        <div><dt>按期完成 / 计划数</dt><dd>{{ report.total.onTime }} / {{ report.total.planned }}</dd></div>
        <div><dt>逾期未完成</dt><dd>{{ report.total.overdue }}</dd></div>
      </dl>
      <ElTabs v-model="dimension">
        <ElTabPane v-for="item in dimensions" :key="item.key" :label="item.label" :name="item.key" />
      </ElTabs>
      <div class="view-actions">
        <ElButton :loading="exporting === dimension" @click="exportReport(dimension)">导出当前 CSV</ElButton>
      </div>
      <CrudTable :rows="rows" :columns="columns" />
      <dl class="detail-facts">
        <div><dt>未填计划</dt><dd>{{ report.quality.missingPlan }}</dd></div>
        <div><dt>无效计划</dt><dd>{{ report.quality.invalidPlan }}</dd></div>
        <div><dt>已填完成但无有效计划</dt><dd>{{ report.quality.completedWithoutPlan }}</dd></div>
      </dl>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { downloadAchievement, downloadWeeklyReport, getAchievement,
  type AchievementDimension, type AchievementFilter } from '@/api/molds'
import CrudTable from '@/components/crud/crud-table.vue'
import type { CrudColumn } from '@/components/crud/types'
import { saveFile } from '@/utils/save-file'

const dimensions: { key: AchievementDimension; label: string }[] = [
  { key: 'month', label: '月度' }, { key: 'person', label: '人员' },
  { key: 'personMonth', label: '逐月人员' }, { key: 'stage', label: '工序' },
]
const route = useRoute()
const currentYear = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', year: 'numeric' }).format(new Date()))
const year = ref(currentYear)
const month = ref(0)
const dimension = ref<AchievementDimension>('month')
const report = ref<Awaited<ReturnType<typeof getAchievement>>>()
const applied = ref<AchievementFilter>()
const loading = ref(false)
const failed = ref(false)
const exporting = ref<AchievementDimension | 'weekly'>()
let requestVersion = 0
const rows = computed(() => (report.value?.[dimension.value] ?? []).map((row, index) => ({
  ...row, id: String(index), ...('stage' in row ? { stage: row.stage + ' ' + row.stageName } : {}),
})))

function percent(value: unknown) {
  return typeof value === 'number' ? (100 * value).toFixed(1) + '%' : '—'
}

const columns = computed<CrudColumn[]>(() => [
  ...(['month', 'personMonth'].includes(dimension.value) ? [{ prop: 'month', label: '计划月', minWidth: 95 }] : []),
  ...(['person', 'personMonth'].includes(dimension.value) ? [{ prop: 'person', label: '模钳工', minWidth: 115 }] : []),
  ...(dimension.value === 'stage' ? [{ prop: 'stage', label: '工序', minWidth: 185 }] : []),
  { prop: 'planned', label: '计划数' }, { prop: 'onTime', label: '按期' }, { prop: 'late', label: '超期完成', minWidth: 95 },
  { prop: 'unfinished', label: '未完成' }, { prop: 'overdue', label: '逾期' },
  { prop: 'rate', label: '达成率', format: percent }, { prop: 'completionRate', label: '完成率', format: percent },
])

async function load() {
  if (!year.value) return
  const version = ++requestVersion
  const filter = { year: year.value, month: month.value || undefined }
  loading.value = true
  failed.value = false
  try {
    const result = await getAchievement(filter)
    if (version !== requestVersion) return
    report.value = result
    applied.value = filter
  } catch {
    if (version === requestVersion) failed.value = true
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

async function exportReport(kind: AchievementDimension | 'weekly') {
  if (exporting.value || (kind !== 'weekly' && !applied.value)) return
  exporting.value = kind
  try {
    if (kind === 'weekly') saveFile(await downloadWeeklyReport(), '新模进度周报.xlsx')
    else saveFile(await downloadAchievement(applied.value!, kind), '新模达成率-' + kind + '.csv')
  } catch {
    // The request layer reports the error.
  } finally {
    exporting.value = undefined
  }
}

function queryInteger(value: unknown, min: number, max: number) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return
  const number = Number(value)
  return number >= min && number <= max ? number : undefined
}

watch(() => [route.query.year, route.query.month, route.query.dimension], ([queryYear, queryMonth, queryDimension]) => {
  year.value = queryInteger(queryYear, 1, 9999) ?? currentYear
  month.value = queryInteger(queryMonth, 1, 12) ?? 0
  dimension.value = dimensions.find((item) => item.key === queryDimension)?.key ?? 'month'
  void load()
}, { immediate: true })
</script>
