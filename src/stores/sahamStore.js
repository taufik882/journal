import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import { normalisasiAktif, useConfigFeeStore } from '@/stores/configFeeStore'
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
  hitungTransaksiSaham,
} from '@/utils/tradeCalculators'

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

function ambilNilaiTarif(kandidat, fallback = 0) {
  for (const nilai of kandidat) {
    if (!isKosong(nilai)) {
      return nilai
    }
  }
  return fallback
}

function normalisasiBooleanKetat(nilai, label) {
  if (nilai === undefined || nilai === null) {
    return false
  }
  if (typeof nilai === 'boolean') {
    return nilai
  }
  throw new Error(`Field ${label} harus bertipe boolean`)
}

function normalisasiBarisTransaksi(baris) {
  const tanggalNormal = normalisasiTanggalString(baris.tanggal)
  const ticker = String(baris.ticker ?? '').trim().toUpperCase()
  const broker = String(baris.broker ?? '').trim()
  const arah = String(baris.arah ?? '').trim() || 'Long'
  const status = String(baris.status ?? '').trim()

  return {
    ...baris,
    id_transaksi: String(baris.id_transaksi ?? '').trim(),
    tanggal: tanggalNormal || String(baris.tanggal ?? '').trim(),
    ticker,
    broker,
    arah,
    papan_pemantauan_khusus: normalisasiAktif(baris.papan_pemantauan_khusus),
    status,
    catatan: isKosong(baris.catatan) ? '' : String(baris.catatan).trim(),
  }
}

/**
 * Menyaring salinan baris transaksi agar satu sel angka rusak di Google Sheet
 * tidak menjatuhkan render ringkasan dashboard melalui hitungRingkasanPerforma.
 */
function sanitasiDaftarUntukPerforma(daftar) {
  const barisAman = []
  const peringatan = []

  if (!Array.isArray(daftar)) {
    return { barisAman, peringatan }
  }

  for (let i = 0; i < daftar.length; i += 1) {
    const tx = daftar[i]
    if (!tx || typeof tx !== 'object') {
      continue
    }

    const salinan = { ...tx }
    const penanda = tx.ticker || tx.id_transaksi || `baris ke-${i + 1}`

    if (tx.status === 'Open') {
      try {
        keDecimalOpsional(tx.fee_entry, 0, 'Fee entry')
      } catch {
        peringatan.push(`Transaksi Saham (${penanda}): fee_entry tidak valid dan dianggap 0.`)
        salinan.fee_entry = 0
      }

      if (!isKosong(tx.modal_posisi)) {
        try {
          keDecimal(tx.modal_posisi, 'Modal posisi')
        } catch {
          peringatan.push(`Transaksi Saham (${penanda}): modal_posisi tidak valid dan dianggap 0.`)
          salinan.modal_posisi = ''
          salinan.modal_margin = ''
        }
      } else if (!isKosong(tx.modal_margin)) {
        try {
          keDecimal(tx.modal_margin, 'Modal margin')
        } catch {
          peringatan.push(`Transaksi Saham (${penanda}): modal_margin tidak valid dan dianggap 0.`)
          salinan.modal_margin = ''
        }
      }
    } else if (tx.status === 'Closed' && !isKosong(tx.profit_loss_nominal)) {
      try {
        keDecimal(tx.profit_loss_nominal, 'Profit/loss nominal')
      } catch {
        peringatan.push(
          `Transaksi Saham (${penanda}): profit_loss_nominal tidak valid dan dilewati dari statistik.`
        )
        salinan.profit_loss_nominal = ''
      }
    }

    barisAman.push(salinan)
  }

  return { barisAman, peringatan }
}

/**
 * Membangun payload 21 kolom Transaksi_Saham yang selaras dengan validasi
 * Code.gs (id_transaksi dan timestamp dikelola server) sambil memisahkan
 * rincian preview UI seperti komisi_jual, pajak_jual, dan peringatan SL/TP.
 * Prioritas tarif saat edit mempertahankan snapshot lama kecuali form
 * mengirim tarif baru secara eksplisit.
 */
export function bangunPayloadTransaksiSaham(dataForm = {}, opsi = {}) {
  if (!dataForm || typeof dataForm !== 'object' || Array.isArray(dataForm)) {
    throw new Error('Data transaksi saham harus berupa objek')
  }

  const tanggal = String(dataForm.tanggal ?? '').trim()
  if (!isTanggalValid(tanggal)) {
    throw new Error('Tanggal wajib berformat YYYY-MM-DD yang valid')
  }

  const ticker = String(dataForm.ticker ?? '').trim().toUpperCase()
  if (!ticker) {
    throw new Error('Ticker saham wajib diisi')
  }

  const brokerInput = String(dataForm.broker ?? '').trim()
  if (!brokerInput) {
    throw new Error('Broker saham wajib diisi')
  }

  if (
    dataForm.catatan !== undefined &&
    dataForm.catatan !== null &&
    typeof dataForm.catatan !== 'string'
  ) {
    throw new Error('Catatan harus berupa teks')
  }

  const configFee = opsi.configFee ?? null
  const transaksiLama = opsi.transaksiLama ?? null
  const papanKhusus = normalisasiBooleanKetat(
    dataForm.papan_pemantauan_khusus,
    'papan_pemantauan_khusus'
  )
  const arah = dataForm.arah ?? 'Long'
  const status = dataForm.status ?? 'Closed'

  const feeEntryRate = ambilNilaiTarif([
    dataForm.fee_entry_rate,
    dataForm.fee_entry_rate_snapshot,
    transaksiLama?.fee_entry_rate_snapshot,
    configFee?.fee_entry_rate,
  ])
  const feeExitRate = ambilNilaiTarif([
    dataForm.fee_exit_rate,
    dataForm.fee_exit_rate_snapshot,
    transaksiLama?.fee_exit_rate_snapshot,
    configFee?.fee_exit_rate,
  ])
  const pajakJualPersen = ambilNilaiTarif([
    dataForm.pajak_jual_persen,
    dataForm.pajak_jual_snapshot,
    transaksiLama?.pajak_jual_snapshot,
    configFee?.pajak_jual_persen,
  ])
  const feeMin = ambilNilaiTarif([
    dataForm.fee_min,
    configFee?.fee_min,
  ])

  const hasilKalkulasi = hitungTransaksiSaham({
    arah,
    status,
    lot: dataForm.lot,
    harga_entry: dataForm.harga_entry,
    stop_loss: dataForm.stop_loss,
    take_profit: dataForm.take_profit,
    harga_exit: dataForm.harga_exit,
    papan_pemantauan_khusus: papanKhusus,
    fee_entry_rate: feeEntryRate,
    fee_exit_rate: feeExitRate,
    fee_min: feeMin,
    pajak_jual_persen: pajakJualPersen,
    fee_entry_override: dataForm.fee_entry_override,
    fee_exit_override: dataForm.fee_exit_override,
  })

  const broker = configFee?.nama_broker ? String(configFee.nama_broker).trim() : brokerInput
  const hargaEntry = formatKeAngka(dataForm.harga_entry, DECIMAL_PLACES.saham)
  const stopLoss = formatKeAngka(dataForm.stop_loss, DECIMAL_PLACES.saham)
  const takeProfit = formatKeAngka(dataForm.take_profit, DECIMAL_PLACES.saham)
  const hargaExit =
    hasilKalkulasi.status === 'Closed'
      ? formatKeAngka(dataForm.harga_exit, DECIMAL_PLACES.saham)
      : null

  const payload = {
    tanggal,
    ticker,
    broker,
    arah: hasilKalkulasi.arah,
    lot: hasilKalkulasi.lot,
    harga_entry: hargaEntry,
    stop_loss: stopLoss,
    take_profit: takeProfit,
    harga_exit: hargaExit,
    papan_pemantauan_khusus: hasilKalkulasi.papan_pemantauan_khusus,
    modal_posisi: hasilKalkulasi.modal_posisi,
    fee_entry_rate_snapshot: hasilKalkulasi.fee_entry_rate_snapshot,
    fee_exit_rate_snapshot: hasilKalkulasi.fee_exit_rate_snapshot,
    pajak_jual_snapshot: hasilKalkulasi.pajak_jual_snapshot,
    fee_entry: hasilKalkulasi.fee_entry,
    fee_exit: hasilKalkulasi.fee_exit,
    profit_loss_nominal: hasilKalkulasi.profit_loss_nominal,
    profit_loss_persen: hasilKalkulasi.profit_loss_persen,
    risk_reward_ratio: hasilKalkulasi.risk_reward_ratio,
    status: hasilKalkulasi.status,
    catatan: isKosong(dataForm.catatan) ? '' : dataForm.catatan.trim(),
  }

  return {
    payload,
    hasilKalkulasi,
    peringatan: hasilKalkulasi.peringatan,
  }
}

export const useSahamStore = defineStore('saham', () => {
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

  const analisisPerforma = computed(() => {
    const { barisAman, peringatan } = sanitasiDaftarUntukPerforma(daftarTransaksi.value)
    const ringkasan = hitungRingkasanPerforma(barisAman, { mataUang: 'IDR' })
    return {
      ringkasan,
      peringatan,
    }
  })

  const ringkasanPerforma = computed(() => analisisPerforma.value.ringkasan)
  const peringatanData = computed(() => analisisPerforma.value.peringatan)
  const totalProfitLoss = computed(() => ringkasanPerforma.value.totalProfitLoss)
  const winRate = computed(() => ringkasanPerforma.value.winRate)

  function bersihkanError() {
    pesanError.value = ''
  }

  /**
   * Menerima array mentah Transaksi_Saham (dari fetch tunggal maupun
   * ambilDataBatch) lalu menormalisasi tanggal, ticker, dan boolean FCA.
   */
  function terapkanDaftarTransaksi(dataMentah) {
    if (!Array.isArray(dataMentah)) {
      throw new Error('Format data Transaksi_Saham harus berupa array')
    }

    const hasil = dataMentah
      .filter((item) => item && typeof item === 'object')
      .map(normalisasiBarisTransaksi)

    daftarTransaksi.value = hasil
    pesanError.value = ''
    sudahDimuat.value = true
    return hasil
  }

  function ambilTransaksiById(idTransaksi) {
    const idBersih = String(idTransaksi ?? '').trim()
    if (!idBersih) {
      return null
    }
    return daftarTransaksi.value.find((item) => item.id_transaksi === idBersih) ?? null
  }

  /**
   * Memuat tab Transaksi_Saham dari server. Error tetap dilempar ulang agar
   * halaman pemanggil tidak menganggap kegagalan jaringan sebagai data kosong.
   */
  async function ambilDaftarTransaksi() {
    sedangMemuat.value = true
    pesanError.value = ''

    try {
      const authStore = useAuthStore()
      const data = await apiService.ambilDataSheet(
        apiService.NAMA_SHEET.SAHAM,
        authStore.token
      )
      return terapkanDaftarTransaksi(data)
    } catch (error) {
      pesanError.value = error?.message || 'Gagal memuat data transaksi saham'
      throw error
    } finally {
      sedangMemuat.value = false
    }
  }

  async function jalankanSimpanDanMuatUlang(eksekusiApi, peringatan) {
    sedangMenyimpan.value = true
    pesanError.value = ''

    let idTransaksi = null
    try {
      const respons = await eksekusiApi()
      idTransaksi = respons?.id_transaksi ?? null
    } catch (error) {
      const pesan = error?.message || 'Gagal menyimpan transaksi saham'
      pesanError.value = pesan
      sedangMenyimpan.value = false
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_transaksi: null,
        error: pesan,
        statusCode: error?.statusCode ?? null,
        peringatan: [],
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
        'Transaksi saham berhasil disimpan ke server, tetapi gagal memuat ulang data terbaru. Silakan tekan Muat Ulang agar tidak terjadi input ganda. Detail: ' +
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

  function cariConfigBrokerSaham(namaBroker, sertakanNonAktif = false) {
    const configFeeStore = useConfigFeeStore()
    return configFeeStore.cariKonfigurasiFee({
      namaBroker,
      instrumen: 'Saham',
      tipeProduk: 'Reguler',
      mataUang: 'IDR',
      sertakanNonAktif,
    })
  }

  async function simpanTransaksiBaru(dataForm) {
    let hasilBangun
    try {
      const configFee = cariConfigBrokerSaham(dataForm?.broker, false)
      hasilBangun = bangunPayloadTransaksiSaham(dataForm, { configFee })
    } catch (error) {
      const pesan = error?.message || 'Data transaksi saham tidak valid'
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
    return jalankanSimpanDanMuatUlang(async () => {
      return apiService.simpanTransaksi(
        apiService.NAMA_SHEET.SAHAM,
        hasilBangun.payload,
        authStore.token
      )
    }, hasilBangun.peringatan)
  }

  async function updateTransaksiSaham(idTransaksi, dataForm) {
    const idBersih = String(idTransaksi ?? '').trim()
    if (!idBersih) {
      const pesan = 'ID transaksi saham wajib diisi'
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

    let hasilBangun
    try {
      const transaksiLama = ambilTransaksiById(idBersih)
      const configFee = cariConfigBrokerSaham(dataForm?.broker, true)
      hasilBangun = bangunPayloadTransaksiSaham(dataForm, {
        configFee,
        transaksiLama,
      })
    } catch (error) {
      const pesan = error?.message || 'Data pembaruan transaksi saham tidak valid'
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
    return jalankanSimpanDanMuatUlang(async () => {
      const respons = await apiService.updateTransaksi(
        apiService.NAMA_SHEET.SAHAM,
        idBersih,
        hasilBangun.payload,
        authStore.token
      )
      return {
        id_transaksi: respons?.id_transaksi ?? idBersih,
      }
    }, hasilBangun.peringatan)
  }

  return {
    daftarTransaksi,
    daftarTransaksiTerurut,
    daftarTransaksiOpen,
    daftarTransaksiClosed,
    ringkasanPerforma,
    peringatanData,
    totalProfitLoss,
    winRate,
    sedangMemuat,
    sedangMenyimpan,
    pesanError,
    sudahDimuat,
    bersihkanError,
    terapkanDaftarTransaksi,
    ambilTransaksiById,
    ambilDaftarTransaksi,
    simpanTransaksiBaru,
    updateTransaksiSaham,
  }
})