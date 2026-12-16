<template>
  <section v-loading="loading" class="workspace-page">
    <ElAlert v-if="failed" title="无法读取权限一览" type="error" :closable="false" />
    <ElButton v-if="failed" @click="load">重试</ElButton>
    <ElTable v-else :data="rows" row-key="id">
      <ElTableColumn prop="displayName" label="姓名" min-width="100" />
      <ElTableColumn prop="username" label="用户名" min-width="120" />
      <ElTableColumn label="岗位" min-width="120">
        <template #default="{ row }">{{ row.roles.join('、') || '—' }}</template>
      </ElTableColumn>
      <ElTableColumn label="授权" min-width="240">
        <template #default="{ row }">{{ permissionsText(row) }}</template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="120">
        <template #default="{ row }">
          <ElButton v-if="session.user?.canManageCredentials" type="warning" plain size="small" @click="select(row)">
            重置密码
          </ElButton>
        </template>
      </ElTableColumn>
    </ElTable>
    <ElPagination v-model:current-page="page" layout="prev, pager, next, total" :total="total" :page-size="20" />
    <BaseDrawer v-model="open" title="重置密码" size="min(100%, 440px)" :dirty="Boolean(password)" :loading="saving"
      confirm-text="重置" @confirm="reset">
      <ElForm label-position="top" @submit.prevent="reset">
        <p>{{ selected?.displayName }}</p>
        <ElFormItem label="一次性临时密码" for="temporary-password" :error="validation">
          <ElInput id="temporary-password" v-model="password" type="password" show-password autocomplete="new-password" />
        </ElFormItem>
      </ElForm>
    </BaseDrawer>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { getPermissions, resetPassword, type UserPermissionRow } from '@/api/users'
import BaseDrawer from '@/components/base-drawer/base-drawer.vue'
import { useSession } from '@/stores/session'

const session = useSession()
const rows = ref<UserPermissionRow[]>([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const open = ref(false)
const saving = ref(false)
const selected = ref<UserPermissionRow>()
const password = ref('')
const validation = ref('')
let requestId = 0

async function load() {
  const id = ++requestId
  loading.value = true
  failed.value = false
  try {
    const result = await getPermissions(page.value, 20)
    if (requestId === id) {
      rows.value = result.list
      total.value = result.total
    }
  } catch {
    if (requestId === id) failed.value = true
  } finally {
    if (requestId === id) loading.value = false
  }
}
watch(page, load, { immediate: true })

function permissionsText(row: UserPermissionRow) {
  const permission = row.permissions
  return [
    permission.admin && '管理员', permission.canCreateMolds && '可新建模具',
    permission.repairTeam && '维修组', permission.repairLeader && '模房主管',
    ...permission.supervisorRoles.map((role) => role + '主管'),
    ...Object.entries(permission.fieldGrants).map(([code, fields]) => code + ' · ' + fields.join('、')),
  ].filter(Boolean).join('、') || '查看'
}

function select(row: UserPermissionRow) {
  selected.value = row
  password.value = ''
  validation.value = ''
  open.value = true
}

async function reset() {
  if (!selected.value || saving.value) return
  if (password.value.length < 8) {
    validation.value = '请输入至少 8 个字符'
    return
  }
  validation.value = ''
  saving.value = true
  try {
    await resetPassword(selected.value.id, password.value)
    password.value = ''
    open.value = false
    await load()
  } catch {
    // Request feedback supplies the server message.
  } finally {
    saving.value = false
  }
}
</script>
