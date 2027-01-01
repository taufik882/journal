<script setup>
import { onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  resetUnauthorizedHandler,
  setUnauthorizedHandler,
} from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import NavBar from '@/components/common/NavBar.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

// Daftarkan handler 401 sinkron saat setup akar aplikasi agar aktif sebelum
// komponen anak di-mount dan menembak permintaan data awal.
setUnauthorizedHandler((pesan, statusCode) => {
  authStore.tanganiSesiKadaluarsa(pesan, statusCode)
})

onBeforeUnmount(() => {
  resetUnauthorizedHandler()
})

/**
 * Mengalihkan pengguna ke halaman login secara terpusat baik akibat logout
 * manual maupun respons 401 reaktif (L7). Memakai router.replace agar rute
 * yang sudah kehilangan sesi tidak tertinggal pada riwayat browser.
 */
watch(
  [() => authStore.isAuthenticated, () => authStore.sesiKadaluarsa],
  ([sudahLogin]) => {
    if (!sudahLogin && route.meta.butuhAuth && route.name !== 'login') {
      router.replace({ name: 'login' })
    }
  }
)
</script>

<template>
  <!-- Main Root Wrapper Terminal -->
  <div class="min-h-screen bg-[#0B1120] text-[#F8FAFC] font-sans selection:bg-[#6366F1]/30 selection:text-[#F8FAFC] antialiased">
    <NavBar v-if="route.meta.butuhAuth" />

    <!-- Router View dengan Transisi Halaman Halus -->
    <router-view v-slot="{ Component }">
      <transition name="page-fade" mode="out-in">
        <component :is="Component" />
      </transition>
    </router-view>
  </div>
</template>

<style>
/* Kustomisasi Scrollbar Tema Dark Financial */
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: #0B1120;
}

::-webkit-scrollbar-thumb {
  background: #1E293B;
  border-radius: 4px;
}

::-webkit-scrollbar-thumb:hover {
  background: #6366F1;
}

/* Transisi Perpindahan Halaman */
.page-fade-enter-active,
.page-fade-leave-active {
  transition: opacity 0.15s ease-in-out;
}

.page-fade-enter-from,
.page-fade-leave-to {
  opacity: 0;
}
</style>