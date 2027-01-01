import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import { keDecimalOpsional } from '@/utils/decimalHelper'

const PETA_INSTRUMEN = {
  saham: 'Saham',
  kripto: 'Kripto',
  forex: 'Forex',
}

const PETA_TIPE_PRODUK = {
  reguler: 'Reguler',
  spot: 'Spot',
  futures: 'Futures',
  standar: 'Standar',
}

/**
 * Menormalisasi nama broker menjadi kunci pembanding huruf kecil tanpa spasi tepi
 * agar pencocokan lintas sheet tahan terhadap perbedaan kapitalisasi.
 */
export function normalisasiNamaBroker(nilai) {
  return String(nilai ?? '').trim().toLowerCase()
}

/**
 * Menormalisasi kode mata uang menjadi huruf besar dengan konversi USDT ke USD
 * sesuai konvensi backend Code.gs dan tradeCalculators.js.
 */
export function normalisasiMataUang(nilai, defaultNilai = '') {
  const bersih = String(nilai ?? '').trim().toUpperCase()
  if (!bersih) {
    return defaultNilai
  }
  if (bersih === 'USDT' || bersih === 'USD') {
    return 'USD'
  }
  return bersih
}

export function normalisasiInstrumen(nilai) {
  const bersih = String(nilai ?? '').trim()
  if (!bersih) {
    return ''
  }
  return PETA_INSTRUMEN[bersih.toLowerCase()] ?? bersih
}

export function normalisasiTipeProduk(nilai) {
  const bersih = String(nilai ?? '').trim()
  if (!bersih) {
    return ''
  }
  return PETA_TIPE_PRODUK[bersih.toLowerCase()] ?? bersih
}

export function normalisasiTipeFee(nilai) {
  return String(nilai ?? '').trim().toLowerCase()
}

function uraiAktifDenganStatus(nilai) {
  if (typeof nilai === 'boolean') {
    return { valid: true, aktif: nilai }
  }
  if (typeof nilai === 'number') {
    if (nilai === 1) return { valid: true, aktif: true }
    if (nilai === 0) return { valid: true, aktif: false }
    return { valid: false, aktif: false }
  }
  if (nilai === null || nilai === undefined) {
    return { valid: true, aktif: false }
  }

  const teks = String(nilai).trim().toLowerCase()
  if (teks === 'true' || teks === '1') {
    return { valid: true, aktif: true }
  }
  if (teks === 'false' || teks === '0' || teks === '') {
    return { valid: true, aktif: false }
  }
  return { valid: false, aktif: false }
}

/**
 * Menormalisasi kolom aktif dari Google Sheets yang dapat berupa boolean asli
 * maupun string 'TRUE'/'FALSE' hasil format teks.
 */
export function normalisasiAktif(nilai) {
  return uraiAktifDenganStatus(nilai).aktif
}

function parseAngkaKonfigurasi(nilai, label, barisKe, peringatan) {
  try {
    return keDecimalOpsional(nilai, 0, label).toNumber()
  } catch {
    peringatan.push(
      `Baris konfigurasi ke-${barisKe}: nilai ${label} tidak valid dan dianggap 0.`
    )
    return 0
  }
}

function buatKunciDuplikat(item) {
  return [
    normalisasiNamaBroker(item.nama_broker),
    item.instrumen,
    item.tipe_produk,
    item.mata_uang,
  ].join('|')
}

export const useConfigFeeStore = defineStore('configFee', () => {
  const daftarConfig = ref([])
  const sedangMemuat = ref(false)
  const pesanError = ref('')
  const peringatanConfig = ref([])
  const sudahDimuat = ref(false)

  const daftarConfigAktif = computed(() =>
    daftarConfig.value.filter((item) => item.aktif === true)
  )

  /**
   * Menerima array baris mentah Konfigurasi_Fee (dari fetch tunggal maupun
   * ambilDataBatch) lalu menormalisasi nilai serta mendeteksi baris aktif ganda.
   */
  function terapkanDaftarConfig(dataMentah) {
    if (!Array.isArray(dataMentah)) {
      throw new Error('Format data Konfigurasi_Fee harus berupa array')
    }

    const hasil = []
    const peringatan = []
    const kunciAktifTerlihat = new Set()

    for (let i = 0; i < dataMentah.length; i += 1) {
      const baris = dataMentah[i]
      if (!baris || typeof baris !== 'object') {
        continue
      }

      const nomorBaris = i + 1
      const namaBroker = String(baris.nama_broker ?? '').trim()
      if (!namaBroker) {
        peringatan.push(
          `Baris konfigurasi ke-${nomorBaris}: nama_broker kosong sehingga dilewati.`
        )
        continue
      }

      const statusAktif = uraiAktifDenganStatus(baris.aktif)
      if (!statusAktif.valid) {
        peringatan.push(
          `Baris konfigurasi ke-${nomorBaris} (${namaBroker}): nilai kolom aktif "${String(baris.aktif)}" tidak dikenali dan dianggap non-aktif.`
        )
      }

      const item = {
        id_config: String(baris.id_config ?? '').trim(),
        nama_broker: namaBroker,
        instrumen: normalisasiInstrumen(baris.instrumen),
        tipe_produk: normalisasiTipeProduk(baris.tipe_produk),
        mata_uang: normalisasiMataUang(baris.mata_uang),
        tipe_fee: normalisasiTipeFee(baris.tipe_fee),
        fee_entry_rate: parseAngkaKonfigurasi(
          baris.fee_entry_rate,
          'fee_entry_rate',
          nomorBaris,
          peringatan
        ),
        fee_exit_rate: parseAngkaKonfigurasi(
          baris.fee_exit_rate,
          'fee_exit_rate',
          nomorBaris,
          peringatan
        ),
        fee_min: parseAngkaKonfigurasi(
          baris.fee_min,
          'fee_min',
          nomorBaris,
          peringatan
        ),
        pajak_jual_persen: parseAngkaKonfigurasi(
          baris.pajak_jual_persen,
          'pajak_jual_persen',
          nomorBaris,
          peringatan
        ),
        aktif: statusAktif.aktif,
        catatan: String(baris.catatan ?? '').trim(),
      }

      if (item.aktif) {
        const kunci = buatKunciDuplikat(item)
        if (kunciAktifTerlihat.has(kunci)) {
          peringatan.push(
            `Konfigurasi aktif ganda terdeteksi untuk ${item.nama_broker} (${item.instrumen}/${item.tipe_produk}/${item.mata_uang}). Baris pertama tetap dipakai.`
          )
        } else {
          kunciAktifTerlihat.add(kunci)
        }
      }

      hasil.push(item)
    }

    daftarConfig.value = hasil
    peringatanConfig.value = peringatan
    pesanError.value = ''
    sudahDimuat.value = true
    return hasil
  }

  /**
   * Memuat tab Konfigurasi_Fee dari server. Error tetap dilempar ulang agar
   * pemanggil tidak pernah menganggap kegagalan jaringan sebagai data kosong.
   */
  async function ambilDaftarConfig() {
    sedangMemuat.value = true
    pesanError.value = ''

    try {
      const authStore = useAuthStore()
      const data = await apiService.ambilDataSheet(
        apiService.NAMA_SHEET.CONFIG_FEE,
        authStore.token
      )
      return terapkanDaftarConfig(data)
    } catch (error) {
      pesanError.value = error?.message || 'Gagal memuat konfigurasi fee'
      throw error
    } finally {
      sedangMemuat.value = false
    }
  }

  /**
   * Mengembalikan daftar nama broker unik untuk kebutuhan dropdown form,
   * dengan opsi filter instrumen, tipe produk, dan mata uang.
   */
  function ambilDaftarBroker(instrumen = '', opsi = {}) {
    const instrumenNormal = normalisasiInstrumen(instrumen)
    const tipeProdukNormal = normalisasiTipeProduk(opsi.tipeProduk ?? '')
    const mataUangNormal = normalisasiMataUang(opsi.mataUang ?? '')
    const hanyaAktif = opsi.hanyaAktif !== false

    const petaNama = new Map()
    const sumber = hanyaAktif ? daftarConfigAktif.value : daftarConfig.value

    for (const item of sumber) {
      if (instrumenNormal && item.instrumen !== instrumenNormal) {
        continue
      }
      if (tipeProdukNormal && item.tipe_produk !== tipeProdukNormal) {
        continue
      }
      if (mataUangNormal && item.mata_uang !== mataUangNormal) {
        continue
      }

      const kunci = normalisasiNamaBroker(item.nama_broker)
      if (kunci && !petaNama.has(kunci)) {
        petaNama.set(kunci, item.nama_broker)
      }
    }

    return Array.from(petaNama.values()).sort((a, b) => a.localeCompare(b, 'id'))
  }

  /**
   * Mencari konfigurasi fee pertama yang cocok secara case-insensitive.
   * Mengembalikan null apabila tidak ada konfigurasi yang sesuai.
   */
  function cariKonfigurasiFee({
    namaBroker,
    instrumen,
    tipeProduk = '',
    mataUang = '',
    sertakanNonAktif = false,
  } = {}) {
    const brokerKey = normalisasiNamaBroker(namaBroker)
    const instrumenNormal = normalisasiInstrumen(instrumen)
    const tipeProdukNormal = normalisasiTipeProduk(tipeProduk)
    const mataUangNormal = normalisasiMataUang(mataUang)

    if (!brokerKey || !instrumenNormal) {
      return null
    }

    const sumber = sertakanNonAktif ? daftarConfig.value : daftarConfigAktif.value
    const ditemukan = sumber.find((item) => {
      if (normalisasiNamaBroker(item.nama_broker) !== brokerKey) {
        return false
      }
      if (item.instrumen !== instrumenNormal) {
        return false
      }
      if (tipeProdukNormal && item.tipe_produk !== tipeProdukNormal) {
        return false
      }
      if (mataUangNormal && item.mata_uang !== mataUangNormal) {
        return false
      }
      return true
    })

    return ditemukan ?? null
  }

  /**
   * Membangun peta nama tampilan broker kanonis per kunci (broker|instrumen),
   * mengutamakan baris aktif sebelum baris non-aktif.
   */
  function ambilPetaNamaBrokerKanonis() {
    const peta = new Map()
    for (const item of daftarConfigAktif.value) {
      const kunci = `${normalisasiNamaBroker(item.nama_broker)}|${item.instrumen}`
      if (!peta.has(kunci)) {
        peta.set(kunci, item.nama_broker)
      }
    }
    for (const item of daftarConfig.value) {
      const kunci = `${normalisasiNamaBroker(item.nama_broker)}|${item.instrumen}`
      if (!peta.has(kunci)) {
        peta.set(kunci, item.nama_broker)
      }
    }
    return peta
  }

  function bersihkanError() {
    pesanError.value = ''
  }

  return {
    daftarConfig,
    daftarConfigAktif,
    sedangMemuat,
    pesanError,
    peringatanConfig,
    sudahDimuat,
    terapkanDaftarConfig,
    ambilDaftarConfig,
    ambilDaftarBroker,
    cariKonfigurasiFee,
    ambilPetaNamaBrokerKanonis,
    bersihkanError,
  }
})