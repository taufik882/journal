<script setup>
import { ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

const isMobileMenuOpen = ref(false)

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
 * Menentukan apakah suatu grup menu (misalnya Saham) sedang aktif,
 * dicek dari nama route saat ini, dipakai untuk styling highlight menu.
 */
function grupSedangAktif(grup) {
  return route.name === grup.dashboard || route.name === grup.input
}

function handleLogout() {
  authStore.logout()
  router.push({ name: 'login' })
}

function toggleMobileMenu() {
  isMobileMenuOpen.value = !isMobileMenuOpen.value
}
</script>

<template>
  <nav class="bg-[#172033] border-b border-[#1E293B] sticky top-0 z-50 shadow-lg">
    <div class="max-w-7xl mx-auto px-4 sm:px-6">
      <div class="flex items-center justify-between h-16">
        
        <!-- Logo dan Branding Terminal -->
        <div class="flex items-center gap-8">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-[#6366F1] flex items-center justify-center text-white font-bold text-sm shadow-md shadow-[#6366F1]/30">
              JT
            </div>
            <div>
              <span class="font-bold text-sm tracking-tight text-[#F8FAFC] block leading-none">Jurnal Trading</span>
              <span class="text-[10px] font-mono text-[#06B6D4] leading-none">TERMINAL v2.0</span>
            </div>
          </div>

          <!-- Navigasi Desktop (Pill-Grouped Style) -->
          <div class="hidden md:flex items-center gap-2">
            <div 
              v-for="grup in menuUtama" 
              :key="grup.label" 
              class="flex items-center bg-[#0B1120] border rounded-lg p-1 transition-colors"
              :class="grupSedangAktif(grup) ? 'border-[#6366F1]/50 bg-[#0B1120]' : 'border-[#1E293B]'"
            >
              <span class="px-2.5 py-1 text-xs font-bold uppercase tracking-wider font-mono border-r border-[#1E293B] mr-1"
                :class="grupSedangAktif(grup) ? 'text-[#6366F1]' : 'text-[#94A3B8]/60'"
              >
                {{ grup.label }}
              </span>

              <RouterLink
                :to="{ name: grup.dashboard }"
                class="px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-150"
                :class="route.name === grup.dashboard ? 'bg-[#6366F1] text-white shadow-sm' : 'text-[#94A3B8] hover:text-[#F8FAFC]'"
              >
                Dashboard
              </RouterLink>

              <RouterLink
                :to="{ name: grup.input }"
                class="px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-150"
                :class="route.name === grup.input ? 'bg-[#6366F1] text-white shadow-sm' : 'text-[#94A3B8] hover:text-[#F8FAFC]'"
              >
                Input
              </RouterLink>
            </div>
          </div>
        </div>

        <!-- Tombol Aksi Desktop -->
        <div class="hidden md:flex items-center gap-4">
          <button
            @click="handleLogout"
            class="px-3 py-1.5 text-xs font-semibold text-[#EF4444] hover:bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg transition-all duration-150 flex items-center gap-1.5"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span>Keluar</span>
          </button>
        </div>

        <!-- Tombol Toggle Mobile Menu -->
        <div class="flex md:hidden">
          <button
            @click="toggleMobileMenu"
            type="button"
            class="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] focus:outline-none"
            aria-label="Toggle Navigation Menu"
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
    <div v-if="isMobileMenuOpen" class="md:hidden border-t border-[#1E293B] bg-[#0B1120] px-4 pt-3 pb-6 space-y-4">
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

      <div class="pt-2 border-t border-[#1E293B]">
        <button
          @click="handleLogout"
          class="w-full py-2.5 text-xs font-semibold text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg flex items-center justify-center gap-2"
        >
          <span>Keluar dari Sistem</span>
        </button>
      </div>
    </div>
  </nav>
</template>