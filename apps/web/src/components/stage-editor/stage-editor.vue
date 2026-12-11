<template>
  <div class="stage-grid">
    <div class="stage-grid__head" aria-hidden="true">
      <span>工序</span><span>计划</span><span>开始</span><span>完成</span><span>进度</span><span>操作</span>
    </div>
    <article v-for="stage in stages" :key="stage.id" class="stage-grid__row">
      <div>
        <button v-if="narrow" type="button" class="stage-grid__toggle"
          :aria-expanded="expanded.has(stage.id)" @click="toggle(stage.id)">
          <strong>{{ stage.code }} {{ stage.name }}</strong>
          <span>{{ stage.progress }}% {{ expanded.has(stage.id) ? '−' : '+' }}</span>
        </button>
        <strong v-else>{{ stage.code }} {{ stage.name }}</strong>
        <small>{{ stage.role }}</small>
        <ElTag v-if="stage.delayed" size="small" type="danger">逾期</ElTag>
        <small v-if="stage.updatedBy">{{ stage.updatedBy }} {{ formatTime(stage.reportedAt) }}</small>
      </div>
      <label v-for="item in dates" v-show="!narrow || expanded.has(stage.id)" :key="item.field">
        <span class="stage-grid__label">{{ item.label }}</span>
        <input v-if="stage.writableFields.includes(item.field)" type="date" :value="draft(stage)[item.field] ?? ''"
          :aria-label="stage.name + item.label"
          @change="setDate(stage, item.field, ($event.target as HTMLInputElement).value)" />
        <span v-else>{{ stage[item.field] ?? '—' }}</span>
      </label>
      <label v-show="!narrow || expanded.has(stage.id)">
        <span class="stage-grid__label">进度</span>
        <input v-if="stage.writableFields.includes('progress')" type="number" min="0" max="100" step="1"
          :value="draft(stage).progress" :aria-label="stage.name + '进度'" @input="setProgress(stage, $event)" />
        <span v-else>{{ stage.progress }}%</span>
      </label>
      <div v-show="!narrow || expanded.has(stage.id)" class="stage-grid__operation">
        <ElButton v-if="conflicts.has(stage.id)" type="warning" plain size="small" @click="reload(stage.id)">
          刷新工序
        </ElButton>
        <ElButton v-else-if="stage.writableFields.length" type="primary" size="small"
          :loading="saving.has(stage.id)" :disabled="!stagePatch(stage, draft(stage))"
          :aria-label="'保存' + stage.name" @click="save(stage)">保存</ElButton>
        <span v-else>只读</span>
      </div>
    </article>
  </div>
</template>

<script setup lang="ts">
import { reactive } from 'vue'
import { updateStage, type MoldStage, type StageField } from '@/api/molds'
import { feedback } from '@/utils/feedback'
import { RequestError } from '@/utils/request'
import { useMediaQuery } from '@/utils/use-media-query'
import { stagePatch } from './stage-edit'

const props = defineProps<{ moldId: string; stages: MoldStage[]; reload: () => Promise<boolean> }>()
const dates = [
  { field: 'planDate', label: '计划' }, { field: 'startDate', label: '开始' }, { field: 'completeDate', label: '完成' },
] as const
type DateField = Exclude<StageField, 'progress'>
const changes = reactive<Record<string, Partial<Pick<MoldStage, StageField>>>>({})
const editingVersions = reactive<Record<string, number>>({})
const saving = reactive(new Set<string>())
const conflicts = reactive(new Set<string>())
const narrow = useMediaQuery('(max-width: 640px)')
const expanded = reactive(new Set<string>())

function toggle(id: string) {
  if (expanded.has(id)) expanded.delete(id)
  else expanded.add(id)
}

function draft(stage: MoldStage) {
  return { ...stage, ...changes[stage.id] }
}

function setDate(stage: MoldStage, field: DateField, value: string) {
  editingVersions[stage.id] ??= stage.version
  changes[stage.id] = { ...changes[stage.id], [field]: value || null }
}

function setProgress(stage: MoldStage, event: Event) {
  const target = event.target as HTMLInputElement
  editingVersions[stage.id] ??= stage.version
  changes[stage.id] = { ...changes[stage.id], progress: target.valueAsNumber }
}

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : ''
}

async function reload(stageId: string) {
  if (!await props.reload()) return
  const stage = props.stages.find((item) => item.id === stageId)
  if (stage) editingVersions[stageId] = stage.version
  conflicts.delete(stageId)
}

async function save(stage: MoldStage) {
  const patch = stagePatch(stage, draft(stage))
  if (!patch || saving.has(stage.id)) return
  if (patch.progress !== undefined && (!Number.isInteger(patch.progress) || patch.progress < 0 || patch.progress > 100)) {
    feedback('error', '进度应为 0 至 100 的整数')
    return
  }
  saving.add(stage.id)
  try {
    await updateStage(props.moldId, stage.code, { ...patch, version: editingVersions[stage.id] ?? stage.version })
    delete changes[stage.id]
    delete editingVersions[stage.id]
    if (!await props.reload()) conflicts.add(stage.id)
  } catch (error) {
    if (error instanceof RequestError && error.status === 409) conflicts.add(stage.id)
  } finally {
    saving.delete(stage.id)
  }
}
</script>

<style lang="scss" scoped>
.stage-grid {
  &__head,
  &__row {
    display: grid;
    grid-template-columns: minmax(165px, 1.3fr) repeat(3, minmax(114px, 1fr)) 76px 92px;
    gap: 10px;
    align-items: center;
    padding: 10px;
    border-bottom: 1px solid var(--edge);
  }

  &__head {
    background: var(--surface);
    font-weight: 700;
  }

  small {
    display: block;
    color: var(--muted);
  }

  input {
    width: 100%;
    min-height: 32px;
    border: 1px solid var(--edge);
    border-radius: 3px;
    padding: 3px 6px;
  }

  &__label {
    display: none;
  }

  &__toggle {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    padding: 6px 0;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  @media (max-width: 950px) {
    &__head {
      display: none;
    }

    &__row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      padding: 14px 0;

      > div:first-child {
        grid-column: 1 / -1;
      }
    }

    &__label {
      display: block;
      margin-bottom: 3px;
      color: var(--muted);
      font-size: 12px;
    }
  }
}
</style>
