<template>
  <main class="auth-screen">
    <section class="auth-card">
      <h1>{{ changingPassword ? '修改密码' : '生产模具维护平台' }}</h1>
      <template v-if="changingPassword">
        <p v-if="session.user?.mustChangePassword">请先设置新密码，再重新登录。</p>
        <p v-if="session.accessChecking" role="status">正在核对厂区权限…</p>
        <div v-else-if="session.accessError" role="alert">
          <p>{{ session.accessError }}</p>
          <ElButton @click="retryAccess">重试</ElButton>
        </div>
        <ElForm v-show="!session.accessChecking && !session.accessError" label-position="top" @submit.prevent="changePassword">
          <ElFormItem label="当前密码" for="maintenance-old-password">
            <ElInput id="maintenance-old-password" v-model="oldPassword" type="password"
                     autocomplete="current-password" required />
          </ElFormItem>
          <ElFormItem label="新密码" for="maintenance-new-password">
            <ElInput id="maintenance-new-password" v-model="newPassword" type="password"
                     autocomplete="new-password" minlength="8" required />
          </ElFormItem>
          <ElFormItem label="确认新密码" for="maintenance-password-confirmation" :error="confirmationError">
            <ElInput id="maintenance-password-confirmation" v-model="confirmation" type="password"
                     autocomplete="new-password" required />
          </ElFormItem>
          <ElButton type="primary" native-type="submit" :loading="busy">保存</ElButton>
          <ElButton :disabled="busy" @click="signOut">退出登录</ElButton>
        </ElForm>
      </template>
      <template v-else>
        <ElAlert v-if="route.query.connection" title="暂时无法连接维护平台，请稍后重试。" type="warning" :closable="false" />
        <ElForm label-position="top" @submit.prevent="signIn">
          <ElFormItem label="用户名" for="maintenance-username">
            <ElInput id="maintenance-username" v-model="username" autocomplete="username" required />
          </ElFormItem>
          <ElFormItem label="密码" for="maintenance-password">
            <ElInput id="maintenance-password" v-model="password" type="password"
                     autocomplete="current-password" required show-password />
          </ElFormItem>
          <ElButton type="primary" native-type="submit" :loading="busy">登录</ElButton>
        </ElForm>
      </template>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { intendedMaintenanceRoute } from '@/router/maintenance'
import { useMaintenanceSession } from '@/stores/maintenance-session'

const route = useRoute()
const router = useRouter()
const session = useMaintenanceSession()
const changingPassword = computed(() => route.name === 'maintenance-password')
const username = ref('')
const password = ref('')
const oldPassword = ref('')
const newPassword = ref('')
const confirmation = ref('')
const confirmationError = ref('')
const busy = ref(false)

function intendedRoute() {
  return intendedMaintenanceRoute(route.query.next, router)
}

async function signIn() {
  if (busy.value || !username.value.trim() || !password.value) return
  busy.value = true
  try {
    const user = await session.signIn(username.value, password.value)
    const next = intendedRoute()
    await router.replace(user.mustChangePassword ? { name: 'maintenance-password', query: { next } } : next)
  } catch {
    // 请求层已反馈错误。
  } finally {
    password.value = ''
    busy.value = false
  }
}

async function changePassword() {
  if (busy.value) return
  confirmationError.value = ''
  if (newPassword.value !== confirmation.value) {
    confirmationError.value = '两次输入的新密码不同'
    return
  }
  busy.value = true
  try {
    await session.changePassword(oldPassword.value, newPassword.value)
    oldPassword.value = ''
    newPassword.value = ''
    confirmation.value = ''
  } catch {
    // 失败时保留输入；会话失效时仍跳到维护登录。
  } finally {
    if (!session.user) await router.replace({ name: 'maintenance-login', query: { next: intendedRoute() } })
    busy.value = false
  }
}

async function signOut() {
  if (busy.value) return
  busy.value = true
  try {
    await session.signOut()
  } catch {
    // 请求层已反馈错误。
  } finally {
    busy.value = false
    if (!session.user) await router.replace({ name: 'maintenance-login' })
  }
}

async function retryAccess() {
  await session.refreshAccess()
  if (!session.user) await router.replace({ name: 'maintenance-login', query: { next: intendedRoute() } })
}
</script>
