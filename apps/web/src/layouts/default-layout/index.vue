<template>
  <div class="layout">
    <aside v-show="showMenu" class="layout__sidebar">
      <RouterLink class="layout__brand" to="/molds">
        <span class="layout__mark" aria-hidden="true">模</span>
        <span>模具管理平台</span>
      </RouterLink>
      <nav aria-label="业务导航">
        <div v-for="group in groups" :key="group.section" class="layout__group">
          <p>{{ group.section }}</p>
          <RouterLink v-for="item in group.items" :key="item.path" :to="item.path">{{ item.label }}</RouterLink>
        </div>
      </nav>
    </aside>
    <div class="layout__main">
      <header class="layout__header">
        <div class="layout__heading">
          <ElButton text :aria-expanded="showMenu" aria-label="切换导航" @click="showMenu = !showMenu">菜单</ElButton>
          <h1>{{ route.meta.title }}</h1>
        </div>
        <div class="layout__account">
          <span>{{ session.user?.displayName }}</span>
          <RouterLink to="/change-password">修改密码</RouterLink>
          <ElButton text @click="signOut">退出</ElButton>
        </div>
      </header>
      <main class="layout__view">
        <RouterView />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSession } from '@/stores/session'
import { visibleMenu } from './menu'

const route = useRoute()
const router = useRouter()
const session = useSession()
const narrow = () => window.matchMedia('(max-width: 760px)').matches
const showMenu = ref(!narrow())
const groups = computed(() => {
  const entries = visibleMenu(Boolean(session.user?.permissions.admin))
  return [...new Set(entries.map((entry) => entry.section))].map((section) => ({
    section, items: entries.filter((entry) => entry.section === section),
  }))
})
watch(() => route.path, () => { if (narrow()) showMenu.value = false })

async function signOut() {
  try {
    await session.signOut()
    await router.replace('/login')
  } catch {
    // The request layer reports the failure.
  }
}
</script>

<style lang="scss" scoped>
.layout {
  display: flex;
  height: 100dvh;

  &__sidebar {
    width: 224px;
    min-width: 224px;
    overflow: auto;
    background: white;
    border-right: 1px solid var(--edge);
  }

  &__brand {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 66px;
    padding: 0 20px;
    border-bottom: 1px solid var(--edge);
    color: var(--ink);
    font-weight: 700;
  }

  &__mark {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    color: white;
    background: var(--accent);
    border-radius: 5px;
  }

  &__group {
    margin: 18px 12px;

    p {
      margin: 0 10px 6px;
      color: var(--muted);
      font-size: 12px;
    }

    a {
      display: block;
      padding: 10px;
      border-left: 3px solid transparent;
      color: var(--ink);
    }

    a.router-link-active,
    a:hover {
      border-color: var(--accent);
      background: #eef3ff;
      color: var(--accent);
    }
  }

  &__main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  &__header,
  &__heading,
  &__account {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  &__header {
    min-height: 66px;
    justify-content: space-between;
    padding: 8px 20px;
    background: white;
    border-bottom: 1px solid var(--edge);
  }

  &__heading h1 {
    margin: 0;
    font-size: 18px;
  }

  &__account {
    font-size: 13px;
  }

  &__view {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  @media (max-width: 760px) {
    &__sidebar {
      position: fixed;
      inset: 66px auto 0 0;
      z-index: 10;
      width: min(240px, 82vw);
      box-shadow: 1px 8px 20px #17254d22;
    }

    &__header {
      padding: 8px;
      gap: 4px;
    }

    &__account span {
      display: none;
    }
  }
}
</style>
