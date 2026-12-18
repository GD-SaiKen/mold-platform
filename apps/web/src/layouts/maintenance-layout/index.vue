<template>
  <div class="maintenance-layout">
    <header class="maintenance-layout__header">
      <strong>生产模具维护平台</strong>
      <div class="maintenance-layout__account">
        <span>{{ session.user?.name }}</span>
        <ElButton :loading="signingOut" @click="signOut">退出登录</ElButton>
      </div>
    </header>

    <nav v-if="session.site" aria-label="维护平台" class="maintenance-layout__nav">
      <RouterLink v-for="item in maintenanceMenu" :key="item.name" :to="{ name: item.name }">
        {{ item.label }}
        <span v-if="item.name === 'maintenance-todos' && todoTotal !== null" aria-label="待办数量">{{ todoTotal }}</span>
      </RouterLink>
    </nav>

    <main class="maintenance-layout__view">
      <div class="maintenance-layout__context">
        <h1>{{ route.meta.title }}</h1>
        <p v-if="session.accessChecking" role="status">正在核对厂区权限…</p>
        <div v-else-if="session.accessError" role="alert">
          <p>{{ session.accessError }}</p>
          <ElButton @click="session.refreshAccess()">重试</ElButton>
        </div>
        <template v-else>
          <div class="maintenance-layout__sites" role="group" aria-label="选择厂区">
            <span>厂区</span>
            <ElButton v-for="site in session.availableSites" :key="site"
                      :type="session.site === site ? 'primary' : 'default'"
                      :aria-pressed="session.site === site" @click="chooseSite(site)">
              {{ site }}
            </ElButton>
          </div>
          <p v-if="session.summaryLoading" role="status">正在加载厂区汇总…</p>
          <div v-else-if="session.summaryError" role="alert">
            <p>{{ session.summaryError }}</p>
            <ElButton @click="session.retrySummary()">重试</ElButton>
          </div>
          <section v-else-if="session.summary" aria-label="当前厂区汇总" class="maintenance-layout__summary">
            <h2>{{ session.summary.site }}</h2>
            <span>工单 {{ session.summary.totals.orders }} 张</span>
            <span>缺模号 {{ session.summary.missingMoldCount }} 张</span>
          </section>
        </template>
      </div>
      <p v-if="linkedSite && !session.availableSites.includes(linkedSite) && !session.accessChecking" role="alert">
        无权访问链接中的厂区，请选择可用厂区。
      </p>
      <div v-if="session.site && (!linkedSite || linkedSite === session.site)" class="maintenance-layout__content">
        <RouterView :key="session.site" />
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { intendedMaintenanceRoute } from '@/router/maintenance'
import { useMaintenanceSession } from '@/stores/maintenance-session'
import { useMaintenanceWorkApi } from '@/api/maintenance-work'

import { maintenanceMenu } from './menu'

const session = useMaintenanceSession()
const route = useRoute()
const router = useRouter()
const signingOut = ref(false)
const todoTotal = ref<number | null>(null)
const work = useMaintenanceWorkApi()
let todoSequence = 0
watch(() => [session.site, route.fullPath, session.summary] as const, async () => {
  const sequence = ++todoSequence
  todoTotal.value = null
  if (!session.site) return
  try {
    const result = await work.listWork('todos', { site: session.site, page: 1, pageSize: 1 })
    if (sequence === todoSequence) todoTotal.value = result.total
  } catch { /* 会话失效由共享客户端处理，旧厂角标不回填。 */ }
}, { immediate: true })
let siteSelectionIntent = 0
let pendingSiteNavigation: number | undefined

const linkedSite = computed(() => ['maintenance-repairs', 'maintenance-todos', 'maintenance-plans', 'maintenance-molds'].includes(String(route.name)) && typeof route.query.site === 'string'
  ? route.query.site : '')

function restoreLinkedSite() {
  if (!linkedSite.value) session.restoreSite()
  else if (session.site !== linkedSite.value && session.availableSites.includes(linkedSite.value)) {
    void session.selectSite(linkedSite.value)
  }
}

onMounted(restoreLinkedSite)
watch(linkedSite, restoreLinkedSite)

watch(() => session.user, user => {
  const next = intendedMaintenanceRoute(route.fullPath, router)
  if (!user && !signingOut.value) void router.replace({ name: 'maintenance-login', query: { next } })
  if (user?.mustChangePassword) void router.replace({ name: 'maintenance-password', query: { next } })
})

async function chooseSite(site: string) {
  const intent = ++siteSelectionIntent
  if (['maintenance-repairs', 'maintenance-todos', 'maintenance-plans', 'maintenance-molds'].includes(String(route.name)) && (linkedSite.value || route.query.id || route.query.page || route.query.moldKey) &&
      (linkedSite.value || session.site) && (linkedSite.value || session.site) !== site) {
    pendingSiteNavigation = intent
    try {
      const result = await router.replace({ query: { ...route.query, site: undefined, id: undefined, page: undefined, moldKey: undefined } })
      if (result || intent !== siteSelectionIntent) return
    } finally {
      if (pendingSiteNavigation === intent) pendingSiteNavigation = undefined
    }
  } else if (pendingSiteNavigation !== undefined) {
    // 点回当前厂区时，用当前位置取消仍在等待的旧导航，保留页码和详情。
    void router.replace(route.fullPath)
  }
  if (session.site !== site) void session.selectSite(site)
}

async function signOut() {
  signingOut.value = true
  try {
    await session.signOut()
  } catch {
    // 全局请求提示保留服务端结果，用户可再次退出。
  } finally {
    signingOut.value = false
    if (!session.user) await router.replace({ name: 'maintenance-login' })
  }
}
</script>

<style lang="scss" scoped>
.maintenance-layout {
  display: flex;
  flex-direction: column;
  height: 100dvh;

  &__header,
  &__account,
  &__nav,
  &__sites,
  &__summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  &__header,
  &__nav {
    flex: none;
    padding: 12px clamp(16px, 3vw, 32px);
    border-bottom: 1px solid var(--edge);
    background: white;
  }

  &__header {
    justify-content: space-between;
  }

  &__account {
    font-size: 14px;
  }

  &__nav a {
    padding: 8px 12px;
    border-radius: 4px;

    &.router-link-exact-active {
      background: #edf2fd;
      font-weight: 600;
    }
  }

  &__view {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  &__context {
    flex: none;
    padding: 16px clamp(16px, 3vw, 32px);

    h1 {
      margin: 0 0 12px;
      font-size: clamp(20px, 3vw, 26px);
    }
  }

  &__sites {
    .el-button {
      min-height: 40px;
      margin-left: 0;
    }
  }

  &__summary {
    margin-top: 12px;
    padding: 10px 14px;
    border: 1px solid var(--edge);
    border-radius: 6px;
    background: white;

    h2 {
      margin: 0;
      font-size: 16px;
    }
  }

  &__content {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
}
</style>
