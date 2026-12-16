import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus, { ElMessage } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import '@/styles/main.scss'
import router from '@/router'
import { intendedRoute } from '@/router/access'
import { useSession } from '@/stores/session'
import { setFeedback } from '@/utils/feedback'
import { configureSessionExpiry } from '@/utils/request'
import App from './app.vue'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
setFeedback((type, message) => ElMessage({ type, message }))
configureSessionExpiry({
  generation: () => useSession(pinia).generation(),
  expireIfCurrent: generation => {
    if (!useSession(pinia).expireIfCurrent(generation)) return
    const current = router.currentRoute.value
    if (current.name !== 'login') {
      void router.replace({ name: 'login', query: { next: intendedRoute(current.fullPath) } })
    }
  },
})
app.use(router)
app.use(ElementPlus, { locale: zhCn })
app.mount('#app')
