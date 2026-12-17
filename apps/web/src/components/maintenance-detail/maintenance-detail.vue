<template>
  <article class="maintenance-detail">
    <header class="maintenance-detail__header">
      <h2>{{ order.no || '单号待补' }}</h2>
      <ElTag :type="order.status === '已结案' ? 'success' : order.status === '待返修' ? 'danger' : 'info'">{{ order.status }}</ElTag>
      <span>{{ order.site }}</span>
    </header>

    <section v-for="group in sections" :key="group.title">
      <h3>{{ group.title }}</h3>
      <dl>
        <div v-for="field in group.fields" :key="field">
          <dt>{{ labels[field] }}</dt>
          <dd>{{ formatLogValue(order[field]) }}</dd>
        </div>
      </dl>
    </section>

    <section>
      <h3>时效与判定</h3>
      <dl>
        <div v-for="check in checks" :key="check.label">
          <dt>{{ check.label }}</dt>
          <dd>{{ formatDeadline(check.due, check.ok) }}</dd>
        </div>
        <div><dt>原表回复／企划／试模／确认</dt><dd>{{ [order.judge.n, order.judge.t, order.judge.u, order.judge.v].map(value => value || '—').join('／') }}</dd></div>
        <div><dt>跳票</dt><dd>{{ order.judge.jump ? '是' : '否' }}</dd></div>
      </dl>
    </section>

    <section>
      <h3>字段权限</h3>
      <p>当前角色 {{ order.myRole || '查阅' }}</p>
      <p>{{ order.perms.length ? order.perms.map(permissionLabel).join('、') : '无可编辑字段' }}</p>
    </section>

    <section>
      <h3>操作历史</h3>
      <p v-if="!order.log.length">暂无操作记录</p>
      <ol v-else>
        <li v-for="(entry, index) in order.log" :key="index">
          <p><time v-if="entry.at">{{ entry.at }}</time> {{ entry.by }} {{ entry.action }}</p>
          <p v-if="entry.field || entry.label || entry.from !== undefined || entry.to !== undefined">
            {{ entry.label || (entry.field && permissionLabel(entry.field)) }}
            {{ formatLogValue(entry.from) }} → {{ formatLogValue(entry.to) }}
          </p>
        </li>
      </ol>
    </section>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ElTag } from 'element-plus'

import type { OrderDetail } from '@/api/maintenance-ledger'

const props = defineProps<{ order: OrderDetail }>()

const labels = {
  moldNo: '模具编号', partNo: '品号', partName: '品名', no: '单号', abnormalType: '异常分类',
  priority: '优先级', queueNo: '修模顺序', defect: '问题描述', openDate: '开单日期',
  reporter: '报修人', dept: '报修部门', repairer: '维修人', repairDept: '承接部门', confirmer: '确认人',
  reqDate: '企划要求完成日', firstReplyDate: '模房首次回复', replyDate: '模房承诺完成',
  arriveDate: '模具到车间', trialDate: '实际试模', confirmDate: '试模确认', urgentDate: '特急时间点',
  result: '模具状态', cause: '责任划分', action: '处理方式', remark: '备注',
  acceptDate: '验收日期', acceptResult: '验收结论', acceptRemark: '验收意见', source: '来源',
  updatedAt: '最后更新', updatedBy: '更新人', urgeCount: '催办次数', lastUrgeAt: '最后催办',
} satisfies Partial<Record<keyof OrderDetail, string>>

const sections: { title: string; fields: (keyof typeof labels)[] }[] = [
  { title: '报修资料', fields: [
    'moldNo', 'partNo', 'partName', 'abnormalType', 'priority', 'queueNo', 'openDate', 'reporter',
    'dept', 'repairer', 'repairDept', 'confirmer', 'defect', 'source',
  ] },
  { title: '维修节点', fields: [
    'reqDate', 'urgentDate', 'firstReplyDate', 'replyDate', 'arriveDate', 'trialDate', 'confirmDate',
    'result', 'cause', 'action', 'remark',
  ] },
  { title: '验收与跟进', fields: ['acceptDate', 'acceptResult', 'acceptRemark', 'urgeCount', 'lastUrgeAt', 'updatedAt', 'updatedBy'] },
]

const checks = computed(() => {
  const { sla } = props.order
  return [
    { label: '回复期限', due: sla.replyDue, ok: sla.replyOk },
    { label: '试模期限', due: sla.trialDue, ok: sla.trialOk },
    { label: '确认期限', due: sla.confirmDue, ok: sla.confirmOk },
  ]
})

function formatDeadline(due: string | null, ok: boolean | null) {
  const judgment = ok === true ? '按时' : ok === false ? '未按时' : ''
  return [due, judgment].filter(Boolean).join(' · ') || '—'
}

function permissionLabel(field: string) {
  return Object.hasOwn(labels, field) ? labels[field as keyof typeof labels] : field
}

function formatLogValue(value: OrderDetail['log'][number]['from']) {
  return value == null || value === '' ? '—' : String(value)
}
</script>

<style lang="scss" scoped>
.maintenance-detail {
  display: grid;
  gap: 12px;
  overflow-wrap: anywhere;

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  h2,
  h3,
  p,
  dl {
    margin: 0;
  }

  section {
    padding: 14px;
    border: 1px solid var(--edge);
    border-radius: 6px;
  }

  h3 {
    margin-bottom: 10px;
    font-size: 16px;
  }

  dl {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(158px, 100%), 1fr));
    gap: 10px 16px;
  }

  dt,
  time {
    color: var(--muted);
    font-size: 13px;
  }

  dd {
    margin: 3px 0 0;
    white-space: pre-wrap;
  }

  ol {
    margin: 0;
    padding-inline-start: 22px;
  }

  li + li,
  p + p {
    margin-top: 8px;
  }
}
</style>
