import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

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
    redirect: '/saham/dashboard',
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

/**
 * Navigation guard global.
 * Setiap route dengan meta.butuhAuth akan dicek status loginnya
 * sebelum diizinkan masuk, mencegah akses langsung lewat URL
 * tanpa melalui halaman login terlebih dahulu.
 */
router.beforeEach((to) => {
  const authStore = useAuthStore()

  if (to.meta.butuhAuth && !authStore.isAuthenticated) {
    return { name: 'login' }
  }

  if (to.name === 'login' && authStore.isAuthenticated) {
    return { name: 'saham-dashboard' }
  }

  return true
})

export default router