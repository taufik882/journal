import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

const FALLBACK_UTAMA = '/saham/dashboard'

/**
 * Memvalidasi path tujuan pasca-login agar hanya menerima rute internal
 * (mencegah open-redirect ke domain luar maupun loop kembali ke /login).
 */
export function ambilRedirectAman(rawRedirect, fallback = FALLBACK_UTAMA) {
  const kandidat = Array.isArray(rawRedirect) ? rawRedirect[0] : rawRedirect
  if (typeof kandidat !== 'string') {
    return fallback
  }
  const bersih = kandidat.trim()
  if (
    !bersih.startsWith('/') ||
    bersih.startsWith('//') ||
    bersih.includes('\\') ||
    /^\/login(?:[/?#]|$)/.test(bersih)
  ) {
    return fallback
  }
  return bersih
}

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
  },
  {
    path: '/saham/input',
    name: 'saham-input',
    component: () => import('@/views/SahamInputView.vue'),
    meta: { butuhAuth: true },
  },
  {
    path: '/saham/dashboard',
    name: 'saham-dashboard',
    component: () => import('@/views/SahamDashboardView.vue'),
    meta: { butuhAuth: true },
  },
  {
    path: '/forex/input',
    name: 'forex-input',
    component: () => import('@/views/ForexInputView.vue'),
    meta: { butuhAuth: true },
  },
  {
    path: '/forex/dashboard',
    name: 'forex-dashboard',
    component: () => import('@/views/ForexDashboardView.vue'),
    meta: { butuhAuth: true },
  },
  {
    path: '/kripto/input',
    name: 'kripto-input',
    component: () => import('@/views/KriptoInputView.vue'),
    meta: { butuhAuth: true },
  },
  {
    path: '/kripto/dashboard',
    name: 'kripto-dashboard',
    component: () => import('@/views/KriptoDashboardView.vue'),
    meta: { butuhAuth: true },
  },
  {
    path: '/modal',
    name: 'modal-broker',
    component: () => import('@/views/ModalBrokerView.vue'),
    meta: { butuhAuth: true },
  },
  {
    path: '/',
    redirect: FALLBACK_UTAMA,
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    redirect: FALLBACK_UTAMA,
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

/**
 * Navigation guard global.
 * Setiap route dengan meta.butuhAuth akan dicek status loginnya
 * sebelum diizinkan masuk, sekaligus menyimpan rute tujuan awal
 * agar pengguna kembali ke halaman yang dimaksud setelah login.
 */
router.beforeEach((to) => {
  const authStore = useAuthStore()

  if (to.meta.butuhAuth && !authStore.isAuthenticated) {
    const perluSimpanTujuan =
      to.fullPath && to.fullPath !== '/' && to.fullPath !== FALLBACK_UTAMA
    return perluSimpanTujuan
      ? { name: 'login', query: { redirect: to.fullPath } }
      : { name: 'login' }
  }

  if (to.name === 'login' && authStore.isAuthenticated) {
    return ambilRedirectAman(to.query.redirect)
  }

  return true
})

export default router