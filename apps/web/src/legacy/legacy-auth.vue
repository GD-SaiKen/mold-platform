<template>
  <div v-if="!user" class="login-box">
    <h2>{{ title }}</h2>
    <input id="lu" v-model.trim="username" :placeholder="usernameHint" autocomplete="username">
    <input id="lp" v-model="password" type="password" placeholder="密码" autocomplete="current-password">
    <button class="btn full" @click="signIn">登 录</button>
    <div class="hint">{{ loginHint }}</div>
  </div>
  <div v-else class="login-box">
    <h2>首次登录 · 请修改密码</h2>
    <input id="op" v-model="oldPassword" type="password" placeholder="旧密码（初始密码 123456）">
    <input id="np1" v-model="newPassword" type="password" :placeholder="passwordHint">
    <input id="np2" v-model="repeatPassword" type="password" placeholder="再输入一遍新密码">
    <button class="btn full" @click="updatePassword">确认修改并进入</button>
    <button class="btn gray full" style="margin-top:8px" @click="signOut">退出登录</button>
    <div class="hint">修改后请牢记新密码，下次登录直接使用</div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { changePassword, login, logout, type DisplayUser } from './client'

const props = defineProps<{
  title: string
  usernameHint: string
  loginHint: string
  passwordHint: string
  user: DisplayUser | null
  onUser: (user: DisplayUser | null) => void
  onError: (error: unknown) => void
  toast: (message: string) => void
}>()

const username = ref('')
const password = ref('')
const oldPassword = ref('')
const newPassword = ref('')
const repeatPassword = ref('')
let pending = false

async function submit(action: () => Promise<void>) {
  if (pending) return
  pending = true
  try {
    await action()
  } catch (error) {
    props.onError(error)
  } finally {
    pending = false
  }
}

function signIn() {
  if (!username.value || !password.value) return props.toast('请输入姓名和密码')
  return submit(async () => props.onUser(await login(username.value, password.value)))
}

function updatePassword() {
  const user = props.user
  if (!user) return
  if (!oldPassword.value || !newPassword.value || !repeatPassword.value) return props.toast('请填写完整')
  if (newPassword.value !== repeatPassword.value) return props.toast('两次输入的新密码不一致')
  return submit(async () => {
    const next = await changePassword(user.username, oldPassword.value, newPassword.value)
    props.toast('密码修改成功')
    props.onUser(next)
  })
}

function signOut() {
  return submit(async () => {
    await logout()
    props.onUser(null)
  })
}
</script>
