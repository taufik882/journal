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
  <!-- Pembungkus utama aplikasi bergaya buku besar kertas hangat -->
  <div class="min-h-screen bg-canvas text-text font-sans selection:bg-accent-soft selection:text-accent antialiased">
    <NavBar v-if="route.meta.butuhAuth" />

    <!-- Router view dengan transisi perpindahan halaman halus -->
    <router-view v-slot="{ Component }">
      <transition name="page-fade" mode="out-in">
        <component :is="Component" />
      </transition>
    </router-view>
  </div>
</template>

<style>
/* Scrollbar tipis selaras dengan kanvas kertas hangat */
html {
  scrollbar-width: thin;
  scrollbar-color: var(--color-border-strong) var(--color-canvas);
}

::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: var(--color-canvas);
}

::-webkit-scrollbar-thumb {
  background: var(--color-border-strong);
  border-radius: var(--radius-control);
}

::-webkit-scrollbar-thumb:hover {
  background: var(--color-accent);
}

/* Transisi perpindahan halaman */
.page-fade-enter-active,
.page-fade-leave-active {
  transition: opacity 0.15s ease-in-out;
}

.page-fade-enter-from,
.page-fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .page-fade-enter-active,
  .page-fade-leave-active {
    transition: none;
  }
}
</style>