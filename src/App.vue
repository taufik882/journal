<script setup>
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'
import NavBar from '@/components/common/NavBar.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

watch(
  () => authStore.isAuthenticated,
  (sudahLogin) => {
    if (!sudahLogin && route.meta.butuhAuth) {
      router.push({ name: 'login' })
    }
  }
)
</script>

<template>
  <NavBar v-if="route.meta.butuhAuth" />

  <!-- Main Root Wrapper Terminal -->
  <div class="min-h-screen bg-[#0B1120] text-[#F8FAFC] font-sans selection:bg-[#6366F1]/30 selection:text-[#F8FAFC] antialiased">
    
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