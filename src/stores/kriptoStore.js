import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as apiService from '@/services/apiService'
import {
  hitungProfitPersen,
  hitungRiskRewardRatio,
  hitungEstimasiJumlahKoin,
  formatKeAngka,
  DECIMAL_PLACES,
} from '@/utils/decimalHelper'
import Decimal from 'decimal.js'

const NAMA_SHEET = 'Transaksi_Kripto'

export const useKriptoStore = defineStore('kripto', () => {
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
   * Berbeda signifikan dari Saham dan Forex, basis kalkulasi profit
   * di sini bukan (hargaExit - hargaEntry) dikali lot, melainkan
   * dikali estimasi jumlah koin yang didapat dari nominal_rupiah
   * dibagi harga_entry. Fungsi hitungProfitLoss generik dari
   * decimalHelper tidak dipakai di sini karena parameter keempatnya
   * mengasumsikan satuan lot langsung, bukan hasil pembagian nominal.
   */
  function hitungProfitKripto(arah, hargaEntry, hargaExit, estimasiJumlahKoin, feeEntry, feeExit) {
    const entry = new Decimal(hargaEntry)
    const exit = new Decimal(hargaExit)
    const jumlah = new Decimal(estimasiJumlahKoin)
    const fee = new Decimal(feeEntry).plus(feeExit)

    if (arah === 'Long') {
      return exit.minus(entry).times(jumlah).minus(fee)
    }

    if (arah === 'Short') {
      return entry.minus(exit).times(jumlah).minus(fee)
    }

    throw new Error(`Arah posisi tidak dikenali: ${arah}`)
  }

  async function simpanTransaksiBaru(dataForm) {
    sedangMenyimpan.value = true
    pesanError.value = ''

    try {
      const estimasiJumlahKoin = hitungEstimasiJumlahKoin(
        dataForm.nominal_rupiah,
        dataForm.harga_entry
      )

      const profitNominal = hitungProfitKripto(
        dataForm.arah,
        dataForm.harga_entry,
        dataForm.harga_exit,
        estimasiJumlahKoin,
        dataForm.fee_entry,
        dataForm.fee_exit
      )

      const profitPersen = hitungProfitPersen(
        profitNominal,
        dataForm.harga_entry,
        estimasiJumlahKoin.toNumber()
      )

      const riskRewardRatio = hitungRiskRewardRatio(
        dataForm.arah,
        dataForm.harga_entry,
        dataForm.stop_loss,
        dataForm.take_profit
      )

      const payload = {
        tanggal: dataForm.tanggal,
        koin: dataForm.koin.toUpperCase(),
        broker: dataForm.broker,
        arah: dataForm.arah,
        nominal_rupiah: formatKeAngka(dataForm.nominal_rupiah, DECIMAL_PLACES.rupiah),
        harga_entry: formatKeAngka(dataForm.harga_entry, DECIMAL_PLACES.kripto),
        stop_loss: formatKeAngka(dataForm.stop_loss, DECIMAL_PLACES.kripto),
        take_profit: formatKeAngka(dataForm.take_profit, DECIMAL_PLACES.kripto),
        harga_exit: formatKeAngka(dataForm.harga_exit, DECIMAL_PLACES.kripto),
        fee_entry: formatKeAngka(dataForm.fee_entry, DECIMAL_PLACES.rupiah),
        fee_exit: formatKeAngka(dataForm.fee_exit, DECIMAL_PLACES.rupiah),
        estimasi_jumlah_koin: formatKeAngka(estimasiJumlahKoin, DECIMAL_PLACES.kripto),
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