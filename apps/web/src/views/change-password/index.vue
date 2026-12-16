<template>
  <main class="auth-screen">
    <section class="auth-card">
      <h1>修改密码</h1>
      <p v-if="session.user?.mustChangePassword">请先设置新密码，再重新登录。</p>
      <ElForm label-position="top" @submit.prevent="submit">
        <ElFormItem label="当前密码" for="old-password">
          <ElInput id="old-password" v-model="oldPassword" type="password" autocomplete="current-password" required />
        </ElFormItem>
        <ElFormItem label="新密码" for="new-password">
          <ElInput id="new-password" v-model="newPassword" type="password" autocomplete="new-password" minlength="8" required />
        </ElFormItem>
        <ElFormItem label="确认新密码" for="confirm-password" :error="error">
          <ElInput id="confirm-password" v-model="confirmation" type="password" autocomplete="new-password" required />
        </ElFormItem>
        <ElButton type="primary" native-type="submit" :loading="loading">保存</ElButton>
        <ElButton v-if="session.user?.mustChangePassword" @click="leave">退出</ElButton>
        <RouterLink v-else to="/molds" class="back-link">返回</RouterLink>
      </ElForm>
    </section>
  </main>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { intendedRoute } from '@/router/access'
import { useSession } from '@/stores/session'
import { RequestError } from '@/utils/request'

const session = useSession()
const route = useRoute()
const router = useRouter()
const oldPassword = ref('')
const newPassword = ref('')
const confirmation = ref('')
const error = ref('')
const loading = ref(false)

async function submit() {
  if (loading.value) return
  error.value = ''
  if (newPassword.value !== confirmation.value) {
    error.value = '两次输入的新密码不同'
    return
  }
  loading.value = true
  try {
    await session.changePassword(oldPassword.value, newPassword.value)
    await router.replace({ name: 'login', query: { next: intendedRoute(route.query.next) } })
  } catch (error) {
    if (error instanceof RequestError && error.status === 401 && !session.user) {
      await router.replace({ name: 'login', query: { next: intendedRoute(route.query.next) } })
    }
  } finally {
    loading.value = false
  }
}

async function leave() {
  try {
    await session.signOut()
    await router.replace('/login')
  } catch {
    // Request feedback supplies the server message.
  }
}
</script>

<style lang="scss" scoped>
.back-link {
  margin-left: 12px;
}
</style>
