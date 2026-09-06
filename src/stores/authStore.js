import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as apiService from '@/services/apiService'

export const useAuthStore = defineStore('auth', () => {
  const isAuthenticated = ref(!!apiService.ambilToken())
  const sedangProses = ref(false)
  const pesanError = ref('')

  /**
   * Melakukan login dengan password yang diinput user.
   * State isAuthenticated hanya berubah menjadi true jika
   * apiService.login berhasil tanpa melempar error.
   */
  async function login(password) {
    sedangProses.value = true
    pesanError.value = ''

    try {
      await apiService.login(password)
      isAuthenticated.value = true
      return true
    } catch (error) {
      pesanError.value = error.message || 'Terjadi kesalahan saat autentikasi.'
      isAuthenticated.value = false
      return false
    } finally {
      sedangProses.value = false
    }
  }

  /**
   * Menghapus sesi, dipanggil saat logout manual
   * atau otomatis saat token terdeteksi kadaluarsa oleh apiService.
   */
  function logout() {
    apiService.hapusToken()
    isAuthenticated.value = false
    pesanError.value = ''
  }

  /**
   * Dipanggil oleh komponen saat menangkap error dari store manapun
   * yang mengindikasikan sesi telah berakhir, memaksa logout otomatis.
   */
  function tanganiSesiKadaluarsa() {
    logout()
  }

  return {
    isAuthenticated,
    sedangProses,
    pesanError,
    login,
    logout,
    tanganiSesiKadaluarsa
  }
})