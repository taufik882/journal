import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import {
  ApiError,
  loginKeServer,
  logoutDariServer,
  setUnauthorizedHandler,
} from '@/services/apiService'

export const TOKEN_STORAGE_KEY = 'journal_trading_token'

function ambilStorage() {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

function bacaTokenStorage() {
  const storage = ambilStorage()
  if (!storage) {
    return ''
  }
  try {
    const nilai = storage.getItem(TOKEN_STORAGE_KEY)
    return typeof nilai === 'string' ? nilai.trim() : ''
  } catch {
    return ''
  }
}

function simpanTokenStorage(tokenBaru) {
  const storage = ambilStorage()
  if (!storage) {
    return
  }
  try {
    storage.setItem(TOKEN_STORAGE_KEY, tokenBaru)
  } catch (err) {
    console.warn('Gagal menyimpan token ke sessionStorage:', err)
  }
}

function hapusTokenStorage() {
  const storage = ambilStorage()
  if (!storage) {
    return
  }
  try {
    storage.removeItem(TOKEN_STORAGE_KEY)
  } catch (err) {
    console.warn('Gagal menghapus token dari sessionStorage:', err)
  }
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref(bacaTokenStorage())
  const isLoading = ref(false)
  const error = ref('')
  const sesiKadaluarsa = ref(false)

  const isAuthenticated = computed(() => token.value.length > 0)

  function bersihkanError() {
    error.value = ''
  }

  function hapusSesiLokal(pesan = '', karenaKadaluarsa = false) {
    token.value = ''
    hapusTokenStorage()
    sesiKadaluarsa.value = karenaKadaluarsa
    error.value = pesan
  }

  function tanganiSesiKadaluarsa(pesan) {
    const pesanAkhir =
      typeof pesan === 'string' && pesan.trim().length > 0
        ? pesan.trim()
        : 'Sesi Anda telah berakhir, silakan masuk kembali.'
    hapusSesiLokal(pesanAkhir, true)
  }

  // Handler dipasang saat store aktif agar setiap respons 401 terautentikasi
  // langsung membersihkan sesi lokal tanpa menciptakan impor melingkar ke router.
  setUnauthorizedHandler(tanganiSesiKadaluarsa)

  async function login(password) {
    if (typeof password !== 'string' || password.length === 0) {
      error.value = 'Password wajib diisi'
      return false
    }

    isLoading.value = true
    error.value = ''
    sesiKadaluarsa.value = false

    try {
      const hasil = await loginKeServer(password)
      token.value = hasil.token
      simpanTokenStorage(hasil.token)
      return true
    } catch (err) {
      error.value =
        err instanceof ApiError ? err.message : 'Gagal masuk ke aplikasi'
      return false
    } finally {
      isLoading.value = false
    }
  }

  /**
   * Menghapus sesi lokal secara instan agar antarmuka langsung bereaksi,
   * lalu mengirim pencabutan token ke CacheService server sebagai best effort.
   */
  async function logout() {
    const tokenAktif = token.value
    hapusSesiLokal('', false)

    if (!tokenAktif) {
      return { serverRevoked: false }
    }

    isLoading.value = true
    try {
      await logoutDariServer(tokenAktif)
      return { serverRevoked: true }
    } catch (err) {
      console.warn(
        'Pencabutan sesi di server tidak selesai:',
        err instanceof ApiError ? err.statusCode : 'NETWORK'
      )
      return { serverRevoked: false }
    } finally {
      isLoading.value = false
    }
  }

  return {
    token,
    isLoading,
    error,
    sesiKadaluarsa,
    isAuthenticated,
    bersihkanError,
    hapusSesiLokal,
    tanganiSesiKadaluarsa,
    login,
    logout,
  }
})