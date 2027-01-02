<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import Decimal from 'decimal.js'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import {
  normalisasiMataUang,
  normalisasiNamaBroker,
  useConfigFeeStore,
} from '@/stores/configFeeStore'
import {
  ALLOWED_INSTRUMEN,
  ALLOWED_MUTASI_MODAL,
  useModalBrokerStore,
} from '@/stores/modalBrokerStore'
import {
  ambilTanggalHariIniLokal,
  formatTanggalTampilan,
  isTanggalValid,
} from '@/utils/dateHelper'
import {
  DECIMAL_PLACES,
  formatKeAngka,
  formatMataUang,
  keDecimal,
  keDecimalOpsional,
} from '@/utils/decimalHelper'
import FieldLabel from '@/components/common/FieldLabel.vue'

const OPSI_BROKER_MANUAL = '__MANUAL__'
const FILTER_INSTRUMEN = ['Semua', ...ALLOWED_INSTRUMEN]
const DAFTAR_SHEET_BATCH = [
  apiService.NAMA_SHEET.MODAL,
  apiService.NAMA_SHEET.CONFIG_FEE,
  apiService.NAMA_SHEET.SAHAM,
  apiService.NAMA_SHEET.KRIPTO,
  apiService.NAMA_SHEET.FOREX,
]

const authStore = useAuthStore()
const configFeeStore = useConfigFeeStore()
const modalBrokerStore = useModalBrokerStore()
const idPrefix = useId()

const transaksiSaham = ref([])
const transaksiKripto = ref([])
const transaksiForex = ref([])

const sedangMemuatBatch = ref(false)
const berhasilMuatAwal = ref(false)
const errorMuatBatch = ref('')
const filterInstrumen = ref('Semua')

const form = ref(buatFormKosong())
const idSedangDiedit = ref(null)
const brokerManualDipilihUser = ref(false)
const pernahSubmit = ref(false)
const touched = ref(buatTouchedKosong())

const pesanSukses = ref('')
const pesanErrorForm = ref('')
const pesanPeringatanReload = ref('')

// State visual lokal untuk baris rincian tambahan pada tabel riwayat mutasi
const idBarisTerbuka = ref(null)

let timerSukses = null

function buatFormKosong() {
  return {
    tanggal: ambilTanggalHariIniLokal(),
    nama_broker: '',
    instrumen: 'Saham',
    mata_uang: 'IDR',
    tipe_mutasi: 'Deposit',
    nominal: '',
    biaya_admin: '0',
    catatan: '',
  }
}

function buatTouchedKosong() {
  return {
    tanggal: false,
    nama_broker: false,
    nominal: false,
    biaya_admin: false,
  }
}

function bersihkanTimerSukses() {
  if (timerSukses !== null) {
    clearTimeout(timerSukses)
    timerSukses = null
  }
}

function jadwalkanSembunyikanSukses() {
  bersihkanTimerSukses()
  timerSukses = setTimeout(() => {
    pesanSukses.value = ''
    timerSukses = null
  }, 4000)
}

function formatLabelTipeMutasi(tipe) {
  if (tipe === 'Saldo_Awal') return 'Saldo Awal'
  return tipe || '-'
}

function kelasBadgeTipe(tipe) {
  if (tipe === 'Deposit') {
    return 'bg-profit-soft text-profit border border-profit/30'
  }
  if (tipe === 'Withdraw') {
    return 'bg-loss-soft text-loss border border-loss/30'
  }
  return 'bg-accent-soft text-info border border-accent/30'
}

/**
 * Memformat angka input mentah ke format lokal Indonesia (titik ribuan,
 * koma desimal) untuk baris pratinjau tanpa mengubah nilai v-model.
 */
function formatPratinjauInputId(nilai, maxDesimal = 0, satuan = '', opsi = {}) {
  if (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  ) {
    return ''
  }

  let dec
  try {
    dec = keDecimal(nilai, 'Angka')
  } catch {
    return ''
  }

  const bulatkan = opsi.bulatkan === true
  const target = bulatkan
    ? dec.toDecimalPlaces(maxDesimal, Decimal.ROUND_HALF_UP)
    : dec
  const dibulatkan = bulatkan && dec.decimalPlaces() > maxDesimal
  const desimalTampil = bulatkan
    ? Math.min(maxDesimal, Math.max(0, target.decimalPlaces()))
    : target.decimalPlaces()

  const bagianTeks = target.abs().toFixed(desimalTampil)
  const [bagianBulat, bagianPecahan = ''] = bagianTeks.split('.')
  const bulatFormat = bagianBulat.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

  const tanda = target.isNegative() && !target.isZero() ? '-' : ''
  const angkaFormat =
    bagianPecahan.length > 0 ? `${bulatFormat},${bagianPecahan}` : bulatFormat
  const teksSatuan = satuan ? ` ${satuan}` : ''
  const catatanBulat = dibulatkan
    ? maxDesimal === 0
      ? ' (dibulatkan ke Rupiah penuh)'
      : ` (dibulatkan ${maxDesimal} desimal)`
    : ''

  return `${tanda}${angkaFormat}${teksSatuan}${catatanBulat}`
}

function formatMataUangBertanda(nilai, mataUang) {
  if (nilai === null || nilai === undefined || Number.isNaN(Number(nilai))) {
    return '-'
  }
  try {
    const dec = keDecimal(nilai, 'Nominal')
    if (dec.isZero()) {
      return formatMataUang(0, mataUang)
    }
    const absText = formatMataUang(dec.abs().toNumber(), mataUang)
    return dec.gt(0) ? `+${absText}` : `-${absText}`
  } catch {
    return '-'
  }
}

function kelasWarnaNominal(nilai) {
  if (nilai === null || nilai === undefined || Number.isNaN(Number(nilai))) {
    return 'text-text-muted'
  }
  try {
    const dec = keDecimal(nilai, 'Nominal')
    if (dec.isZero()) {
      return 'text-text'
    }
    return dec.gt(0) ? 'text-profit' : 'text-loss'
  } catch {
    return 'text-text-muted'
  }
}

function toggleDetailBaris(idModal) {
  idBarisTerbuka.value = idBarisTerbuka.value === idModal ? null : idModal
}

/**
 * Memuat seluruh tab yang dibutuhkan ringkasan modal dalam satu request batch
 * agar tidak memicu banyak panggilan jaringan maupun membaca store transaksi lama.
 */
async function muatDataBatch() {
  sedangMemuatBatch.value = true
  errorMuatBatch.value = ''

  try {
    const batch = await apiService.ambilDataBatch(DAFTAR_SHEET_BATCH, authStore.token)
    for (const namaSheet of DAFTAR_SHEET_BATCH) {
      if (!Array.isArray(batch?.[namaSheet])) {
        throw new Error(`Data sheet ${namaSheet} tidak tersedia atau bukan format array.`)
      }
    }

    configFeeStore.terapkanDaftarConfig(batch[apiService.NAMA_SHEET.CONFIG_FEE])
    modalBrokerStore.terapkanDaftarModal(batch[apiService.NAMA_SHEET.MODAL])
    transaksiSaham.value = batch[apiService.NAMA_SHEET.SAHAM]
    transaksiKripto.value = batch[apiService.NAMA_SHEET.KRIPTO]
    transaksiForex.value = batch[apiService.NAMA_SHEET.FOREX]

    berhasilMuatAwal.value = true
    pesanPeringatanReload.value = ''
  } catch (error) {
    errorMuatBatch.value =
      error?.message || 'Gagal memuat data modal broker dan transaksi dari server.'
  } finally {
    sedangMemuatBatch.value = false
  }
}

onMounted(() => {
  muatDataBatch()
})

onBeforeUnmount(() => {
  bersihkanTimerSukses()
})

const desimalForm = computed(() =>
  form.value.mata_uang === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd
)

const isSaldoAwal = computed(() => form.value.tipe_mutasi === 'Saldo_Awal')
const isModeEdit = computed(() => idSedangDiedit.value !== null)

const opsiMataUang = computed(() => {
  if (form.value.instrumen === 'Saham') return ['IDR']
  if (form.value.instrumen === 'Forex') return ['USD']
  return ['IDR', 'USD']
})

/**
 * Menggabungkan broker aktif dari Konfigurasi_Fee dengan broker yang sudah
 * tercatat di Modal_Broker agar edit data lama atau broker non-aktif tetap valid.
 */
const opsiBrokerTersedia = computed(() => {
  const petaNama = new Map()
  const dariConfig = configFeeStore.ambilDaftarBroker(form.value.instrumen, {
    mataUang: form.value.mata_uang,
  })

  for (const nama of dariConfig) {
    const kunci = normalisasiNamaBroker(nama)
    if (kunci && !petaNama.has(kunci)) {
      petaNama.set(kunci, nama)
    }
  }

  for (const item of modalBrokerStore.daftarModal) {
    if (
      item.instrumen !== form.value.instrumen ||
      item.mata_uang !== form.value.mata_uang
    ) {
      continue
    }
    const nama = String(item.nama_broker ?? '').trim()
    const kunci = normalisasiNamaBroker(nama)
    if (kunci && !petaNama.has(kunci)) {
      petaNama.set(kunci, nama)
    }
  }

  return Array.from(petaNama.values()).sort((a, b) => a.localeCompare(b, 'id'))
})

const tampilkanDropdownBroker = computed(
  () => opsiBrokerTersedia.value.length > 0 && !brokerManualDipilihUser.value
)

const nilaiSelectBroker = computed(() => {
  const target = normalisasiNamaBroker(form.value.nama_broker)
  if (!target) return ''
  const cocok = opsiBrokerTersedia.value.find(
    (nama) => normalisasiNamaBroker(nama) === target
  )
  return cocok ?? ''
})

function handleGantiInstrumen() {
  if (form.value.instrumen === 'Saham') {
    form.value.mata_uang = 'IDR'
  } else if (form.value.instrumen === 'Forex') {
    form.value.mata_uang = 'USD'
  } else if (form.value.mata_uang !== 'IDR' && form.value.mata_uang !== 'USD') {
    form.value.mata_uang = 'IDR'
  }

  brokerManualDipilihUser.value = false
  form.value.nama_broker = ''
}

function handleGantiMataUang() {
  brokerManualDipilihUser.value = false
  form.value.nama_broker = ''
}

function handleGantiTipeMutasi() {
  if (form.value.tipe_mutasi === 'Saldo_Awal') {
    form.value.biaya_admin = '0'
  }
}

// Menjaga agar klik ulang pada opsi tersegmentasi yang sedang aktif tidak mereset input broker
function pilihInstrumen(inst) {
  if (form.value.instrumen === inst) return
  form.value.instrumen = inst
  handleGantiInstrumen()
}

function pilihMataUang(uang) {
  if (opsiMataUang.value.length === 1 || form.value.mata_uang === uang) return
  form.value.mata_uang = uang
  handleGantiMataUang()
}

function pilihTipeMutasi(tipe) {
  if (form.value.tipe_mutasi === tipe) return
  form.value.tipe_mutasi = tipe
  handleGantiTipeMutasi()
}

function handlePilihBroker(event) {
  const nilai = event.target.value
  touched.value.nama_broker = true
  if (nilai === OPSI_BROKER_MANUAL) {
    brokerManualDipilihUser.value = true
    form.value.nama_broker = ''
    return
  }
  brokerManualDipilihUser.value = false
  form.value.nama_broker = nilai
}

function kembaliKeDaftarBroker() {
  brokerManualDipilihUser.value = false
  form.value.nama_broker = ''
}

const errorPerField = computed(() => {
  const hasil = {
    tanggal: '',
    nama_broker: '',
    nominal: '',
    biaya_admin: '',
  }

  if (!isTanggalValid(form.value.tanggal)) {
    hasil.tanggal = 'Tanggal wajib berformat YYYY-MM-DD yang valid.'
  }

  if (!String(form.value.nama_broker ?? '').trim()) {
    hasil.nama_broker = 'Nama broker wajib diisi.'
  }

  let nominalBulat = null
  const teksNominal = String(form.value.nominal ?? '').trim()
  if (!teksNominal) {
    hasil.nominal = 'Nominal mutasi wajib diisi.'
  } else {
    try {
      const nilaiNominal = keDecimal(teksNominal, 'Nominal mutasi')
      if (nilaiNominal.lte(0)) {
        hasil.nominal = 'Nominal mutasi harus lebih dari 0.'
      } else {
        const angkaBulat = formatKeAngka(nilaiNominal, desimalForm.value)
        nominalBulat = new Decimal(angkaBulat)
        if (nominalBulat.lte(0)) {
          hasil.nominal = 'Nominal mutasi setelah pembulatan harus lebih dari 0.'
        }
      }
    } catch {
      hasil.nominal = 'Nominal mutasi harus berupa angka yang valid.'
    }
  }

  try {
    const nilaiAdmin = keDecimalOpsional(form.value.biaya_admin, 0, 'Biaya admin')
    if (nilaiAdmin.lt(0)) {
      hasil.biaya_admin = 'Biaya admin tidak boleh negatif.'
    } else {
      const adminBulat = new Decimal(formatKeAngka(nilaiAdmin, desimalForm.value))
      if (isSaldoAwal.value && adminBulat.gt(0)) {
        hasil.biaya_admin = 'Biaya admin hanya berlaku untuk Deposit atau Withdraw.'
      } else if (
        form.value.tipe_mutasi === 'Deposit' &&
        nominalBulat !== null &&
        adminBulat.gt(nominalBulat)
      ) {
        hasil.biaya_admin = 'Biaya admin Deposit tidak boleh melebihi nominal deposit.'
      }
    }
  } catch {
    hasil.biaya_admin = 'Biaya admin harus berupa angka yang valid.'
  }

  return hasil
})

const daftarErrorSubmit = computed(() =>
  Object.values(errorPerField.value).filter((pesan) => pesan.length > 0)
)

const formValid = computed(() => daftarErrorSubmit.value.length === 0)

function harusTampilError(namaField) {
  return Boolean(
    (touched.value[namaField] || pernahSubmit.value) && errorPerField.value[namaField]
  )
}

function kelasInput(namaField) {
  return harusTampilError(namaField) ? 'border-loss bg-loss-soft/30' : ''
}

function kelasBadgeUnit(nonaktif = false, namaField = '') {
  if (nonaktif) {
    return 'bg-surface-subtle border-border text-text-muted'
  }
  if (namaField && harusTampilError(namaField)) {
    return 'bg-loss-soft/50 border-loss text-loss'
  }
  return 'bg-surface-subtle border-border-strong text-text-muted'
}

/**
 * Preview dampak bersih ke saldo akun broker memakai aritmetika Decimal
 * sekaligus menandai bila nilai akan dibulatkan sesuai aturan mata uang.
 */
const previewMutasi = computed(() => {
  const teksNominal = String(form.value.nominal ?? '').trim()
  if (!teksNominal) {
    return null
  }

  try {
    const nominalMentah = keDecimal(teksNominal, 'Nominal mutasi')
    if (nominalMentah.lte(0)) {
      return null
    }
    const nominalBulat = new Decimal(formatKeAngka(nominalMentah, desimalForm.value))
    const adaPembulatanNominal = !nominalMentah.eq(nominalBulat)

    const adminMentah = isSaldoAwal.value
      ? new Decimal(0)
      : keDecimalOpsional(form.value.biaya_admin, 0, 'Biaya admin')
    if (adminMentah.lt(0)) {
      return null
    }
    const adminBulat = new Decimal(formatKeAngka(adminMentah, desimalForm.value))
    const adaPembulatanAdmin = !adminMentah.eq(adminBulat)

    let dampak = nominalBulat
    if (form.value.tipe_mutasi === 'Deposit') {
      if (adminBulat.gt(nominalBulat)) {
        return null
      }
      dampak = nominalBulat.minus(adminBulat)
    } else if (form.value.tipe_mutasi === 'Withdraw') {
      dampak = nominalBulat.plus(adminBulat).negated()
    }

    return {
      nominal: nominalBulat.toNumber(),
      biayaAdmin: adminBulat.toNumber(),
      dampak: formatKeAngka(dampak, desimalForm.value),
      adaPembulatan: adaPembulatanNominal || adaPembulatanAdmin,
    }
  } catch {
    return null
  }
})

// Memisahkan dampak bersih tepat nol sebagai Impas agar tidak tampil hijau
const statusDampakPreview = computed(() => {
  if (previewMutasi.value === null) {
    return null
  }
  try {
    const dec = keDecimal(previewMutasi.value.dampak, 'Dampak')
    if (dec.isZero()) {
      return {
        label: 'Impas',
        kelasBadge: 'bg-surface-subtle text-text border border-border',
      }
    }
    if (dec.gt(0)) {
      return {
        label: 'Menambah saldo',
        kelasBadge: 'bg-profit-soft text-profit border border-profit/30',
      }
    }
    return {
      label: 'Mengurangi saldo',
      kelasBadge: 'bg-loss-soft text-loss border border-loss/30',
    }
  } catch {
    return null
  }
})

const hasilRingkasan = computed(() =>
  modalBrokerStore.hitungSemuaRingkasanBroker({
    transaksiSaham: transaksiSaham.value,
    transaksiKripto: transaksiKripto.value,
    transaksiForex: transaksiForex.value,
    daftarConfig: configFeeStore.daftarConfig,
    sertakanConfigKosong: true,
  })
)

const daftarKelompokTerfilter = computed(() => {
  if (filterInstrumen.value === 'Semua') {
    return hasilRingkasan.value.daftarKelompok
  }
  return hasilRingkasan.value.daftarKelompok.filter(
    (item) => item.instrumen === filterInstrumen.value
  )
})

const daftarModalTerfilter = computed(() => {
  if (filterInstrumen.value === 'Semua') {
    return modalBrokerStore.daftarModalTerurut
  }
  return modalBrokerStore.daftarModalTerurut.filter(
    (item) => item.instrumen === filterInstrumen.value
  )
})

const daftarPeringatanData = computed(() => [
  ...configFeeStore.peringatanConfig,
  ...hasilRingkasan.value.peringatan,
])

function hitungDampakBaris(item) {
  const mataUang = normalisasiMataUang(item?.mata_uang, 'IDR')
  const desimal = mataUang === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd

  try {
    const nominal = keDecimal(item.nominal, 'Nominal')
    const admin = keDecimalOpsional(item.biaya_admin, 0, 'Biaya admin')
    if (item.tipe_mutasi === 'Saldo_Awal') {
      return formatKeAngka(nominal, desimal)
    }
    if (item.tipe_mutasi === 'Deposit') {
      return formatKeAngka(nominal.minus(admin), desimal)
    }
    if (item.tipe_mutasi === 'Withdraw') {
      return formatKeAngka(nominal.plus(admin).negated(), desimal)
    }
    return null
  } catch {
    return null
  }
}

function isAdminSaldoAwalTersisa(item) {
  if (item?.tipe_mutasi !== 'Saldo_Awal') {
    return false
  }
  try {
    return keDecimalOpsional(item.biaya_admin, 0, 'Biaya admin').gt(0)
  } catch {
    return false
  }
}

function resetForm() {
  idSedangDiedit.value = null
  form.value = buatFormKosong()
  brokerManualDipilihUser.value = false
  pernahSubmit.value = false
  touched.value = buatTouchedKosong()
  modalBrokerStore.bersihkanError()
}

function mulaiEditMutasi(item) {
  bersihkanTimerSukses()
  pesanSukses.value = ''
  pesanErrorForm.value = ''
  pesanPeringatanReload.value = ''
  pernahSubmit.value = false
  touched.value = buatTouchedKosong()

  idSedangDiedit.value = item.id_modal
  const instrumen = ALLOWED_INSTRUMEN.includes(item.instrumen) ? item.instrumen : 'Saham'
  let mataUang = normalisasiMataUang(item.mata_uang, instrumen === 'Forex' ? 'USD' : 'IDR')
  if (instrumen === 'Saham') mataUang = 'IDR'
  if (instrumen === 'Forex') mataUang = 'USD'

  form.value = {
    tanggal: item.tanggal || ambilTanggalHariIniLokal(),
    nama_broker: String(item.nama_broker ?? '').trim(),
    instrumen,
    mata_uang: mataUang,
    tipe_mutasi: ALLOWED_MUTASI_MODAL.includes(item.tipe_mutasi) ? item.tipe_mutasi : 'Deposit',
    nominal: item.nominal !== null && item.nominal !== undefined ? String(item.nominal) : '',
    biaya_admin:
      item.tipe_mutasi === 'Saldo_Awal'
        ? '0'
        : item.biaya_admin !== null && item.biaya_admin !== undefined && item.biaya_admin !== ''
          ? String(item.biaya_admin)
          : '0',
    catatan: String(item.catatan ?? ''),
  }

  const targetBroker = normalisasiNamaBroker(form.value.nama_broker)
  const adaDiOpsi = opsiBrokerTersedia.value.some(
    (nama) => normalisasiNamaBroker(nama) === targetBroker
  )
  brokerManualDipilihUser.value = !adaDiOpsi && targetBroker.length > 0

  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

function batalEdit() {
  pesanErrorForm.value = ''
  resetForm()
}

async function handleSubmit() {
  pernahSubmit.value = true
  pesanErrorForm.value = ''
  pesanSukses.value = ''
  bersihkanTimerSukses()

  if (!formValid.value) {
    return
  }

  const payload = {
    tanggal: form.value.tanggal,
    nama_broker: form.value.nama_broker,
    instrumen: form.value.instrumen,
    mata_uang: form.value.mata_uang,
    tipe_mutasi: form.value.tipe_mutasi,
    nominal: form.value.nominal,
    biaya_admin: isSaldoAwal.value ? 0 : form.value.biaya_admin,
    catatan: form.value.catatan,
  }

  const sedangEdit = isModeEdit.value
  const hasil = sedangEdit
    ? await modalBrokerStore.updateMutasiModal(idSedangDiedit.value, payload)
    : await modalBrokerStore.simpanMutasiModal(payload)

  if (!hasil.simpanBerhasil) {
    pesanErrorForm.value = hasil.error || 'Gagal menyimpan mutasi modal.'
    return
  }

  if (!hasil.reloadBerhasil) {
    // Reset form setelah simpan berhasil agar pengguna tidak menekan Simpan dua kali
    resetForm()
    pesanPeringatanReload.value = hasil.error
    return
  }

  pesanPeringatanReload.value = ''
  resetForm()
  pesanSukses.value = sedangEdit
    ? 'Perubahan mutasi modal berhasil disimpan.'
    : 'Mutasi modal baru berhasil disimpan.'
  jadwalkanSembunyikanSukses()
}
</script>

<template>
  <main class="max-w-[1360px] mx-auto px-4 lg:px-6 py-6 space-y-6 text-text">
    <!-- Header halaman -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-4">
      <div class="space-y-1 min-w-0">
        <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
          Modal Broker &amp; Mutasi Kas
        </h1>
        <p class="text-[0.8125rem] text-text-muted">
          Pemisahan saldo terealisasi, modal terikat posisi open, dan kas tersedia per akun broker.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <span class="px-2 py-1 rounded-badge text-[11px] font-mono font-semibold bg-surface-subtle text-text-muted border border-border">
          IDR &amp; USD
        </span>
        <button
          type="button"
          :disabled="sedangMemuatBatch"
          @click="muatDataBatch"
          class="ledger-btn ledger-btn-secondary"
        >
          <span
            v-if="sedangMemuatBatch"
            class="animate-spin h-3.5 w-3.5 border-2 border-text-muted border-t-transparent rounded-full"
            aria-hidden="true"
          ></span>
          <span>{{ sedangMemuatBatch ? 'Memuat...' : 'Muat Ulang' }}</span>
        </button>
      </div>
    </div>

    <!-- Error pemuatan batch -->
    <div
      v-if="errorMuatBatch"
      role="alert"
      class="ledger-banner ledger-banner-error flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="font-semibold">Gagal memuat data modal broker</p>
        <p class="text-xs">{{ errorMuatBatch }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatBatch"
        @click="muatDataBatch"
        class="ledger-btn ledger-btn-secondary shrink-0"
      >
        Coba Lagi
      </button>
    </div>

    <!-- Peringatan sinkronisasi pasca-simpan (sukses parsial) -->
    <div
      v-if="pesanPeringatanReload"
      role="status"
      class="ledger-banner ledger-banner-warning flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="font-semibold">Data tersimpan, perlu muat ulang</p>
        <p class="text-xs">{{ pesanPeringatanReload }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatBatch"
        @click="muatDataBatch"
        class="ledger-btn ledger-btn-secondary shrink-0"
      >
        Muat Ulang Data
      </button>
    </div>

    <!-- Form tambah atau edit mutasi modal: 2 kolom di desktop -->
    <form
      novalidate
      @submit.prevent="handleSubmit"
      class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start"
    >
      <!-- Kolom kiri: seluruh seksi input dalam satu panel bergaris tipis -->
      <div class="ledger-panel divide-y divide-border">
        <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-surface-subtle/50">
          <div class="space-y-0.5">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-[0.9375rem] font-semibold text-text">
                {{ isModeEdit ? 'Edit Mutasi Modal' : 'Catat Mutasi Modal Baru' }}
              </h2>
              <span
                v-if="isModeEdit"
                class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-warning-soft text-warning border border-warning/30"
              >
                Mode Edit
              </span>
            </div>
            <p class="text-xs text-text-muted">
              Biaya admin diterapkan pada Deposit dan Withdraw untuk menjaga integritas arus kas.
            </p>
          </div>
          <button
            v-if="isModeEdit"
            type="button"
            @click="batalEdit"
            class="ledger-btn ledger-btn-secondary shrink-0"
          >
            Batal Edit
          </button>
        </div>

        <!-- Seksi 1: Akun & Tipe Mutasi -->
        <section class="p-5 space-y-4" aria-labelledby="modal-seksi-akun">
          <h3 id="modal-seksi-akun" class="sr-only">Akun dan Tipe Mutasi</h3>

          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            <div>
              <FieldLabel
                :for-id="`${idPrefix}-tanggal`"
                label="Tanggal Mutasi"
                keterangan="Tanggal efektif saldo awal, deposit, atau penarikan dana di akun broker (format WIB)."
              />
              <input
                :id="`${idPrefix}-tanggal`"
                v-model="form.tanggal"
                type="date"
                :aria-invalid="harusTampilError('tanggal') ? 'true' : undefined"
                @blur="touched.tanggal = true"
                :class="['ledger-input ledger-num', kelasInput('tanggal')]"
              />
              <p v-if="harusTampilError('tanggal')" class="text-xs text-loss mt-1">
                {{ errorPerField.tanggal }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Instrumen"
                keterangan="Saham wajib IDR, Forex wajib USD, dan Kripto mendukung IDR maupun USD (setara USDT)."
              />
              <div
                role="group"
                aria-label="Pilih instrumen"
                class="grid grid-cols-3 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  v-for="inst in ALLOWED_INSTRUMEN"
                  :key="inst"
                  type="button"
                  :aria-pressed="form.instrumen === inst ? 'true' : 'false'"
                  @click="pilihInstrumen(inst)"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="
                    form.instrumen === inst
                      ? 'bg-accent text-surface font-semibold'
                      : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'
                  "
                >
                  {{ inst }}
                </button>
              </div>
            </div>

            <div>
              <FieldLabel
                label="Mata Uang"
                keterangan="Nilai IDR dibulatkan ke 0 desimal (Rupiah penuh) dan USD dibulatkan ke 2 desimal. USDT dicatat sebagai USD."
              />
              <div
                role="group"
                aria-label="Pilih mata uang"
                class="grid rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
                :class="opsiMataUang.length === 1 ? 'grid-cols-1' : 'grid-cols-2'"
              >
                <button
                  v-for="uang in opsiMataUang"
                  :key="uang"
                  type="button"
                  :disabled="opsiMataUang.length === 1"
                  :aria-pressed="form.mata_uang === uang ? 'true' : 'false'"
                  @click="pilihMataUang(uang)"
                  class="min-h-[2.25rem] text-xs font-mono transition-colors duration-150 disabled:cursor-not-allowed"
                  :class="
                    opsiMataUang.length === 1
                      ? 'bg-surface-subtle text-text-muted font-semibold'
                      : form.mata_uang === uang
                        ? 'bg-accent-soft text-info font-semibold cursor-pointer'
                        : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium cursor-pointer'
                  "
                >
                  {{ uang }}
                </button>
              </div>
              <p v-if="form.instrumen === 'Kripto'" class="text-xs text-text-muted mt-1">
                Untuk Kripto, USD dicatat setara USDT.
              </p>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel
                :for-id="`${idPrefix}-broker`"
                label="Nama Broker"
                keterangan="Diambil dari daftar aktif Konfigurasi_Fee serta mutasi sebelumnya. Pilih input manual bila broker belum terdaftar."
              />
              <select
                v-if="tampilkanDropdownBroker"
                :id="`${idPrefix}-broker`"
                :value="nilaiSelectBroker"
                :aria-invalid="harusTampilError('nama_broker') ? 'true' : undefined"
                @change="handlePilihBroker"
                @blur="touched.nama_broker = true"
                :class="['ledger-input', kelasInput('nama_broker')]"
              >
                <option value="">Pilih broker...</option>
                <option v-for="nama in opsiBrokerTersedia" :key="nama" :value="nama">
                  {{ nama }}
                </option>
                <option :value="OPSI_BROKER_MANUAL">Lainnya (input manual)</option>
              </select>
              <div v-else class="space-y-1.5">
                <input
                  :id="`${idPrefix}-broker`"
                  v-model="form.nama_broker"
                  type="text"
                  placeholder="Contoh: BRI Sekuritas / Triv"
                  :aria-invalid="harusTampilError('nama_broker') ? 'true' : undefined"
                  @blur="touched.nama_broker = true"
                  :class="['ledger-input', kelasInput('nama_broker')]"
                />
                <button
                  v-if="opsiBrokerTersedia.length > 0"
                  type="button"
                  @click="kembaliKeDaftarBroker"
                  class="text-xs font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
                >
                  Pilih dari daftar broker
                </button>
              </div>
              <p v-if="harusTampilError('nama_broker')" class="text-xs text-loss mt-1">
                {{ errorPerField.nama_broker }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Tipe Mutasi"
                keterangan="Saldo Awal untuk saldo pembuka akun, Deposit untuk dana masuk, dan Withdraw untuk penarikan dana keluar."
              />
              <div
                role="group"
                aria-label="Pilih tipe mutasi"
                class="grid grid-cols-3 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  v-for="tipe in ALLOWED_MUTASI_MODAL"
                  :key="tipe"
                  type="button"
                  :aria-pressed="form.tipe_mutasi === tipe ? 'true' : 'false'"
                  @click="pilihTipeMutasi(tipe)"
                  class="min-h-[2.25rem] px-1 text-xs transition-colors duration-150 cursor-pointer"
                  :class="
                    form.tipe_mutasi === tipe
                      ? tipe === 'Deposit'
                        ? 'bg-profit-soft text-profit font-semibold'
                        : tipe === 'Withdraw'
                          ? 'bg-loss-soft text-loss font-semibold'
                          : 'bg-accent-soft text-info font-semibold'
                      : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'
                  "
                >
                  {{ formatLabelTipeMutasi(tipe) }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Seksi 2: Nominal, Biaya Admin & Catatan -->
        <section class="p-5 space-y-4" aria-labelledby="modal-seksi-nominal">
          <h3 id="modal-seksi-nominal" class="sr-only">Nominal, Biaya Admin, dan Catatan</h3>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel
                :for-id="`${idPrefix}-nominal`"
                label="Nominal"
                keterangan="Jumlah pokok mutasi sebelum perhitungan biaya admin. Angka bebas diterima lalu dibulatkan sesuai aturan mata uang."
              />
              <div class="flex">
                <input
                  :id="`${idPrefix}-nominal`"
                  v-model="form.nominal"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  :placeholder="form.mata_uang === 'IDR' ? '1000000' : '100.00'"
                  :aria-invalid="harusTampilError('nominal') ? 'true' : undefined"
                  @blur="touched.nominal = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('nominal')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'nominal')"
                >
                  {{ form.mata_uang }}
                </span>
              </div>
              <p v-if="harusTampilError('nominal')" class="text-xs text-loss mt-1">
                {{ errorPerField.nominal }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.nominal, desimalForm, form.mata_uang, { bulatkan: true })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.nominal, desimalForm, form.mata_uang, { bulatkan: true }) }}
              </p>
            </div>

            <div>
              <FieldLabel
                :for-id="`${idPrefix}-biaya-admin`"
                label="Biaya Admin"
                keterangan="Hanya berlaku untuk Deposit (mengurangi dana masuk) dan Withdraw (menambah dana terpotong). Diabaikan pada Saldo Awal."
              />
              <div class="flex">
                <input
                  :id="`${idPrefix}-biaya-admin`"
                  v-model="form.biaya_admin"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  :disabled="isSaldoAwal"
                  placeholder="0"
                  :aria-invalid="harusTampilError('biaya_admin') ? 'true' : undefined"
                  @blur="touched.biaya_admin = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('biaya_admin')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(isSaldoAwal, 'biaya_admin')"
                >
                  {{ form.mata_uang }}
                </span>
              </div>
              <p v-if="harusTampilError('biaya_admin')" class="text-xs text-loss mt-1">
                {{ errorPerField.biaya_admin }}
              </p>
              <p v-else-if="isSaldoAwal" class="text-xs text-text-muted mt-1">
                Tidak berlaku untuk Saldo Awal.
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.biaya_admin, desimalForm, form.mata_uang, { bulatkan: true })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.biaya_admin, desimalForm, form.mata_uang, { bulatkan: true }) }}
              </p>
            </div>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-catatan`"
              label="Catatan (Opsional)"
              keterangan="Referensi singkat seperti bank pengirim, jaringan transfer, atau keterangan penyesuaian saldo."
            />
            <input
              :id="`${idPrefix}-catatan`"
              v-model="form.catatan"
              type="text"
              placeholder="Contoh: Transfer via BI-Fast / top up margin bulanan"
              class="ledger-input"
            />
          </div>
        </section>
      </div>

      <!-- Kolom kanan: ringkasan dampak bersih sticky, banner status, dan tombol simpan -->
      <aside aria-label="Ringkasan mutasi dan simpan" class="space-y-4 lg:sticky lg:top-[7rem]">
        <div class="ledger-panel overflow-hidden">
          <div class="px-5 py-3 bg-surface-subtle/70 border-b border-border flex items-center justify-between gap-2">
            <h2 class="text-[0.8125rem] font-semibold text-text">Ringkasan Mutasi</h2>
            <span class="text-[11px] font-mono text-text-muted">
              {{ form.instrumen }} / {{ form.mata_uang }}
            </span>
          </div>

          <div class="px-5 py-4 border-b border-border space-y-2">
            <p class="ledger-label">Dampak Bersih ke Saldo</p>
            <p
              class="text-[1.5rem] font-semibold leading-tight tracking-[-0.01em] ledger-num"
              :class="previewMutasi === null ? 'text-text-muted' : kelasWarnaNominal(previewMutasi.dampak)"
            >
              {{
                previewMutasi !== null
                  ? formatMataUangBertanda(previewMutasi.dampak, form.mata_uang)
                  : '-'
              }}
            </p>

            <div v-if="statusDampakPreview" class="flex flex-wrap items-center gap-2 text-xs">
              <span
                class="px-1.5 py-0.5 rounded-badge font-semibold"
                :class="statusDampakPreview.kelasBadge"
              >
                {{ statusDampakPreview.label }}
              </span>
            </div>

            <p v-if="previewMutasi?.adaPembulatan" class="text-xs text-warning">
              {{
                desimalForm === 0
                  ? 'Nominal atau biaya admin akan dibulatkan ke Rupiah penuh saat disimpan.'
                  : `Nominal atau biaya admin akan dibulatkan ke ${desimalForm} desimal saat disimpan.`
              }}
            </p>
            <p v-else class="text-xs text-text-muted leading-relaxed">
              {{
                form.tipe_mutasi === 'Deposit'
                  ? 'Dampak bersih = Nominal dikurangi Biaya Admin.'
                  : form.tipe_mutasi === 'Withdraw'
                    ? 'Dampak bersih = -(Nominal ditambah Biaya Admin).'
                    : 'Saldo Awal dicatat penuh tanpa potongan biaya admin.'
              }}
            </p>
          </div>

          <dl class="px-5 divide-y divide-border/70 text-[0.8125rem]">
            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="text-text-muted">Broker</dt>
              <dd class="font-medium text-text text-right truncate max-w-[60%]">
                {{ String(form.nama_broker ?? '').trim() || '-' }}
              </dd>
            </div>
            <div class="py-2.5 flex items-center justify-between gap-3">
              <dt class="text-text-muted">Tipe Mutasi</dt>
              <dd>
                <span
                  class="px-1.5 py-0.5 text-[11px] font-semibold rounded-badge"
                  :class="kelasBadgeTipe(form.tipe_mutasi)"
                >
                  {{ formatLabelTipeMutasi(form.tipe_mutasi) }}
                </span>
              </dd>
            </div>
            <div class="py-2.5 flex items-center justify-between gap-3">
              <dt class="text-text-muted">Nominal Pokok</dt>
              <dd class="ledger-num font-medium text-text text-right">
                {{
                  previewMutasi !== null
                    ? formatMataUang(previewMutasi.nominal, form.mata_uang)
                    : '-'
                }}
              </dd>
            </div>
            <div class="py-2.5 flex items-center justify-between gap-3">
              <dt class="text-text-muted">Biaya Admin</dt>
              <dd class="ledger-num font-medium text-text-muted text-right">
                {{
                  previewMutasi !== null
                    ? isSaldoAwal
                      ? '-'
                      : formatMataUang(previewMutasi.biayaAdmin, form.mata_uang)
                    : '-'
                }}
              </dd>
            </div>
          </dl>
        </div>

        <!-- Ringkasan error validasi saat submit -->
        <div
          v-if="pernahSubmit && daftarErrorSubmit.length > 0"
          role="alert"
          class="ledger-banner ledger-banner-error space-y-1"
        >
          <p class="font-semibold">Lengkapi parameter mutasi berikut:</p>
          <ul class="text-xs list-disc list-inside space-y-0.5">
            <li v-for="pesan in daftarErrorSubmit" :key="pesan">{{ pesan }}</li>
          </ul>
        </div>

        <div
          v-if="pesanErrorForm"
          role="alert"
          class="ledger-banner ledger-banner-error"
        >
          {{ pesanErrorForm }}
        </div>

        <div
          v-if="pesanSukses"
          role="status"
          class="ledger-banner ledger-banner-success font-semibold"
        >
          {{ pesanSukses }}
        </div>

        <div class="space-y-2">
          <button
            type="submit"
            :disabled="modalBrokerStore.sedangMenyimpan"
            class="ledger-btn ledger-btn-primary w-full min-h-[2.625rem]"
          >
            <span
              v-if="modalBrokerStore.sedangMenyimpan"
              class="animate-spin h-4 w-4 border-2 border-surface border-t-transparent rounded-full"
              aria-hidden="true"
            ></span>
            <span>
              {{
                modalBrokerStore.sedangMenyimpan
                  ? 'Menyimpan...'
                  : isModeEdit
                    ? 'Simpan Perubahan'
                    : 'Simpan Mutasi Modal'
              }}
            </span>
          </button>

          <button
            v-if="isModeEdit"
            type="button"
            @click="batalEdit"
            class="ledger-btn ledger-btn-secondary w-full"
          >
            Batal
          </button>
        </div>
      </aside>
    </form>

    <!-- Filter instrumen untuk ringkasan saldo dan tabel riwayat mutasi -->
    <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
      <div
        role="group"
        aria-label="Filter instrumen modal broker"
        class="inline-flex flex-wrap items-center rounded-control border border-border bg-surface overflow-hidden divide-x divide-border"
      >
        <button
          v-for="tab in FILTER_INSTRUMEN"
          :key="tab"
          type="button"
          :aria-pressed="filterInstrumen === tab ? 'true' : 'false'"
          @click="filterInstrumen = tab"
          class="px-3.5 py-2 text-xs transition-colors duration-150 cursor-pointer"
          :class="
            filterInstrumen === tab
              ? 'bg-accent text-surface font-semibold'
              : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'
          "
        >
          {{ tab }}
        </button>
      </div>
      <span v-if="berhasilMuatAwal" class="text-xs ledger-num text-text-muted">
        {{ daftarKelompokTerfilter.length }} kelompok broker
      </span>
    </div>

    <!-- Peringatan integritas data sheet bila ada baris bermasalah -->
    <div
      v-if="berhasilMuatAwal && daftarPeringatanData.length > 0"
      role="status"
      class="ledger-banner ledger-banner-warning space-y-1.5"
    >
      <p class="font-semibold">
        Catatan integritas data ({{ daftarPeringatanData.length }})
      </p>
      <ul class="text-xs list-disc list-inside space-y-0.5">
        <li v-for="(pesan, idx) in daftarPeringatanData" :key="idx">{{ pesan }}</li>
      </ul>
    </div>

    <!-- Kerangka muat awal statis tanpa animasi pulse -->
    <div
      v-if="sedangMemuatBatch && !berhasilMuatAwal"
      role="status"
      aria-label="Memuat data modal broker"
      class="space-y-6"
    >
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div v-for="n in 2" :key="`sk-grup-${n}`" class="ledger-panel p-5 space-y-4">
          <div class="h-4 w-44 rounded-badge bg-surface-subtle"></div>
          <div class="grid grid-cols-3 gap-3">
            <div v-for="m in 3" :key="`sk-m-${m}`" class="h-12 rounded-control bg-row-zebra"></div>
          </div>
          <div class="grid grid-cols-3 gap-3">
            <div v-for="k in 6" :key="`sk-k-${k}`" class="h-6 rounded-badge bg-row-zebra"></div>
          </div>
        </div>
      </div>
      <div class="ledger-panel p-5 space-y-3">
        <div class="h-4 w-40 rounded-badge bg-surface-subtle"></div>
        <div v-for="r in 4" :key="`sk-row-${r}`" class="h-9 rounded-control bg-row-zebra"></div>
      </div>
    </div>

    <template v-else-if="berhasilMuatAwal">
      <!-- Ringkasan 3 indikator per (nama_broker, instrumen, mata_uang) -->
      <section aria-labelledby="modal-seksi-ringkasan" class="space-y-3">
        <h2 id="modal-seksi-ringkasan" class="sr-only">Ringkasan Saldo per Akun Broker</h2>

        <div
          v-if="daftarKelompokTerfilter.length > 0"
          class="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          <article
            v-for="grup in daftarKelompokTerfilter"
            :key="grup.kunci"
            class="ledger-panel overflow-hidden"
          >
            <div class="px-5 py-3.5 bg-surface-subtle/70 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2 min-w-0">
                <h3 class="text-[0.9375rem] font-semibold text-text truncate">
                  {{ grup.nama_broker }}
                </h3>
                <span class="px-1.5 py-0.5 text-[11px] font-medium rounded-badge bg-surface text-text-muted border border-border">
                  {{ grup.instrumen }}
                </span>
                <span class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-surface text-text-muted border border-border">
                  {{ grup.mata_uang }}
                </span>
              </div>
              <div class="flex items-center gap-3 text-xs ledger-num text-text-muted shrink-0">
                <span>{{ grup.jumlahOpen }} Open</span>
                <span>{{ grup.jumlahClosed }} Closed</span>
              </div>
            </div>

            <!-- 3 indikator utama datar dengan pembatas garis tipis -->
            <div class="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border border-b border-border">
              <div class="px-5 py-3.5 space-y-1">
                <p class="ledger-label">Saldo Terealisasi</p>
                <p
                  class="text-[1.0625rem] font-semibold ledger-num"
                  :class="grup.saldoTerealisasi < 0 ? 'text-loss' : 'text-text'"
                >
                  {{ formatMataUang(grup.saldoTerealisasi, grup.mata_uang) }}
                </p>
              </div>

              <div class="px-5 py-3.5 space-y-1">
                <p class="ledger-label">Modal Terikat Open</p>
                <p
                  class="text-[1.0625rem] font-semibold ledger-num"
                  :class="grup.modalTerikatOpen > 0 ? 'text-info' : 'text-text'"
                >
                  {{ formatMataUang(grup.modalTerikatOpen, grup.mata_uang) }}
                </p>
              </div>

              <div class="px-5 py-3.5 space-y-1">
                <p class="ledger-label">Kas Tersedia</p>
                <p
                  class="text-[1.0625rem] font-semibold ledger-num"
                  :class="kelasWarnaNominal(grup.kasTersedia)"
                >
                  {{ formatMataUang(grup.kasTersedia, grup.mata_uang) }}
                </p>
              </div>
            </div>

            <!-- Rincian 6 komponen perhitungan -->
            <dl class="px-5 py-3.5 bg-row-zebra/40 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-xs">
              <div class="space-y-0.5">
                <dt class="text-text-muted">Saldo Awal</dt>
                <dd class="ledger-num font-medium text-text">
                  {{ formatMataUang(grup.saldoAwal, grup.mata_uang) }}
                </dd>
              </div>
              <div class="space-y-0.5">
                <dt class="text-text-muted">Deposit Bersih</dt>
                <dd
                  class="ledger-num font-medium"
                  :class="grup.totalDepositBersih > 0 ? 'text-profit' : 'text-text'"
                >
                  {{ formatMataUang(grup.totalDepositBersih, grup.mata_uang) }}
                </dd>
              </div>
              <div class="space-y-0.5">
                <dt class="text-text-muted">Withdraw (+Admin)</dt>
                <dd
                  class="ledger-num font-medium"
                  :class="grup.totalWithdrawTotal > 0 ? 'text-loss' : 'text-text'"
                >
                  {{ formatMataUang(grup.totalWithdrawTotal, grup.mata_uang) }}
                </dd>
              </div>
              <div class="space-y-0.5">
                <dt class="text-text-muted">Total Biaya Admin</dt>
                <dd class="ledger-num text-text-muted">
                  {{ formatMataUang(grup.totalBiayaAdmin, grup.mata_uang) }}
                </dd>
              </div>
              <div class="space-y-0.5">
                <dt class="text-text-muted">PnL Closed (Net)</dt>
                <dd
                  class="ledger-num font-semibold"
                  :class="kelasWarnaNominal(grup.totalProfitLossTerealisasi)"
                >
                  {{ formatMataUangBertanda(grup.totalProfitLossTerealisasi, grup.mata_uang) }}
                </dd>
              </div>
              <div class="space-y-0.5">
                <dt class="text-text-muted">Fee Entry Open</dt>
                <dd
                  class="ledger-num font-medium"
                  :class="grup.totalFeeEntryOpen > 0 ? 'text-warning' : 'text-text-muted'"
                >
                  {{ formatMataUang(grup.totalFeeEntryOpen, grup.mata_uang) }}
                </dd>
              </div>
            </dl>
          </article>
        </div>

        <div
          v-else
          class="ledger-panel p-8 text-center text-xs text-text-muted"
        >
          Belum ada data broker untuk filter ini.
        </div>
      </section>

      <!-- Tabel riwayat mutasi modal dengan baris detail yang dapat dibuka -->
      <section aria-labelledby="modal-seksi-riwayat" class="ledger-panel overflow-hidden">
        <div class="px-5 py-3.5 bg-surface-subtle/70 border-b border-border flex items-center justify-between gap-2">
          <h2 id="modal-seksi-riwayat" class="text-[0.9375rem] font-semibold text-text">
            Riwayat Mutasi Modal
          </h2>
          <span class="text-xs ledger-num text-text-muted">
            {{ daftarModalTerfilter.length }} entri
          </span>
        </div>

        <div v-if="daftarModalTerfilter.length > 0" class="overflow-x-auto">
          <table class="w-full min-w-[860px] text-left border-collapse">
            <thead>
              <tr class="border-b border-border bg-row-zebra text-[11px] font-semibold uppercase tracking-[0.04em] text-text-muted">
                <th scope="col" class="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                <th scope="col" class="py-2.5 px-4 whitespace-nowrap">Broker</th>
                <th scope="col" class="py-2.5 px-4 whitespace-nowrap">Instrumen</th>
                <th scope="col" class="py-2.5 px-4 whitespace-nowrap">Tipe</th>
                <th scope="col" class="py-2.5 px-4 text-right whitespace-nowrap">Nominal</th>
                <th scope="col" class="py-2.5 px-4 text-right whitespace-nowrap">Biaya Admin</th>
                <th scope="col" class="py-2.5 px-4 text-right whitespace-nowrap">Dampak Bersih</th>
                <th scope="col" class="py-2.5 px-4">Catatan</th>
                <th scope="col" class="py-2.5 px-4 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border/70 text-xs">
              <template v-for="(item, idx) in daftarModalTerfilter" :key="item.id_modal">
                <tr
                  class="transition-colors"
                  :class="
                    idSedangDiedit === item.id_modal
                      ? 'bg-warning-soft/50'
                      : idx % 2 === 1
                        ? 'bg-row-zebra/40 hover:bg-surface-subtle/70'
                        : 'bg-surface hover:bg-surface-subtle/70'
                  "
                >
                  <td class="py-3 px-4 ledger-num text-text-muted whitespace-nowrap">
                    {{ formatTanggalTampilan(item.tanggal) }}
                  </td>
                  <td class="py-3 px-4 font-semibold text-text whitespace-nowrap">
                    {{ item.nama_broker }}
                  </td>
                  <td class="py-3 px-4 whitespace-nowrap">
                    <span class="text-text">{{ item.instrumen }}</span>
                    <span class="ml-1.5 text-[11px] font-mono text-text-muted">{{ item.mata_uang }}</span>
                  </td>
                  <td class="py-3 px-4 whitespace-nowrap">
                    <span
                      class="px-1.5 py-0.5 text-[11px] rounded-badge font-semibold"
                      :class="kelasBadgeTipe(item.tipe_mutasi)"
                    >
                      {{ formatLabelTipeMutasi(item.tipe_mutasi) }}
                    </span>
                  </td>
                  <td class="py-3 px-4 text-right ledger-num text-text whitespace-nowrap">
                    {{ formatMataUang(item.nominal, item.mata_uang) }}
                  </td>
                  <td class="py-3 px-4 text-right ledger-num text-text-muted whitespace-nowrap">
                    <template v-if="item.tipe_mutasi === 'Saldo_Awal' && !isAdminSaldoAwalTersisa(item)">
                      -
                    </template>
                    <template v-else-if="isAdminSaldoAwalTersisa(item)">
                      <span>{{ formatMataUang(item.biaya_admin, item.mata_uang) }}</span>
                      <span class="block text-[11px] text-warning font-sans">diabaikan</span>
                    </template>
                    <template v-else>
                      {{ formatMataUang(item.biaya_admin ?? 0, item.mata_uang) }}
                    </template>
                  </td>
                  <td
                    class="py-3 px-4 text-right ledger-num font-semibold whitespace-nowrap"
                    :class="kelasWarnaNominal(hitungDampakBaris(item))"
                  >
                    {{ formatMataUangBertanda(hitungDampakBaris(item), item.mata_uang) }}
                  </td>
                  <td class="py-3 px-4 text-text-muted max-w-[200px] truncate">
                    {{ item.catatan || '-' }}
                  </td>
                  <td class="py-3 px-4 text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        :aria-expanded="idBarisTerbuka === item.id_modal ? 'true' : 'false'"
                        :aria-controls="`${idPrefix}-detail-${idx}`"
                        @click="toggleDetailBaris(item.id_modal)"
                        class="px-2 py-1 rounded-control border border-border bg-surface hover:bg-surface-subtle text-[11px] font-medium text-text-muted hover:text-text transition-colors cursor-pointer"
                      >
                        {{ idBarisTerbuka === item.id_modal ? 'Tutup' : 'Detail' }}
                      </button>
                      <button
                        type="button"
                        :aria-label="`Edit mutasi ${item.nama_broker} tanggal ${formatTanggalTampilan(item.tanggal)}`"
                        @click="mulaiEditMutasi(item)"
                        class="px-2.5 py-1 rounded-control border border-accent/30 bg-accent-soft hover:border-accent text-[11px] font-semibold text-accent transition-colors cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </td>
                </tr>

                <tr
                  v-if="idBarisTerbuka === item.id_modal"
                  :id="`${idPrefix}-detail-${idx}`"
                  class="bg-row-zebra/70"
                >
                  <td colspan="9" class="px-4 py-3 text-xs border-t border-border/60">
                    <dl class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-2.5">
                      <div class="space-y-0.5">
                        <dt class="text-[11px] font-medium text-text-muted">ID Mutasi</dt>
                        <dd class="font-mono text-text break-all">{{ item.id_modal }}</dd>
                      </div>
                      <div class="space-y-0.5">
                        <dt class="text-[11px] font-medium text-text-muted">Mata Uang &amp; Instrumen</dt>
                        <dd class="text-text">{{ item.instrumen }} ({{ item.mata_uang }})</dd>
                      </div>
                      <div class="space-y-0.5 sm:col-span-2">
                        <dt class="text-[11px] font-medium text-text-muted">Catatan Lengkap</dt>
                        <dd class="text-text whitespace-pre-wrap break-words">
                          {{ item.catatan || 'Tidak ada catatan.' }}
                        </dd>
                      </div>
                      <div
                        v-if="isAdminSaldoAwalTersisa(item)"
                        class="sm:col-span-2 lg:col-span-4 text-warning"
                      >
                        Baris Saldo Awal ini memiliki biaya admin lama sebesar
                        {{ formatMataUang(item.biaya_admin, item.mata_uang) }} yang diabaikan dalam perhitungan saldo terealisasi.
                      </div>
                    </dl>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <div
          v-else
          class="p-8 text-center text-xs text-text-muted"
        >
          Belum ada mutasi modal tercatat.
        </div>
      </section>
    </template>
  </main>
</template>