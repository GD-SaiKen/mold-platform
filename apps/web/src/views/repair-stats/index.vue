<template>
  <section v-loading="loading" class="workspace-page">
    <ElForm inline @submit.prevent="load">
      <ElFormItem label="开单起始日"><ElInput v-model="range.from" type="date" /></ElFormItem>
      <ElFormItem label="开单截止日"><ElInput v-model="range.to" type="date" /></ElFormItem>
      <ElFormItem label="粒度">
        <ElSelect v-model="granularity" style="width: 94px">
          <ElOption v-for="item in periods" :key="item.value" v-bind="item" />
        </ElSelect>
      </ElFormItem>
      <ElButton native-type="submit" type="primary">查询</ElButton>
    </ElForm>
    <ElAlert v-if="failed" title="读取维修统计失败" type="error" :closable="false" />
    <template v-if="stats && summary && !failed">
      <dl class="detail-facts">
        <div><dt>开单数</dt><dd>{{ stats.periodOrders }}</dd></div>
        <div><dt>当前在途</dt><dd>{{ stats.metrics.open }}</dd></div>
        <div><dt>当月结案</dt><dd>{{ stats.closedThisMonth }}</dd></div>
        <div><dt>待回复超时</dt><dd>{{ stats.metrics.overdueReply }}</dd></div>
        <div><dt>待结案超时</dt><dd>{{ stats.metrics.overdueClose }}</dd></div>
      </dl>
      <ElTabs v-model="tab">
        <ElTabPane label="周期汇总" name="period">
          <CrudTable :rows="periodRows" :columns="[{ prop: 'key', label: '开单周期', minWidth: 112 }, ...metricColumns]" />
        </ElTabPane>
        <ElTabPane label="按维修人" name="person">
          <CrudTable :rows="stats.byRepairer" :columns="[{ prop: 'name', label: '维修人', minWidth: 100 }, ...metricColumns]" />
        </ElTabPane>
        <ElTabPane label="状态及异常" name="distribution">
          <div class="stats-panels">
            <section>
              <h2>状态分布</h2>
              <CrudTable :rows="countRows(stats.byStatus)" :columns="countColumns" />
            </section>
            <section>
              <h2>异常分类</h2>
              <CrudTable :rows="countRows(stats.byType)" :columns="countColumns" />
            </section>
            <section>
              <h2>近 14 天开单</h2>
              <CrudTable :rows="countRows(stats.trend)" :columns="countColumns" />
            </section>
          </div>
        </ElTabPane>
      </ElTabs>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { getRepairStats, getRepairSummary, type Granularity, type Rate, type RepairStats, type RepairSummaryReport } from '@/api/repairs'
import CrudTable from '@/components/crud/crud-table.vue'
import type { CrudColumn } from '@/components/crud/types'

const periods = [
  { label: '日', value: 'day' }, { label: '周', value: 'week' },
  { label: '月', value: 'month' }, { label: '年', value: 'year' },
]
const range = reactive({ from: '', to: '' })
const tab = ref('period')
const granularity = ref<Granularity>('month')
const stats = ref<RepairStats>()
const summary = ref<RepairSummaryReport>()
const loading = ref(false)
const failed = ref(false)
const periodRows = computed(() => !summary.value ? [] : [
  { ...summary.value.totals, key: '合计', id: 'total' },
  ...summary.value.buckets.map((item) => ({ id: item.key, ...item })),
])
const countColumns: CrudColumn[] = [{ prop: 'id', label: '分类' }, { prop: 'count', label: '工单数' }]
const metricColumns: CrudColumn[] = [
  { prop: 'orders', label: '工单数' }, { prop: 'judged', label: '已判定' }, { prop: 'open', label: '在途' },
  { prop: 'plan', label: '计划达成率', format: rateLabel, minWidth: 137 },
  { prop: 'firstPass', label: '一次通过率', format: rateLabel, minWidth: 137 },
  { prop: 'reply', label: '回复及时率', format: rateLabel, minWidth: 137 },
  { prop: 'promise', label: '承诺达成率', format: rateLabel, minWidth: 137 },
  { prop: 'averageReplyDays', label: '平均回复天数', format: dayLabel, minWidth: 113 },
  { prop: 'medianReplyDays', label: '回复天数中位数', format: dayLabel, minWidth: 125 },
]

function rateLabel(value: unknown) {
  const { rate, numerator, denominator } = value as Rate
  return rate === null ? '—' : (rate * 100).toFixed(1) + '% (' + numerator + '/' + denominator + ')'
}
function dayLabel(value: unknown) {
  return typeof value === 'number' ? value.toFixed(1) : '—'
}
function countRows(record: Record<string, number>) {
  return Object.entries(record).map(([id, count]) => ({ id, count }))
}
async function load() {
  if (loading.value) return
  loading.value = true
  failed.value = false
  const filter = { ...range }
  try {
    const [nextStats, nextSummary] = await Promise.all([getRepairStats(filter), getRepairSummary(filter, granularity.value)])
    stats.value = nextStats
    summary.value = nextSummary
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.stats-panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 14px;
}
.stats-panels h2 {
  font-size: 16px;
}
</style>
