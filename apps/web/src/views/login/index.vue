<template>
  <main class="auth-screen">
    <section class="auth-card">
      <h1>模具进度与维修平台</h1>
      <ElAlert v-if="route.query.connection" title="暂时无法连接平台，请稍后重试。" type="warning" :closable="false" />
      <ElForm label-position="top" @submit.prevent="submit">
        <ElFormItem label="用户名" for="login-username">
          <ElInput id="login-username" v-model="username" autocomplete="username" required />
        </ElFormItem>
        <ElFormItem label="密码" for="login-password">
          <ElInput id="login-password" v-model="password" type="password" autocomplete="current-password" required show-password />
        </ElFormItem>
        <ElButton type="primary" native-type="submit" :loading="loading">登录</ElButton>
      </ElForm>
    </section>
  </main>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { intendedRoute } from '@/router/access'
import { useSession } from '@/stores/session'

const username = ref('')
const password = ref('')
const loading = ref(false)
const route = useRoute()
const router = useRouter()
const session = useSession()

async function submit() {
  if (loading.value || !username.value.trim() || !password.value) return
  loading.value = true
  try {
    const user = await session.signIn(username.value, password.value)
    const next = intendedRoute(route.query.next)
    await router.replace(user.mustChangePassword ? { name: 'change-password', query: { next } } : next)
  } catch {
    password.value = ''
  } finally {
    loading.value = false
  }
}
</script>
