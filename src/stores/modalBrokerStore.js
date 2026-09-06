import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as apiService from '@/services/apiService'

const NAMA_SHEET = 'Modal_Broker'

export const useModalBrokerStore = defineStore('modalBroker', () => {
  const daftarModal = ref([])
  const sedangMemuat = ref(false)
  const pesanError = ref('')

  async function ambilDaftarModal() {
    sedangMemuat.value = true
    pesanError.value = ''

    try {
      const data = await apiService.ambilDataSheet(NAMA_SHEET)
      daftarModal.value = data
    } catch (error) {
      pesanError.value = error.message
    } finally {
      sedangMemuat.value = false
    }
  }

  /**
   * Mengambil total saldo awal untuk kombinasi broker dan instrumen tertentu.
   * Dipakai untuk menghitung saldo berjalan di dashboard masing masing instrumen.
   */
  function ambilSaldoAwal(namaBroker, instrumen) {
    const entri = daftarModal.value.find(
      (item) => item.nama_broker === namaBroker && item.instrumen === instrumen
    )

    return entri ? Number(entri.saldo_awal) : 0
  }

  return {
    daftarModal,
    sedangMemuat,
    pesanError,
    ambilDaftarModal,
    ambilSaldoAwal,
  }
})