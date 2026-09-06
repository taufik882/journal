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

const NAMA_SHEET = 'Transaksi_Saham'

export const useSahamStore = defineStore('saham', () => {
  const daftarTransaksi = ref([])
  const sedangMemuat = ref(false)
  const sedangMenyimpan = ref(false)
  const pesanError = ref('')

  /**
   * Mengambil seluruh data transaksi saham dari Apps Script
   * dan menyimpannya ke state lokal untuk dipakai form maupun dashboard.
   */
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
   * Menghitung seluruh field turunan (profit, persentase, RRR),
   * lalu mengirim data lengkap ke Apps Script untuk disimpan.
   * Kalkulasi dilakukan di sini, bukan di komponen form, agar
   * logika bisnis tetap terpusat dan bisa diuji terpisah dari UI.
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
        ticker: dataForm.ticker.toUpperCase(),
        broker: dataForm.broker,
        arah: dataForm.arah,
        lot: formatKeAngka(dataForm.lot, 0),
        harga_entry: formatKeAngka(dataForm.harga_entry, DECIMAL_PLACES.saham),
        stop_loss: formatKeAngka(dataForm.stop_loss, DECIMAL_PLACES.saham),
        take_profit: formatKeAngka(dataForm.take_profit, DECIMAL_PLACES.saham),
        harga_exit: formatKeAngka(dataForm.harga_exit, DECIMAL_PLACES.saham),
        fee_entry: formatKeAngka(dataForm.fee_entry, DECIMAL_PLACES.rupiah),
        fee_exit: formatKeAngka(dataForm.fee_exit, DECIMAL_PLACES.rupiah),
        profit_loss_nominal: formatKeAngka(profitNominal, DECIMAL_PLACES.rupiah),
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

  /**
   * Total profit bersih dari seluruh transaksi yang tercatat.
   * Dipakai di dashboard, namun diletakkan di store agar bisa
   * dipakai ulang tanpa duplikasi logika di berbagai komponen.
   */
  const totalProfitLoss = computed(() => {
    return daftarTransaksi.value.reduce((total, transaksi) => {
      return total + Number(transaksi.profit_loss_nominal || 0)
    }, 0)
  })

  /**
   * Win rate dalam bentuk persentase, dihitung dari proporsi
   * transaksi dengan profit positif terhadap seluruh transaksi.
   */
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