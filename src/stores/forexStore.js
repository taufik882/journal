import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as apiService from '@/services/apiService'
import {
  hitungProfitLoss,
  hitungProfitPersen,
  hitungRiskRewardRatio,
  formatKeAngka,
  DECIMAL_PLACES,
} from '@/utils/decimalHelper'

const NAMA_SHEET = 'Transaksi_Forex'

export const useForexStore = defineStore('forex', () => {
  const daftarTransaksi = ref([])
  const sedangMemuat = ref(false)
  const sedangMenyimpan = ref(false)
  const pesanError = ref('')

  async function ambilDaftarTransaksi() {
    sedangMemuat.value = true
    pesanError.value = ''

    try {
      const data = await apiService.ambilDataSheet(NAMA_SHEET)
      daftarTransaksi.value = data
    } catch (error) {
      pesanError.value = error.message
    } finally {
      sedangMemuat.value = false
    }
  }

  /**
   * Berbeda dari Saham, lot forex dibulatkan ke 2 desimal
   * (bukan bilangan bulat), karena broker forex lazim mendukung
   * pecahan lot seperti 0.01 (mikro) atau 0.1 (mini).
   */
  async function simpanTransaksiBaru(dataForm) {
    sedangMenyimpan.value = true
    pesanError.value = ''

    try {
      const profitNominal = hitungProfitLoss(
        dataForm.arah,
        dataForm.harga_entry,
        dataForm.harga_exit,
        dataForm.lot,
        dataForm.fee_entry,
        dataForm.fee_exit
      )

      const profitPersen = hitungProfitPersen(
        profitNominal,
        dataForm.harga_entry,
        dataForm.lot
      )

      const riskRewardRatio = hitungRiskRewardRatio(
        dataForm.arah,
        dataForm.harga_entry,
        dataForm.stop_loss,
        dataForm.take_profit
      )

      const payload = {
        tanggal: dataForm.tanggal,
        pair: dataForm.pair.toUpperCase(),
        broker: dataForm.broker,
        arah: dataForm.arah,
        lot: formatKeAngka(dataForm.lot, 2),
        harga_entry: formatKeAngka(dataForm.harga_entry, DECIMAL_PLACES.forex),
        stop_loss: formatKeAngka(dataForm.stop_loss, DECIMAL_PLACES.forex),
        take_profit: formatKeAngka(dataForm.take_profit, DECIMAL_PLACES.forex),
        harga_exit: formatKeAngka(dataForm.harga_exit, DECIMAL_PLACES.forex),
        fee_entry: formatKeAngka(dataForm.fee_entry, 2),
        fee_exit: formatKeAngka(dataForm.fee_exit, 2),
        pip_value: dataForm.pip_value ? formatKeAngka(dataForm.pip_value, 2) : '',
        profit_loss_nominal: formatKeAngka(profitNominal, 2),
        profit_loss_persen: formatKeAngka(profitPersen, 2),
        risk_reward_ratio: formatKeAngka(riskRewardRatio, 2),
        status: 'Closed',
        catatan: dataForm.catatan || '',
      }

      await apiService.simpanTransaksi(NAMA_SHEET, payload)
      await ambilDaftarTransaksi()

      return true
    } catch (error) {
      pesanError.value = error.message
      return false
    } finally {
      sedangMenyimpan.value = false
    }
  }

  const totalProfitLoss = computed(() => {
    return daftarTransaksi.value.reduce((total, transaksi) => {
      return total + Number(transaksi.profit_loss_nominal || 0)
    }, 0)
  })

  const winRate = computed(() => {
    if (daftarTransaksi.value.length === 0) return 0

    const jumlahProfit = daftarTransaksi.value.filter(
      (transaksi) => Number(transaksi.profit_loss_nominal) > 0
    ).length

    return (jumlahProfit / daftarTransaksi.value.length) * 100
  })

  return {
    daftarTransaksi,
    sedangMemuat,
    sedangMenyimpan,
    pesanError,
    ambilDaftarTransaksi,
    simpanTransaksiBaru,
    totalProfitLoss,
    winRate,
  }
})