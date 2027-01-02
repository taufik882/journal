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
  <div class="min-h-screen flex items-center justify-center bg-canvas px-4 py-10 text-text">
    <div class="w-full max-w-md ledger-panel overflow-hidden">
      <div class="h-0.5 bg-accent" aria-hidden="true"></div>

      <form @submit.prevent="handleSubmit">
        <div class="px-7 pt-7 pb-5 border-b border-border flex items-start gap-3.5">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 32 32"
            class="w-9 h-9 shrink-0 mt-0.5"
            aria-hidden="true"
          >
            <rect x="1" y="1" width="30" height="30" rx="4" fill="#FCFBF8" stroke="#D4CEC2" stroke-width="1.5" />
            <line x1="9" y1="6.5" x2="9" y2="25.5" stroke="#1B4366" stroke-width="2" stroke-linecap="square" />
            <line x1="13" y1="10.5" x2="24" y2="10.5" stroke="#1B4366" stroke-width="2" stroke-linecap="square" />
            <line x1="13" y1="16" x2="21" y2="16" stroke="#1B4366" stroke-width="2" stroke-linecap="square" />
            <line x1="13" y1="21.5" x2="24" y2="21.5" stroke="#146C43" stroke-width="2" stroke-linecap="square" />
          </svg>

          <div class="space-y-1 min-w-0">
            <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
              Jurnal Trading
            </h1>
            <p class="text-[0.8125rem] leading-snug text-text-muted">
              Masuk dengan kata sandi untuk membuka catatan dan ringkasan trading.
            </p>
          </div>
        </div>

        <div class="px-7 py-6 space-y-5">
          <div
            v-if="pesanSesiKadaluarsa"
            role="status"
            class="ledger-banner ledger-banner-warning flex items-start gap-2.5"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="w-4 h-4 shrink-0 mt-0.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            </svg>
            <span>{{ pesanSesiKadaluarsa }}</span>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <label for="password" class="ledger-label">
                Kata Sandi
              </label>
              <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-badge bg-accent-soft text-info text-[11px] font-mono font-semibold tracking-wide shrink-0">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  class="w-3 h-3"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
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
              placeholder="Masukkan kata sandi"
              @input="handleInputPassword"
              class="ledger-input font-mono min-h-[2.625rem] px-3"
            />
          </div>

          <div
            v-if="!authStore.sesiKadaluarsa && authStore.error"
            role="alert"
            class="ledger-banner ledger-banner-error flex items-start gap-2.5"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="w-4 h-4 shrink-0 mt-0.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>{{ authStore.error }}</span>
          </div>

          <button
            type="submit"
            :disabled="authStore.isLoading"
            class="ledger-btn ledger-btn-primary w-full min-h-[2.625rem]"
          >
            <span
              v-if="authStore.isLoading"
              class="animate-spin h-4 w-4 border-2 border-surface border-t-transparent rounded-full"
              aria-hidden="true"
            ></span>
            <span>{{ authStore.isLoading ? 'Memverifikasi...' : 'Masuk ke Jurnal' }}</span>
          </button>
        </div>
      </form>

      <div class="px-7 py-3 bg-surface-subtle border-t border-border text-center">
        <p class="ledger-label font-mono">
          JURNAL TRADING PRIBADI
        </p>
      </div>
    </div>
  </div>
</template>