import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import Decimal from 'decimal.js'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import { useConfigFeeStore } from '@/stores/configFeeStore'
import {
  isTanggalValid,
  normalisasiTanggalString,
  urutkanTerbaru,
} from '@/utils/dateHelper'
import {
  DECIMAL_PLACES,
  formatKeAngka,
  keDecimal,
} from '@/utils/decimalHelper'
import {
  hitungRingkasanPerforma,
  hitungTransaksiKripto,
} from '@/utils/tradeCalculators'

const NAMA_SHEET = apiService.NAMA_SHEET.KRIPTO

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

function normalisasiTipeProdukLokal(nilai) {
  const teks = String(nilai ?? '').trim()
  const kecil = teks.toLowerCase()
  if (kecil === 'spot') return 'Spot'
  if (kecil === 'futures') return 'Futures'
  return teks
}

function normalisasiMataUangLokal(nilai) {
  const teks = String(nilai ?? '').trim().toUpperCase()
  if (teks === 'USDT' || teks === 'USD') return 'USD'
  if (teks === 'IDR') return 'IDR'
  return teks
}

function normalisasiArahLokal(nilai) {
  const teks = String(nilai ?? '').trim()
  const kecil = teks.toLowerCase()
  if (kecil === 'long') return 'Long'
  if (kecil === 'short') return 'Short'
  return teks
}

function normalisasiStatusLokal(nilai) {
  const teks = String(nilai ?? '').trim()
  const kecil = teks.toLowerCase()
  if (kecil === 'open') return 'Open'
  if (kecil === 'closed') return 'Closed'
  return teks
}

function normalisasiModeMarginLokal(nilai) {
  const teks = String(nilai ?? '').trim()
  if (!teks) return ''
  const kecil = teks.toLowerCase()
  if (kecil === 'isolated') return 'Isolated'
  if (kecil === 'cross') return 'Cross'
  return teks
}

function bulatkanPositif(nilai, desimal, label) {
  const angka = keDecimal(nilai, label)
  if (angka.lte(0)) {
    throw new Error(`${label} harus lebih dari 0`)
  }
  const bulat = formatKeAngka(angka, desimal)
  if (new Decimal(bulat).lte(0)) {
    throw new Error(`${label} terlalu kecil setelah pembulatan ${desimal} desimal`)
  }
  return bulat
}

function adaTarifEksplisit(dataForm) {
  return (
    dataForm.fee_entry_rate !== undefined ||
    dataForm.fee_exit_rate !== undefined ||
    dataForm.fee_min !== undefined ||
    dataForm.pajak_jual_persen !== undefined
  )
}

function normalisasiBarisKripto(item) {
  const tanggalNormal = normalisasiTanggalString(item.tanggal)
  return {
    ...item,
    tanggal: tanggalNormal || String(item.tanggal ?? '').trim(),
    koin: String(item.koin ?? '').trim().toUpperCase(),
    broker: String(item.broker ?? '').trim(),
    tipe_produk: normalisasiTipeProdukLokal(item.tipe_produk),
    mata_uang: normalisasiMataUangLokal(item.mata_uang),
    arah: normalisasiArahLokal(item.arah),
    status: normalisasiStatusLokal(item.status),
    mode_margin: normalisasiModeMarginLokal(item.mode_margin),
  }
}

/**
 * Memvalidasi dan membentuk payload 26 kolom transaksi untuk tab Transaksi_Kripto
 * (3 kolom ID dan timestamp dikelola backend Code.gs). Seluruh parameter numerik
 * dibulatkan sebelum masuk ke hitungTransaksiKripto agar nilai yang disimpan dan
 * hasil kalkulasi preview selalu identik tanpa selisih pembulatan.
 */
export function bangunPayloadKripto(dataForm = {}, opsi = {}) {
  if (!dataForm || typeof dataForm !== 'object' || Array.isArray(dataForm)) {
    throw new Error('Data transaksi kripto harus berupa objek')
  }

  const tanggal = String(dataForm.tanggal ?? '').trim()
  if (!isTanggalValid(tanggal)) {
    throw new Error('Tanggal wajib berformat YYYY-MM-DD yang valid')
  }

  const koin = String(dataForm.koin ?? '').trim().toUpperCase()
  if (!koin) {
    throw new Error('Nama koin wajib diisi')
  }

  const broker = String(dataForm.broker ?? '').trim()
  if (!broker) {
    throw new Error('Exchange atau broker wajib diisi')
  }

  const tipeProduk = normalisasiTipeProdukLokal(dataForm.tipe_produk ?? 'Spot')
  if (tipeProduk !== 'Spot' && tipeProduk !== 'Futures') {
    throw new Error(`Tipe produk kripto harus Spot atau Futures, diterima: ${dataForm.tipe_produk}`)
  }

  const isSpot = tipeProduk === 'Spot'
  const mataUang = normalisasiMataUangLokal(dataForm.mata_uang ?? (isSpot ? 'IDR' : 'USD'))
  if (mataUang !== 'IDR' && mataUang !== 'USD') {
    throw new Error(`Mata uang kripto harus IDR, USD, atau USDT, diterima: ${dataForm.mata_uang}`)
  }
  if (!isSpot && mataUang !== 'USD') {
    throw new Error('Kripto Futures hanya mendukung mata uang USD atau USDT')
  }

  const arah = normalisasiArahLokal(dataForm.arah ?? 'Long')
  if (isSpot && arah !== 'Long') {
    throw new Error('Kripto Spot hanya mendukung arah Long')
  }
  if (!isSpot && arah !== 'Long' && arah !== 'Short') {
    throw new Error(`Arah posisi tidak dikenali: ${dataForm.arah}`)
  }

  const status = normalisasiStatusLokal(dataForm.status ?? 'Closed')
  if (status !== 'Open' && status !== 'Closed') {
    throw new Error(`Status transaksi harus Open atau Closed, diterima: ${dataForm.status}`)
  }
  const isClosed = status === 'Closed'

  const modeMargin = isSpot ? '' : normalisasiModeMarginLokal(dataForm.mode_margin)
  if (!isSpot && modeMargin && modeMargin !== 'Isolated' && modeMargin !== 'Cross') {
    throw new Error('Mode margin harus Isolated, Cross, atau kosong')
  }

  if (dataForm.catatan !== undefined && dataForm.catatan !== null && typeof dataForm.catatan !== 'string') {
    throw new Error('Catatan harus berupa teks')
  }

  const desimalNominal = mataUang === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd
  const modalMargin = bulatkanPositif(
    dataForm.modal_margin,
    desimalNominal,
    'Modal atau margin'
  )
  const leverage = isSpot
    ? 1
    : bulatkanPositif(dataForm.leverage, 2, 'Leverage Kripto Futures')

  const hargaEntry = bulatkanPositif(
    dataForm.harga_entry,
    DECIMAL_PLACES.kripto,
    'Harga entry'
  )
  const stopLoss = bulatkanPositif(
    dataForm.stop_loss,
    DECIMAL_PLACES.kripto,
    'Stop loss'
  )
  const takeProfit = bulatkanPositif(
    dataForm.take_profit,
    DECIMAL_PLACES.kripto,
    'Take profit'
  )
  const hargaExit = isClosed
    ? bulatkanPositif(dataForm.harga_exit, DECIMAL_PLACES.kripto, 'Harga exit')
    : null

  let hargaLikuidasiInput = null
  if (!isSpot && !isKosong(dataForm.harga_likuidasi)) {
    hargaLikuidasiInput = bulatkanPositif(
      dataForm.harga_likuidasi,
      DECIMAL_PLACES.kripto,
      'Harga likuidasi'
    )
  }

  let fundingFeeInput = 0
  if (!isSpot && !isKosong(dataForm.funding_fee)) {
    fundingFeeInput = formatKeAngka(
      keDecimal(dataForm.funding_fee, 'Funding fee'),
      DECIMAL_PLACES.usd
    )
  }

  let tarif = {
    fee_entry_rate: 0,
    fee_exit_rate: 0,
    fee_min: 0,
    pajak_jual_persen: 0,
  }

  // Bila pemanggil mengirim salah satu tarif secara eksplisit, gunakan seluruh blok
  // tersebut tanpa mencampurkan fee_min atau pajak dari Konfigurasi_Fee aktif
  if (adaTarifEksplisit(dataForm)) {
    tarif = {
      fee_entry_rate: isKosong(dataForm.fee_entry_rate) ? 0 : dataForm.fee_entry_rate,
      fee_exit_rate: isKosong(dataForm.fee_exit_rate) ? 0 : dataForm.fee_exit_rate,
      fee_min: isKosong(dataForm.fee_min) ? 0 : dataForm.fee_min,
      pajak_jual_persen: isKosong(dataForm.pajak_jual_persen) ? 0 : dataForm.pajak_jual_persen,
    }
  } else if (typeof opsi.cariConfig === 'function') {
    const config = opsi.cariConfig({
      namaBroker: broker,
      instrumen: 'Kripto',
      tipeProduk,
      mataUang,
    })
    if (config) {
      tarif = {
        fee_entry_rate: isKosong(config.fee_entry_rate) ? 0 : config.fee_entry_rate,
        fee_exit_rate: isKosong(config.fee_exit_rate) ? 0 : config.fee_exit_rate,
        fee_min: isKosong(config.fee_min) ? 0 : config.fee_min,
        pajak_jual_persen: isKosong(config.pajak_jual_persen) ? 0 : config.pajak_jual_persen,
      }
    }
  }

  const hasil = hitungTransaksiKripto({
    tipe_produk: tipeProduk,
    mata_uang: mataUang,
    arah,
    status,
    modal_margin: modalMargin,
    leverage,
    mode_margin: modeMargin,
    harga_entry: hargaEntry,
    stop_loss: stopLoss,
    take_profit: takeProfit,
    harga_exit: hargaExit,
    harga_likuidasi: hargaLikuidasiInput,
    funding_fee: fundingFeeInput,
    fee_entry_rate: tarif.fee_entry_rate,
    fee_exit_rate: tarif.fee_exit_rate,
    fee_min: tarif.fee_min,
    pajak_jual_persen: tarif.pajak_jual_persen,
    fee_entry_override: dataForm.fee_entry_override,
    fee_exit_override: isClosed ? dataForm.fee_exit_override : '',
    jumlah_koin_override: dataForm.jumlah_koin_override,
  })

  const payload = {
    tanggal,
    koin,
    broker,
    tipe_produk: hasil.tipe_produk,
    mata_uang: hasil.mata_uang,
    arah: hasil.arah,
    modal_margin: hasil.modal_margin,
    leverage: hasil.leverage,
    mode_margin: hasil.mode_margin,
    harga_entry: hargaEntry,
    stop_loss: stopLoss,
    take_profit: takeProfit,
    harga_exit: isClosed ? hargaExit : null,
    harga_likuidasi: hasil.harga_likuidasi,
    jumlah_koin: hasil.jumlah_koin,
    fee_entry_rate_snapshot: hasil.fee_entry_rate_snapshot,
    fee_exit_rate_snapshot: hasil.fee_exit_rate_snapshot,
    fee_entry: hasil.fee_entry,
    fee_exit: isClosed ? hasil.fee_exit : null,
    funding_fee: hasil.funding_fee,
    profit_loss_nominal: isClosed ? hasil.profit_loss_nominal : null,
    profit_loss_persen: isClosed ? hasil.profit_loss_persen : null,
    roe_persen: !isSpot && isClosed ? hasil.roe_persen : null,
    risk_reward_ratio: hasil.risk_reward_ratio,
    status: hasil.status,
    catatan: isKosong(dataForm.catatan) ? '' : dataForm.catatan.trim(),
  }

  return {
    payload,
    hasil,
    peringatan: hasil.peringatan ?? [],
  }
}

export const useKriptoStore = defineStore('kripto', () => {
  const daftarTransaksi = ref([])
  const sedangMemuat = ref(false)
  const sedangMenyimpan = ref(false)
  const pesanError = ref('')
  const sudahDimuat = ref(false)

  const daftarTransaksiTerurut = computed(() =>
    urutkanTerbaru(daftarTransaksi.value, 'tanggal', 'timestamp_input')
  )

  const daftarTransaksiOpen = computed(() =>
    daftarTransaksiTerurut.value.filter((item) => item.status === 'Open')
  )

  const daftarTransaksiClosed = computed(() =>
    daftarTransaksiTerurut.value.filter((item) => item.status === 'Closed')
  )

  /**
   * Memisahkan baris valid ke tiga segmen (Spot IDR, Spot USD, Futures USD)
   * sekaligus mengumpulkan catatan integritas data tanpa membuat dashboard crash
   * bila terdapat sel rusak di Google Sheet.
   */
  const hasilAnalisisSegmen = computed(() => {
    const spotIdr = []
    const spotUsd = []
    const futuresUsd = []
    const peringatan = []
    let totalFundingDecimal = new Decimal(0)

    for (let i = 0; i < daftarTransaksi.value.length; i += 1) {
      const tx = daftarTransaksi.value[i]
      if (!tx || typeof tx !== 'object') {
        continue
      }

      const labelBaris = tx.id_transaksi || `baris ke-${i + 1}`

      if (tx.tipe_produk !== 'Spot' && tx.tipe_produk !== 'Futures') {
        peringatan.push(
          `Transaksi Kripto (${labelBaris}): tipe_produk "${tx.tipe_produk}" tidak dikenali sehingga dilewati dari ringkasan.`
        )
        continue
      }

      if (tx.mata_uang !== 'IDR' && tx.mata_uang !== 'USD') {
        peringatan.push(
          `Transaksi Kripto (${labelBaris}): mata_uang "${tx.mata_uang}" tidak valid sehingga dilewati dari ringkasan.`
        )
        continue
      }

      if (tx.tipe_produk === 'Futures' && tx.mata_uang !== 'USD') {
        peringatan.push(
          `Transaksi Kripto (${labelBaris}): Futures dengan mata_uang "${tx.mata_uang}" tidak valid sehingga dilewati dari ringkasan.`
        )
        continue
      }

      if (tx.status !== 'Open' && tx.status !== 'Closed') {
        peringatan.push(
          `Transaksi Kripto (${labelBaris}): status "${tx.status}" tidak dikenali sehingga dilewati dari ringkasan.`
        )
        continue
      }

      if (tx.status === 'Open') {
        let feeDecimal = new Decimal(0)
        if (!isKosong(tx.fee_entry)) {
          try {
            feeDecimal = keDecimal(tx.fee_entry, 'Fee entry')
          } catch {
            peringatan.push(
              `Transaksi Kripto (${labelBaris}): fee_entry Open tidak valid sehingga dilewati dari ringkasan.`
            )
            continue
          }
        }

        let modalDecimal = null
        if (!isKosong(tx.modal_margin)) {
          try {
            modalDecimal = keDecimal(tx.modal_margin, 'Modal margin')
          } catch {
            peringatan.push(
              `Transaksi Kripto (${labelBaris}): modal_margin Open tidak valid sehingga dilewati dari ringkasan.`
            )
            continue
          }
        }

        if (tx.tipe_produk === 'Spot' && modalDecimal !== null && feeDecimal.gte(modalDecimal)) {
          peringatan.push(
            `Transaksi Kripto Spot (${labelBaris}): fee_entry sama dengan atau melebihi modal_margin sehingga modal terikat dibatasi 0.`
          )
        }
      }

      if (tx.status === 'Closed' && !isKosong(tx.profit_loss_nominal)) {
        try {
          keDecimal(tx.profit_loss_nominal, 'Profit/loss nominal')
        } catch {
          peringatan.push(
            `Transaksi Kripto (${labelBaris}): profit_loss_nominal Closed tidak valid sehingga dilewati dari ringkasan.`
          )
          continue
        }
      }

      if (tx.tipe_produk === 'Spot' && tx.mata_uang === 'IDR') {
        spotIdr.push(tx)
      } else if (tx.tipe_produk === 'Spot' && tx.mata_uang === 'USD') {
        spotUsd.push(tx)
      } else {
        futuresUsd.push(tx)
        if (tx.status === 'Closed' && !isKosong(tx.funding_fee)) {
          try {
            totalFundingDecimal = totalFundingDecimal.plus(
              keDecimal(tx.funding_fee, 'Funding fee')
            )
          } catch {
            peringatan.push(
              `Transaksi Kripto Futures (${labelBaris}): funding_fee tidak valid sehingga tidak dihitung di total funding.`
            )
          }
        }
      }
    }

    return {
      spotIdr: hitungRingkasanPerforma(spotIdr, { mataUang: 'IDR' }),
      spotUsd: hitungRingkasanPerforma(spotUsd, { mataUang: 'USD' }),
      futuresUsd: hitungRingkasanPerforma(futuresUsd, { mataUang: 'USD' }),
      totalFundingFeeClosedFutures: formatKeAngka(totalFundingDecimal, DECIMAL_PLACES.usd),
      peringatan,
    }
  })

  const ringkasanSpotIdr = computed(() => hasilAnalisisSegmen.value.spotIdr)
  const ringkasanSpotUsd = computed(() => hasilAnalisisSegmen.value.spotUsd)
  const ringkasanFuturesUsd = computed(() => hasilAnalisisSegmen.value.futuresUsd)
  const totalFundingFeeClosedFutures = computed(
    () => hasilAnalisisSegmen.value.totalFundingFeeClosedFutures
  )
  const peringatanData = computed(() => hasilAnalisisSegmen.value.peringatan)

  function bersihkanError() {
    pesanError.value = ''
  }

  function terapkanDaftarTransaksi(dataMentah) {
    if (!Array.isArray(dataMentah)) {
      throw new Error('Format data Transaksi_Kripto harus berupa array')
    }

    const hasil = dataMentah
      .filter((item) => item && typeof item === 'object')
      .map(normalisasiBarisKripto)

    daftarTransaksi.value = hasil
    pesanError.value = ''
    sudahDimuat.value = true
    return hasil
  }

  function ambilTransaksiById(idTransaksi) {
    const target = String(idTransaksi ?? '').trim()
    if (!target) {
      return null
    }
    return daftarTransaksi.value.find(
      (item) => String(item.id_transaksi ?? '').trim() === target
    ) ?? null
  }

  /**
   * Memuat tab Transaksi_Kripto dari server. Error tetap dilempar ulang
   * agar pemanggil UI tidak menyembunyikan kegagalan jaringan (L6).
   */
  async function ambilDaftarTransaksi() {
    sedangMemuat.value = true
    pesanError.value = ''

    try {
      const authStore = useAuthStore()
      const data = await apiService.ambilDataSheet(NAMA_SHEET, authStore.token)
      return terapkanDaftarTransaksi(data)
    } catch (error) {
      pesanError.value = error?.message || 'Gagal memuat data transaksi kripto'
      throw error
    } finally {
      sedangMemuat.value = false
    }
  }

  async function jalankanMutasiDanMuatUlang(eksekusiApi, peringatan) {
    sedangMenyimpan.value = true
    pesanError.value = ''

    let idTransaksi = null
    try {
      const respons = await eksekusiApi()
      idTransaksi = respons?.id_transaksi ?? null
    } catch (error) {
      const pesan = error?.message || 'Gagal menyimpan transaksi kripto'
      pesanError.value = pesan
      sedangMenyimpan.value = false
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        error: pesan,
        statusCode: error?.statusCode ?? null,
        peringatan,
      }
    }

    try {
      await ambilDaftarTransaksi()
      return {
        simpanBerhasil: true,
        reloadBerhasil: true,
        id_transaksi: idTransaksi,
        error: '',
        statusCode: 200,
        peringatan,
      }
    } catch (reloadError) {
      const pesanReload =
        'Transaksi berhasil disimpan ke server, tetapi gagal memuat ulang data terbaru. Silakan tekan Muat Ulang agar tidak terjadi input ganda. Detail: ' +
        (reloadError?.message || 'Kesalahan jaringan')
      pesanError.value = pesanReload
      return {
        simpanBerhasil: true,
        reloadBerhasil: false,
        id_transaksi: idTransaksi,
        error: pesanReload,
        statusCode: reloadError?.statusCode ?? null,
        peringatan,
      }
    } finally {
      sedangMenyimpan.value = false
    }
  }

  async function simpanTransaksiBaru(dataForm) {
    const configFeeStore = useConfigFeeStore()
    let hasilBangun
    try {
      hasilBangun = bangunPayloadKripto(dataForm, {
        cariConfig: (kriteria) => configFeeStore.cariKonfigurasiFee(kriteria),
      })
    } catch (error) {
      const pesan = error?.message || 'Data transaksi kripto tidak valid'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        error: pesan,
        statusCode: 400,
        peringatan: [],
      }
    }

    const authStore = useAuthStore()
    return jalankanMutasiDanMuatUlang(
      () => apiService.simpanTransaksi(NAMA_SHEET, hasilBangun.payload, authStore.token),
      hasilBangun.peringatan
    )
  }

  async function updateTransaksiKripto(idTransaksi, dataForm) {
    const idBersih = String(idTransaksi ?? '').trim()
    if (!idBersih) {
      const pesan = 'ID transaksi kripto wajib diisi'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        error: pesan,
        statusCode: 400,
        peringatan: [],
      }
    }

    const configFeeStore = useConfigFeeStore()
    let hasilBangun
    try {
      hasilBangun = bangunPayloadKripto(dataForm, {
        cariConfig: (kriteria) => configFeeStore.cariKonfigurasiFee(kriteria),
      })
    } catch (error) {
      const pesan = error?.message || 'Data pembaruan transaksi kripto tidak valid'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        error: pesan,
        statusCode: 400,
        peringatan: [],
      }
    }

    const authStore = useAuthStore()
    return jalankanMutasiDanMuatUlang(
      async () => {
        const respons = await apiService.updateTransaksi(
          NAMA_SHEET,
          idBersih,
          hasilBangun.payload,
          authStore.token
        )
        return {
          id_transaksi: respons?.id_transaksi ?? idBersih,
        }
      },
      hasilBangun.peringatan
    )
  }

  return {
    daftarTransaksi,
    daftarTransaksiTerurut,
    daftarTransaksiOpen,
    daftarTransaksiClosed,
    ringkasanSpotIdr,
    ringkasanSpotUsd,
    ringkasanFuturesUsd,
    totalFundingFeeClosedFutures,
    peringatanData,
    sedangMemuat,
    sedangMenyimpan,
    pesanError,
    sudahDimuat,
    bersihkanError,
    terapkanDaftarTransaksi,
    ambilTransaksiById,
    ambilDaftarTransaksi,
    simpanTransaksiBaru,
    updateTransaksiKripto,
  }
})