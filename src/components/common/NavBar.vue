<script setup>
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

const route = useRoute()
const authStore = useAuthStore()

const isMobileMenuOpen = ref(false)
const sedangLogout = ref(false)

const menuUtama = [
  {
    label: 'Saham',
    dashboard: 'saham-dashboard',
    input: 'saham-input',
  },
  {
    label: 'Forex',
    dashboard: 'forex-dashboard',
    input: 'forex-input',
  },
  {
    label: 'Kripto',
    dashboard: 'kripto-dashboard',
    input: 'kripto-input',
  },
]

/**
 * Menentukan apakah suatu grup menu (misalnya Saham) sedang aktif
 * berdasarkan nama route saat ini untuk penanda visual navigasi.
 */
function grupSedangAktif(grup) {
  return route.name === grup.dashboard || route.name === grup.input
}

/**
 * Menjalankan logout async tanpa navigasi manual di NavBar.
 * Pengalihan ke halaman login ditangani terpusat oleh watcher di App.vue
 * ketika authStore.isAuthenticated berubah menjadi false.
 */
async function handleLogout() {
  if (sedangLogout.value) {
    return
  }
  sedangLogout.value = true

  try {
    await authStore.logout()
  } catch {
    // Pastikan sesi lokal tetap dibersihkan bila logout server melempar error
    authStore.hapusSesiLokal()
  } finally {
    sedangLogout.value = false
  }
}

function toggleMobileMenu() {
  isMobileMenuOpen.value = !isMobileMenuOpen.value
}

// Tutup drawer mobile secara otomatis setiap kali rute berpindah
watch(
  () => route.fullPath,
  () => {
    isMobileMenuOpen.value = false
  }
)
</script>

<template>
  <nav class="bg-[#172033] border-b border-[#1E293B] sticky top-0 z-50 shadow-lg">
    <div class="max-w-7xl mx-auto px-4 sm:px-6">
      <div class="flex items-center justify-between gap-4 h-16">
        <!-- Logo dan Navigasi Desktop -->
        <div class="flex items-center gap-4 xl:gap-6 min-w-0">
          <div class="flex items-center gap-2.5 shrink-0">
            <div class="w-8 h-8 rounded-lg bg-[#6366F1] flex items-center justify-center text-white font-bold text-sm shadow-md shadow-[#6366F1]/30">
              JT
            </div>
            <div>
              <span class="font-bold text-sm tracking-tight text-[#F8FAFC] block leading-none whitespace-nowrap">
                Jurnal Trading
              </span>
              <span class="text-[10px] font-mono text-[#06B6D4] leading-none whitespace-nowrap">
                TERMINAL v2.0
              </span>
            </div>
          </div>

          <!-- Navigasi Desktop (breakpoint lg agar tidak penuh di lebar tablet portrait) -->
          <div class="hidden lg:flex items-center gap-1.5 xl:gap-2">
            <div
              v-for="grup in menuUtama"
              :key="grup.label"
              class="flex items-center bg-[#0B1120] border rounded-lg p-1 transition-colors shrink-0"
              :class="grupSedangAktif(grup) ? 'border-[#6366F1]/50' : 'border-[#1E293B]'"
            >
              <span
                class="px-2 py-1 text-xs font-bold uppercase tracking-wider font-mono border-r border-[#1E293B] mr-1 whitespace-nowrap"
                :class="grupSedangAktif(grup) ? 'text-[#6366F1]' : 'text-[#94A3B8]/60'"
              >
                {{ grup.label }}
              </span>

              <RouterLink
                :to="{ name: grup.dashboard }"
                class="px-2 py-1 text-xs font-semibold rounded-md transition-all duration-150 whitespace-nowrap"
                :class="route.name === grup.dashboard ? 'bg-[#6366F1] text-white shadow-sm' : 'text-[#94A3B8] hover:text-[#F8FAFC]'"
              >
                Dashboard
              </RouterLink>

              <RouterLink
                :to="{ name: grup.input }"
                class="px-2 py-1 text-xs font-semibold rounded-md transition-all duration-150 whitespace-nowrap"
                :class="route.name === grup.input ? 'bg-[#6366F1] text-white shadow-sm' : 'text-[#94A3B8] hover:text-[#F8FAFC]'"
              >
                Input
              </RouterLink>
            </div>

            <RouterLink
              :to="{ name: 'modal-broker' }"
              class="px-3 h-[34px] inline-flex items-center text-xs font-bold uppercase tracking-wider font-mono rounded-lg border transition-colors whitespace-nowrap shrink-0"
              :class="route.name === 'modal-broker'
                ? 'bg-[#6366F1] text-white border-[#6366F1]'
                : 'bg-[#0B1120] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC] hover:border-[#6366F1]/50'"
            >
              Modal
            </RouterLink>
          </div>
        </div>

        <!-- Tombol Aksi Desktop -->
        <div class="hidden lg:flex items-center gap-4 shrink-0">
          <button
            type="button"
            :disabled="sedangLogout"
            @click="handleLogout"
            class="px-3 py-1.5 text-xs font-semibold text-[#EF4444] hover:bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg transition-all duration-150 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span>{{ sedangLogout ? 'Keluar...' : 'Keluar' }}</span>
          </button>
        </div>

        <!-- Tombol Toggle Mobile Menu -->
        <div class="flex lg:hidden shrink-0">
          <button
            type="button"
            @click="toggleMobileMenu"
            :aria-expanded="isMobileMenuOpen"
            aria-controls="mobile-nav-drawer"
            aria-label="Toggle Navigation Menu"
            class="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#6366F1]"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path v-if="!isMobileMenuOpen" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
              <path v-else stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>

    <!-- Panel Drawer Mobile Menu -->
    <div
      v-if="isMobileMenuOpen"
      id="mobile-nav-drawer"
      class="lg:hidden border-t border-[#1E293B] bg-[#0B1120] px-4 pt-3 pb-6 space-y-4"
    >
      <div v-for="grup in menuUtama" :key="grup.label" class="space-y-1.5">
        <div class="text-[10px] font-mono font-bold uppercase tracking-widest text-[#6366F1] px-1">
          {{ grup.label }}
        </div>
        <div class="grid grid-cols-2 gap-2">
          <RouterLink
            :to="{ name: grup.dashboard }"
            @click="isMobileMenuOpen = false"
            class="px-3 py-2 text-xs font-semibold rounded-lg text-center border transition"
            :class="route.name === grup.dashboard ? 'bg-[#6366F1] text-white border-[#6366F1]' : 'bg-[#172033] text-[#94A3B8] border-[#1E293B]'"
          >
            Dashboard
          </RouterLink>
          <RouterLink
            :to="{ name: grup.input }"
            @click="isMobileMenuOpen = false"
            class="px-3 py-2 text-xs font-semibold rounded-lg text-center border transition"
            :class="route.name === grup.input ? 'bg-[#6366F1] text-white border-[#6366F1]' : 'bg-[#172033] text-[#94A3B8] border-[#1E293B]'"
          >
            Input
          </RouterLink>
        </div>
      </div>

      <div class="space-y-1.5">
        <div class="text-[10px] font-mono font-bold uppercase tracking-widest text-[#6366F1] px-1">
          Akun & Modal
        </div>
        <RouterLink
          :to="{ name: 'modal-broker' }"
          @click="isMobileMenuOpen = false"
          class="block w-full px-3 py-2 text-xs font-semibold rounded-lg text-center border transition"
          :class="route.name === 'modal-broker' ? 'bg-[#6366F1] text-white border-[#6366F1]' : 'bg-[#172033] text-[#94A3B8] border-[#1E293B]'"
        >
          Modal Broker
        </RouterLink>
      </div>

      <div class="pt-2 border-t border-[#1E293B]">
        <button
          type="button"
          :disabled="sedangLogout"
          @click="handleLogout"
          class="w-full py-2.5 text-xs font-semibold text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span>{{ sedangLogout ? 'Keluar...' : 'Keluar dari Sistem' }}</span>
        </button>
      </div>
    </div>
  </nav>
</template>