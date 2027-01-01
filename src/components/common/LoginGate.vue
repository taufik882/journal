<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ambilRedirectAman } from '@/router'
import { useAuthStore } from '@/stores/authStore'

const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()

const password = ref('')

const pesanSesiKadaluarsa = computed(() =>
  authStore.sesiKadaluarsa
    ? authStore.error || 'Sesi Anda telah berakhir, silakan masuk kembali.'
    : ''
)

function handleInputPassword() {
  // Pertahankan banner sesi kedaluwarsa saat pengguna mengetik ulang agar konteks 401 tetap terbaca
  if (!authStore.sesiKadaluarsa && authStore.error) {
    authStore.bersihkanError()
  }
}

async function handleSubmit() {
  if (authStore.isLoading) {
    return
  }

  const passwordKirim = password.value
  const berhasil = await authStore.login(passwordKirim)
  password.value = ''

  if (berhasil) {
    const tujuan = ambilRedirectAman(route.query.redirect)
    router.replace(tujuan)
  }
}
</script>

<template>
  <div class="min-h-screen flex items-center justify-center bg-[#0B1120] p-4 text-[#F8FAFC]">
    <div class="w-full max-w-md bg-[#172033] border border-[#1E293B] rounded-xl shadow-lg overflow-hidden">
      <div class="h-1 bg-[#06B6D4]"></div>

      <form @submit.prevent="handleSubmit" class="p-8 space-y-6">
        <div class="space-y-2 text-center">
          <div class="inline-flex items-center justify-center w-12 h-12 rounded-lg bg-[#6366F1]/10 border border-[#6366F1]/20 text-[#6366F1] mb-2">
            <svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h1 class="text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Terminal Trading
          </h1>
          <p class="text-xs text-[#94A3B8]">
            Autentikasi kredensial untuk mengakses jurnal dan analitik portofolio
          </p>
        </div>

        <div
          v-if="pesanSesiKadaluarsa"
          role="status"
          class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg text-xs text-[#F59E0B] flex items-start gap-2"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
          <span>{{ pesanSesiKadaluarsa }}</span>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label for="password" class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Kunci Akses (Password)
            </label>
            <span class="text-[10px] font-mono text-[#06B6D4] flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-[#06B6D4]"></span>
              SESI HTTPS
            </span>
          </div>

          <input
            id="password"
            v-model="password"
            type="password"
            autocomplete="current-password"
            required
            autofocus
            placeholder="Masukkan kunci akses Anda"
            @input="handleInputPassword"
            class="w-full bg-[#0B1120] border border-[#1E293B] rounded-lg px-4 py-2.5 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/30 font-mono focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
          />
        </div>

        <div
          v-if="!authStore.sesiKadaluarsa && authStore.error"
          role="alert"
          class="p-3 bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg text-xs text-[#EF4444] flex items-center gap-2"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>{{ authStore.error }}</span>
        </div>

        <button
          type="submit"
          :disabled="authStore.isLoading"
          class="w-full bg-[#6366F1] hover:bg-[#6366F1]/90 text-white font-semibold rounded-lg py-2.5 text-sm transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
        >
          <span
            v-if="authStore.isLoading"
            class="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"
          ></span>
          <span>{{ authStore.isLoading ? 'Memverifikasi Akses...' : 'Buka Terminal' }}</span>
        </button>
      </form>

      <div class="px-8 py-3 bg-[#0B1120]/50 border-t border-[#1E293B] text-center">
        <p class="text-[10px] text-[#94A3B8]/60 font-mono">
          JURNAL TRADING PRIBADI
        </p>
      </div>
    </div>
  </div>
</template>