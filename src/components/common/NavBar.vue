<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

const route = useRoute()
const authStore = useAuthStore()

const isMobileMenuOpen = ref(false)
const sedangLogout = ref(false)

// Urutan menu diselaraskan dengan Panduan Desain: Saham, Kripto, Forex (diikuti Modal)
const menuUtama = [
  {
    label: 'Saham',
    dashboard: 'saham-dashboard',
    input: 'saham-input',
  },
  {
    label: 'Kripto',
    dashboard: 'kripto-dashboard',
    input: 'kripto-input',
  },
  {
    label: 'Forex',
    dashboard: 'forex-dashboard',
    input: 'forex-input',
  },
]

/**
 * Menentukan apakah suatu grup menu (misalnya Saham) sedang aktif
 * berdasarkan nama route saat ini untuk penanda visual navigasi.
 */
function grupSedangAktif(grup) {
  return route.name === grup.dashboard || route.name === grup.input
}

const grupAktif = computed(() =>
  menuUtama.find((grup) => grupSedangAktif(grup)) || null
)

// Penanda kontekstual lokal saat rute input membawa query ?edit=<id>
const indikatorModeForm = computed(() => {
  if (!grupAktif.value || route.name !== grupAktif.value.input) {
    return ''
  }

  const editParam = Array.isArray(route.query.edit)
    ? route.query.edit[0]
    : route.query.edit

  if (typeof editParam !== 'string' || editParam.trim() === '') {
    return ''
  }

  const aksiParam = Array.isArray(route.query.aksi)
    ? route.query.aksi[0]
    : route.query.aksi

  return aksiParam === 'tutup' ? 'Mode: Tutup Posisi' : 'Mode: Edit Transaksi'
})

// Ringkasan lokasi halaman aktif pada header ringkas layar kecil
const labelAktifMobile = computed(() => {
  if (grupAktif.value) {
    if (route.name === grupAktif.value.input) {
      if (indikatorModeForm.value === 'Mode: Tutup Posisi') {
        return `${grupAktif.value.label} / Tutup Posisi`
      }
      if (indikatorModeForm.value === 'Mode: Edit Transaksi') {
        return `${grupAktif.value.label} / Edit Transaksi`
      }
      return `${grupAktif.value.label} / Input Transaksi`
    }
    return `${grupAktif.value.label} / Dashboard`
  }

  if (route.name === 'modal-broker') {
    return 'Modal Broker'
  }

  return ''
})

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

function handleKeydown(event) {
  if (event.key === 'Escape' && isMobileMenuOpen.value) {
    isMobileMenuOpen.value = false
  }
}

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', handleKeydown)
  }
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('keydown', handleKeydown)
  }
})

// Tutup drawer mobile secara otomatis setiap kali rute berpindah
watch(
  () => route.fullPath,
  () => {
    isMobileMenuOpen.value = false
  }
)
</script>

<template>
  <header class="sticky top-0 z-[60] bg-surface border-b border-border">
    <nav aria-label="Navigasi utama">
      <!-- Baris utama navigasi -->
      <div class="max-w-[1360px] mx-auto px-4 lg:px-6">
        <div class="flex items-center justify-between gap-4 h-14">
          <div class="flex items-center gap-6 lg:gap-8 min-w-0 h-full">
            <!-- Identitas merek (emblem selaras dengan public/favicon.svg) -->
            <RouterLink
              :to="{ name: 'saham-dashboard' }"
              class="flex items-center gap-2.5 shrink-0 min-w-0 rounded-control py-1"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 32 32"
                class="w-7 h-7 shrink-0"
                aria-hidden="true"
              >
                <rect x="1" y="1" width="30" height="30" rx="4" fill="#FCFBF8" stroke="#D4CEC2" stroke-width="1.5" />
                <line x1="9" y1="6.5" x2="9" y2="25.5" stroke="#1B4366" stroke-width="2" stroke-linecap="square" />
                <line x1="13" y1="10.5" x2="24" y2="10.5" stroke="#1B4366" stroke-width="2" stroke-linecap="square" />
                <line x1="13" y1="16" x2="21" y2="16" stroke="#1B4366" stroke-width="2" stroke-linecap="square" />
                <line x1="13" y1="21.5" x2="24" y2="21.5" stroke="#146C43" stroke-width="2" stroke-linecap="square" />
              </svg>

              <div class="min-w-0">
                <span class="block text-sm font-semibold tracking-[-0.01em] text-text leading-tight whitespace-nowrap">
                  Jurnal Trading
                </span>
                <span
                  v-if="labelAktifMobile"
                  class="block lg:hidden text-[11px] text-text-muted leading-tight truncate"
                >
                  {{ labelAktifMobile }}
                </span>
              </div>
            </RouterLink>

            <!-- Daftar menu utama desktop (breakpoint lg agar lega di tablet portrait) -->
            <div class="hidden lg:flex items-center gap-1 h-full">
              <RouterLink
                v-for="grup in menuUtama"
                :key="grup.label"
                :to="{ name: grup.dashboard }"
                :aria-current="grupSedangAktif(grup) ? 'true' : undefined"
                class="h-full inline-flex items-center px-3.5 text-[0.8125rem] whitespace-nowrap border-b-2 -mb-px transition-colors duration-150"
                :class="grupSedangAktif(grup)
                  ? 'border-accent text-accent font-semibold'
                  : 'border-transparent text-text-muted hover:text-text font-medium'"
              >
                {{ grup.label }}
              </RouterLink>

              <RouterLink
                :to="{ name: 'modal-broker' }"
                :aria-current="route.name === 'modal-broker' ? 'page' : undefined"
                class="h-full inline-flex items-center px-3.5 text-[0.8125rem] whitespace-nowrap border-b-2 -mb-px transition-colors duration-150"
                :class="route.name === 'modal-broker'
                  ? 'border-accent text-accent font-semibold'
                  : 'border-transparent text-text-muted hover:text-text font-medium'"
              >
                Modal
              </RouterLink>
            </div>
          </div>

          <!-- Tombol keluar desktop -->
          <div class="hidden lg:flex items-center shrink-0">
            <button
              type="button"
              :disabled="sedangLogout"
              @click="handleLogout"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 text-[0.8125rem] font-medium text-text-muted hover:text-loss hover:bg-loss-soft rounded-control transition-colors duration-150 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                class="w-4 h-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>{{ sedangLogout ? 'Keluar...' : 'Keluar' }}</span>
            </button>
          </div>

          <!-- Tombol buka/tutup drawer mobile -->
          <div class="flex lg:hidden shrink-0">
            <button
              type="button"
              @click="toggleMobileMenu"
              :aria-expanded="isMobileMenuOpen ? 'true' : 'false'"
              aria-controls="mobile-nav-drawer"
              :aria-label="isMobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'"
              class="w-9 h-9 inline-flex items-center justify-center rounded-control text-text-muted hover:text-text hover:bg-surface-subtle transition-colors duration-150 cursor-pointer"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                class="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path v-if="!isMobileMenuOpen" d="M4 6h16M4 12h16M4 18h16" />
                <path v-else d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Sub-navigasi kontekstual desktop untuk instrumen aktif -->
      <div
        v-if="grupAktif"
        class="hidden lg:block bg-row-zebra border-t border-border"
      >
        <div class="max-w-[1360px] mx-auto px-4 lg:px-6 h-10 flex items-center justify-between gap-4">
          <div class="flex items-center gap-4 h-full">
            <span class="ledger-label pr-3 border-r border-border whitespace-nowrap">
              {{ grupAktif.label }}
            </span>

            <RouterLink
              :to="{ name: grupAktif.dashboard }"
              :aria-current="route.name === grupAktif.dashboard ? 'page' : undefined"
              class="h-full inline-flex items-center px-1 text-xs whitespace-nowrap border-b-2 -mb-px transition-colors duration-150"
              :class="route.name === grupAktif.dashboard
                ? 'border-accent text-accent font-semibold'
                : 'border-transparent text-text-muted hover:text-text font-medium'"
            >
              Dashboard
            </RouterLink>

            <RouterLink
              :to="{ name: grupAktif.input }"
              :aria-current="route.name === grupAktif.input ? 'page' : undefined"
              class="h-full inline-flex items-center px-1 text-xs whitespace-nowrap border-b-2 -mb-px transition-colors duration-150"
              :class="route.name === grupAktif.input
                ? 'border-accent text-accent font-semibold'
                : 'border-transparent text-text-muted hover:text-text font-medium'"
            >
              Input Transaksi
            </RouterLink>
          </div>

          <div
            v-if="indikatorModeForm"
            class="border-l-2 border-warning pl-2.5 text-xs font-semibold text-warning whitespace-nowrap"
          >
            {{ indikatorModeForm }}
          </div>
        </div>
      </div>

      <!-- Panel drawer navigasi mobile -->
      <div
        v-if="isMobileMenuOpen"
        id="mobile-nav-drawer"
        class="lg:hidden border-t border-border bg-surface px-4 py-4 divide-y divide-border"
      >
        <div
          v-for="grup in menuUtama"
          :key="grup.label"
          class="py-3 first:pt-0 space-y-2"
        >
          <div class="ledger-label">
            {{ grup.label }}
          </div>
          <div class="grid grid-cols-2 gap-2">
            <RouterLink
              :to="{ name: grup.dashboard }"
              :aria-current="route.name === grup.dashboard ? 'page' : undefined"
              @click="isMobileMenuOpen = false"
              class="px-3 py-2 text-xs font-semibold rounded-control text-center border transition-colors duration-150"
              :class="route.name === grup.dashboard
                ? 'bg-accent text-surface border-accent'
                : 'bg-surface-subtle text-text border-border hover:bg-surface-hover'"
            >
              Dashboard
            </RouterLink>
            <RouterLink
              :to="{ name: grup.input }"
              :aria-current="route.name === grup.input ? 'page' : undefined"
              @click="isMobileMenuOpen = false"
              class="px-3 py-2 text-xs font-semibold rounded-control text-center border transition-colors duration-150"
              :class="route.name === grup.input
                ? 'bg-accent text-surface border-accent'
                : 'bg-surface-subtle text-text border-border hover:bg-surface-hover'"
            >
              Input Transaksi
            </RouterLink>
          </div>
        </div>

        <div class="py-3 space-y-2">
          <div class="ledger-label">
            Kas &amp; Modal
          </div>
          <RouterLink
            :to="{ name: 'modal-broker' }"
            :aria-current="route.name === 'modal-broker' ? 'page' : undefined"
            @click="isMobileMenuOpen = false"
            class="block w-full px-3 py-2 text-xs font-semibold rounded-control text-center border transition-colors duration-150"
            :class="route.name === 'modal-broker'
              ? 'bg-accent text-surface border-accent'
              : 'bg-surface-subtle text-text border-border hover:bg-surface-hover'"
          >
            Modal Broker
          </RouterLink>
        </div>

        <div class="pt-3">
          <button
            type="button"
            :disabled="sedangLogout"
            @click="handleLogout"
            class="ledger-btn ledger-btn-secondary w-full text-loss hover:bg-loss-soft disabled:opacity-50"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="w-4 h-4 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>{{ sedangLogout ? 'Keluar...' : 'Keluar' }}</span>
          </button>
        </div>
      </div>
    </nav>
  </header>
</template>