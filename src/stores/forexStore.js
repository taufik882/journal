import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import Decimal from 'decimal.js'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import {
  normalisasiMataUang,
  normalisasiTipeFee,
  useConfigFeeStore,
} from '@/stores/configFeeStore'
import {
  isTanggalValid,
  normalisasiTanggalString,
  urutkanTerbaru,
} from '@/utils/dateHelper'
import {
  DECIMAL_PLACES,
  formatKeAngka,
  keDecimal,
  keDecimalOpsional,
} from '@/utils/decimalHelper'
import {
  hitungRingkasanPerforma,
  hitungTransaksiForex,
} from '@/utils/tradeCalculators'

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

/**
 * Mengurai satu baris Konfigurasi_Fee Forex menjadi fee_per_lot round-turn
 * atau fee flat per transaksi menggunakan aritmetika Decimal.
 */
export function ambilTarifFeeForexDariConfig(config) {
  if (!config || typeof config !== 'object') {
    return {
      feePerLot: 0,
      feeEntryFlat: null,
      peringatan: [],
    }
  }

  const tipeFee = normalisasiTipeFee(config.tipe_fee)
  const entryRate = keDecimalOpsional(config.fee_entry_rate, 0, 'fee_entry_rate')
  const exitRate = keDecimalOpsional(config.fee_exit_rate, 0, 'fee_exit_rate')

  if (entryRate.lt(0) || exitRate.lt(0)) {
    throw new Error('Tarif fee Forex pada Konfigurasi_Fee tidak boleh negatif')
  }

  // Mendukung pencatatan round-turn di fee_entry_rate maupun split entry dan exit
  const totalTarif = entryRate.plus(exitRate)

  if (tipeFee === 'per_lot' || tipeFee === '') {
    return {
      feePerLot: totalTarif.toNumber(),
      feeEntryFlat: null,
      peringatan: [],
    }
  }

  if (tipeFee === 'flat') {
    return {
      feePerLot: 0,
      feeEntryFlat: totalTarif.toNumber(),
      peringatan: [],
    }
  }

  return {
    feePerLot: 0,
    feeEntryFlat: null,
    peringatan: [
      `Konfigurasi fee Forex bertipe "${tipeFee}" tidak diterapkan otomatis dan dianggap 0. Gunakan override fee manual bila diperlukan.`,
    ],
  }
}

/**
 * Memvalidasi input form Forex dan membangun payload sesuai skema 26 kolom
 * tab Transaksi_Forex pada backend code.gs.
 */
export function bangunPayloadForex(dataForm, configFee = null) {
  if (!dataForm || typeof dataForm !== 'object' || Array.isArray(dataForm)) {
    throw new Error('Data transaksi forex harus berupa objek')
  }

  const tanggal = String(dataForm.tanggal ?? '').trim()
  if (!isTanggalValid(tanggal)) {
    throw new Error('Tanggal wajib berformat YYYY-MM-DD yang valid')
  }

  const broker = String(dataForm.broker ?? '').trim()
  if (!broker) {
    throw new Error('Broker forex wajib diisi')
  }

  const mataUangMentah = String(dataForm.mata_uang ?? '').trim().toUpperCase()
  if (mataUangMentah && mataUangMentah !== 'USD') {
    throw new Error('Akun forex hanya mendukung mata uang USD')
  }

  if (dataForm.catatan !== undefined && dataForm.catatan !== null && typeof dataForm.catatan !== 'string') {
    throw new Error('Catatan harus berupa teks')
  }

  const tarifConfig = ambilTarifFeeForexDariConfig(configFee)
  const feePerLot = isKosong(dataForm.fee_per_lot)
    ? tarifConfig.feePerLot
    : dataForm.fee_per_lot

  let feeEntryOverride = dataForm.fee_entry_override
  if (
    isKosong(feeEntryOverride) &&
    isKosong(dataForm.fee_per_lot) &&
    tarifConfig.feeEntryFlat !== null
  ) {
    feeEntryOverride = tarifConfig.feeEntryFlat
  }

  const hasil = hitungTransaksiForex({
    pair: dataForm.pair,
    arah: dataForm.arah ?? 'Long',
    status: dataForm.status ?? 'Closed',
    lot: dataForm.lot,
    contract_size: dataForm.contract_size,
    kurs_konversi_usd: dataForm.kurs_konversi_usd,
    modal_margin: dataForm.modal_margin,
    harga_entry: dataForm.harga_entry,
    stop_loss: dataForm.stop_loss,
    take_profit: dataForm.take_profit,
    harga_exit: dataForm.harga_exit,
    fee_per_lot: feePerLot,
    fee_entry_override: feeEntryOverride,
    swap: dataForm.swap,
    pip_value: dataForm.pip_value,
  })

  const isClosed = hasil.status === 'Closed'
  const payload = {
    tanggal,
    pair: hasil.pair,
    broker,
    arah: hasil.arah,
    mata_uang: 'USD',
    lot: hasil.lot,
    contract_size: hasil.contract_size,
    kurs_konversi_usd: hasil.kurs_konversi_usd !== null ? hasil.kurs_konversi_usd : '',
    modal_margin: hasil.modal_margin !== null ? hasil.modal_margin : '',
    harga_entry: hasil.harga_entry,
    stop_loss: hasil.stop_loss,
    take_profit: hasil.take_profit,
    harga_exit: isClosed ? hasil.harga_exit : '',
    fee_per_lot_snapshot: hasil.fee_per_lot_snapshot,
    fee_entry: hasil.fee_entry,
    fee_exit: isClosed ? 0 : '',
    swap: hasil.swap,
    pip_value: hasil.pip_value !== null ? hasil.pip_value : '',
    profit_loss_nominal: isClosed ? hasil.profit_loss_nominal : '',
    profit_loss_persen: isClosed && hasil.modal_margin !== null ? hasil.profit_loss_persen : '',
    risk_reward_ratio: hasil.risk_reward_ratio,
    status: hasil.status,
    catatan: isKosong(dataForm.catatan) ? '' : dataForm.catatan.trim(),
  }

  return {
    payload,
    hasil,
    peringatan: [...tarifConfig.peringatan, ...hasil.peringatan],
  }
}

export const useForexStore = defineStore('forex', () => {
  const daftarTransaksi = ref([])
  const sedangMemuat = ref(false)
  const sedangMenyimpan = ref(false)
  const pesanError = ref('')
  const sudahDimuat = ref(false)

  const daftarTransaksiTerurut = computed(() =>
    urutkanTerbaru(daftarTransaksi.value, 'tanggal', 'timestamp_input')
  )

  const hasilRingkasan = computed(() => {
    const barisBersih = []
    const peringatan = []
    let totalSwap = new Decimal(0)

    for (let i = 0; i < daftarTransaksi.value.length; i += 1) {
      const tx = daftarTransaksi.value[i]
      if (!tx || typeof tx !== 'object') {
        continue
      }

      const label = String(tx.pair ?? tx.id_transaksi ?? `baris ke-${i + 1}`).trim()
      const mataUang = normalisasiMataUang(tx.mata_uang, 'USD')
      if (mataUang !== 'USD') {
        peringatan.push(
          `Transaksi Forex ${label}: mata_uang "${String(tx.mata_uang)}" tidak sesuai standar USD.`
        )
      }

      if (tx.status !== 'Open' && tx.status !== 'Closed') {
        peringatan.push(
          `Transaksi Forex ${label}: status "${String(tx.status ?? '')}" tidak dikenali sehingga dilewati dari ringkasan performa.`
        )
        continue
      }

      const salinan = { ...tx }

      if (tx.status === 'Open') {
        if (!isKosong(tx.fee_entry)) {
          try {
            keDecimal(tx.fee_entry, 'Fee entry')
          } catch {
            peringatan.push(
              `Transaksi Forex ${label}: fee_entry tidak valid dan dianggap 0 pada ringkasan.`
            )
            salinan.fee_entry = 0
          }
        }
        if (!isKosong(tx.modal_margin)) {
          try {
            keDecimal(tx.modal_margin, 'Modal margin')
          } catch {
            peringatan.push(
              `Transaksi Forex ${label}: modal_margin tidak valid dan dianggap 0 pada ringkasan.`
            )
            salinan.modal_margin = ''
          }
        }
        barisBersih.push(salinan)
        continue
      }

      if (!isKosong(tx.profit_loss_nominal)) {
        try {
          keDecimal(tx.profit_loss_nominal, 'Profit/loss nominal')
        } catch {
          peringatan.push(
            `Transaksi Forex ${label}: profit_loss_nominal tidak valid sehingga dikecualikan dari kalkulasi PnL dan win rate.`
          )
          salinan.profit_loss_nominal = ''
        }
      }

      if (!isKosong(tx.swap)) {
        try {
          totalSwap = totalSwap.plus(keDecimal(tx.swap, 'Swap'))
        } catch {
          peringatan.push(
            `Transaksi Forex ${label}: nilai swap tidak valid dan dianggap 0.`
          )
        }
      }

      barisBersih.push(salinan)
    }

    return {
      ringkasan: hitungRingkasanPerforma(barisBersih, { mataUang: 'USD' }),
      totalSwapClosed: formatKeAngka(totalSwap, DECIMAL_PLACES.usd),
      peringatan,
    }
  })

  const ringkasanPerforma = computed(() => hasilRingkasan.value.ringkasan)
  const totalSwapClosed = computed(() => hasilRingkasan.value.totalSwapClosed)
  const peringatanData = computed(() => hasilRingkasan.value.peringatan)
  const totalProfitLoss = computed(() => ringkasanPerforma.value.totalProfitLoss)
  const winRate = computed(() => ringkasanPerforma.value.winRate)

  /**
   * Menerima array baris mentah Transaksi_Forex (dari fetch tunggal maupun
   * ambilDataBatch) lalu menormalisasi tanggal dan kapitalisasi pair.
   */
  function terapkanDaftarTransaksi(dataMentah) {
    if (!Array.isArray(dataMentah)) {
      throw new Error('Format data Transaksi_Forex harus berupa array')
    }

    const hasil = dataMentah
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const tanggalNormal = normalisasiTanggalString(item.tanggal)
        return {
          ...item,
          tanggal: tanggalNormal || String(item.tanggal ?? '').trim(),
          pair: String(item.pair ?? '').trim().toUpperCase(),
          broker: String(item.broker ?? '').trim(),
          mata_uang: normalisasiMataUang(item.mata_uang, 'USD'),
        }
      })

    daftarTransaksi.value = hasil
    pesanError.value = ''
    sudahDimuat.value = true
    return hasil
  }

  /**
   * Memuat tab Transaksi_Forex dari server. Error tetap dilempar ulang agar
   * tampilan dashboard dapat membedakan gagal muat dari data kosong.
   */
  async function ambilDaftarTransaksi() {
    sedangMemuat.value = true
    pesanError.value = ''

    try {
      const authStore = useAuthStore()
      const data = await apiService.ambilDataSheet(
        apiService.NAMA_SHEET.FOREX,
        authStore.token
      )
      return terapkanDaftarTransaksi(data)
    } catch (error) {
      pesanError.value = error?.message || 'Gagal memuat data transaksi forex'
      throw error
    } finally {
      sedangMemuat.value = false
    }
  }

  function ambilTransaksiById(idTransaksi) {
    const idBersih = String(idTransaksi ?? '').trim()
    if (!idBersih) {
      return null
    }
    return (
      daftarTransaksi.value.find(
        (item) => String(item.id_transaksi ?? '').trim() === idBersih
      ) ?? null
    )
  }

  function cariConfigForex(dataForm) {
    if (!dataForm || typeof dataForm !== 'object') {
      return null
    }
    const broker = String(dataForm.broker ?? '').trim()
    if (!broker || !isKosong(dataForm.fee_per_lot)) {
      return null
    }
    const configFeeStore = useConfigFeeStore()
    return configFeeStore.cariKonfigurasiFee({
      namaBroker: broker,
      instrumen: 'Forex',
      tipeProduk: dataForm.tipe_produk ?? '',
      mataUang: 'USD',
    })
  }

  async function jalankanMutasiDanMuatUlang(dataForm, eksekusiApi) {
    let rakitan
    try {
      const configFee = cariConfigForex(dataForm)
      rakitan = bangunPayloadForex(dataForm, configFee)
    } catch (error) {
      const pesan = error?.message || 'Data transaksi forex tidak valid'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        payload: null,
        peringatan: [],
        error: pesan,
        statusCode: 400,
      }
    }

    sedangMenyimpan.value = true
    pesanError.value = ''

    let idTransaksi = null
    try {
      const respons = await eksekusiApi(rakitan.payload)
      idTransaksi = respons?.id_transaksi ?? null
    } catch (error) {
      const pesan = error?.message || 'Gagal menyimpan transaksi forex'
      pesanError.value = pesan
      sedangMenyimpan.value = false
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        payload: rakitan.payload,
        peringatan: rakitan.peringatan,
        error: pesan,
        statusCode: error?.statusCode ?? null,
      }
    }

    try {
      await ambilDaftarTransaksi()
      return {
        simpanBerhasil: true,
        reloadBerhasil: true,
        id_transaksi: idTransaksi,
        payload: rakitan.payload,
        peringatan: rakitan.peringatan,
        error: '',
        statusCode: 200,
      }
    } catch (reloadError) {
      const pesanReload =
        'Transaksi berhasil disimpan ke server, tetapi gagal memuat ulang data terbaru. Silakan muat ulang halaman agar tidak terjadi input ganda. Detail: ' +
        (reloadError?.message || 'Kesalahan jaringan')
      pesanError.value = pesanReload
      return {
        simpanBerhasil: true,
        reloadBerhasil: false,
        id_transaksi: idTransaksi,
        payload: rakitan.payload,
        peringatan: rakitan.peringatan,
        error: pesanReload,
        statusCode: reloadError?.statusCode ?? null,
      }
    } finally {
      sedangMenyimpan.value = false
    }
  }

  async function simpanTransaksiBaru(dataForm) {
    const authStore = useAuthStore()
    return jalankanMutasiDanMuatUlang(dataForm, async (payload) => {
      return apiService.simpanTransaksi(
        apiService.NAMA_SHEET.FOREX,
        payload,
        authStore.token
      )
    })
  }

  async function updateTransaksiForex(idTransaksi, dataForm) {
    const idBersih = String(idTransaksi ?? '').trim()
    if (!idBersih) {
      const pesan = 'ID transaksi forex wajib diisi'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        payload: null,
        peringatan: [],
        error: pesan,
        statusCode: 400,
      }
    }

    const authStore = useAuthStore()
    return jalankanMutasiDanMuatUlang(dataForm, async (payload) => {
      const respons = await apiService.updateTransaksi(
        apiService.NAMA_SHEET.FOREX,
        idBersih,
        payload,
        authStore.token
      )
      return {
        id_transaksi: respons?.id_transaksi ?? idBersih,
      }
    })
  }

  function bersihkanError() {
    pesanError.value = ''
  }

  return {
    daftarTransaksi,
    daftarTransaksiTerurut,
    sedangMemuat,
    sedangMenyimpan,
    pesanError,
    sudahDimuat,
    ringkasanPerforma,
    totalSwapClosed,
    peringatanData,
    totalProfitLoss,
    winRate,
    terapkanDaftarTransaksi,
    ambilDaftarTransaksi,
    ambilTransaksiById,
    simpanTransaksiBaru,
    updateTransaksiForex,
    bersihkanError,
  }
})