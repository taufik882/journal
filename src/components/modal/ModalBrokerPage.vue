<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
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
    return 'bg-[#22C55E]/10 text-[#22C55E] border border-[#22C55E]/20'
  }
  if (tipe === 'Withdraw') {
    return 'bg-[#EF4444]/10 text-[#EF4444] border border-[#EF4444]/20'
  }
  return 'bg-[#6366F1]/10 text-[#6366F1] border border-[#6366F1]/20'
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

const formValid = computed(() =>
  Object.values(errorPerField.value).every((pesan) => pesan.length === 0)
)

function harusTampilError(namaField) {
  return Boolean(
    (touched.value[namaField] || pernahSubmit.value) && errorPerField.value[namaField]
  )
}

function kelasInput(namaField) {
  if (harusTampilError(namaField)) {
    return 'border-[#EF4444]/60 focus:border-[#EF4444] focus:ring-[#EF4444]'
  }
  return 'border-[#1E293B] focus:border-[#6366F1] focus:ring-[#6366F1]'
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
  <div class="max-w-7xl mx-auto p-4 sm:p-6 space-y-6 text-[#F8FAFC]">
    <!-- Header Halaman -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
      <div>
        <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">Modal Broker & Mutasi Kas</h2>
        <p class="text-xs text-[#94A3B8] mt-0.5">
          Pemisahan saldo terealisasi, modal terikat posisi open, dan kas tersedia per akun broker
        </p>
      </div>
      <div class="flex items-center gap-2">
        <span class="px-2.5 py-1 rounded text-[11px] font-mono bg-[#172033] text-[#94A3B8] border border-[#1E293B]">
          IDR & USD
        </span>
        <button
          type="button"
          :disabled="sedangMemuatBatch"
          @click="muatDataBatch"
          class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#172033] hover:bg-[#1E293B] border border-[#1E293B] text-[#F8FAFC] transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          <span
            v-if="sedangMemuatBatch"
            class="animate-spin h-3.5 w-3.5 border-2 border-[#94A3B8] border-t-transparent rounded-full"
          ></span>
          <span>{{ sedangMemuatBatch ? 'Memuat...' : 'Muat Ulang' }}</span>
        </button>
      </div>
    </div>

    <!-- Error Pemuatan Batch (L6) -->
    <div
      v-if="errorMuatBatch"
      class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="text-xs font-semibold text-[#EF4444]">Gagal memuat data modal broker</p>
        <p class="text-xs text-[#EF4444]/85">{{ errorMuatBatch }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatBatch"
        @click="muatDataBatch"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-[#F8FAFC] border border-[#EF4444]/30 transition shrink-0"
      >
        Coba Lagi
      </button>
    </div>

    <!-- Peringatan Sinkronisasi Pasca-Simpan (L14) -->
    <div
      v-if="pesanPeringatanReload"
      class="p-4 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="text-xs font-semibold text-[#F59E0B]">Perlu Muat Ulang Data</p>
        <p class="text-xs text-[#F59E0B]/90">{{ pesanPeringatanReload }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatBatch"
        @click="muatDataBatch"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30 text-[#F8FAFC] border border-[#F59E0B]/30 transition shrink-0"
      >
        Muat Ulang Data
      </button>
    </div>

    <!-- Form Tambah / Edit Mutasi Modal -->
    <form
      novalidate
      @submit.prevent="handleSubmit"
      class="bg-[#172033] border border-[#1E293B] rounded-xl shadow-lg p-5 sm:p-6 space-y-5"
    >
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
        <div>
          <h3 class="text-sm font-bold text-[#F8FAFC]">
            {{ isModeEdit ? 'Edit Mutasi Modal' : 'Catat Mutasi Modal Baru' }}
          </h3>
          <p class="text-xs text-[#94A3B8] mt-0.5">
            Biaya admin diterapkan pada Deposit dan Withdraw untuk menjaga integritas arus kas
          </p>
        </div>
        <div v-if="isModeEdit" class="flex items-center gap-2">
          <span class="px-2 py-0.5 text-[10px] font-mono rounded bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/30">
            MODE EDIT
          </span>
          <button
            type="button"
            @click="batalEdit"
            class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#0B1120] border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] transition"
          >
            Batal Edit
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <FieldLabel
            label="Tanggal Mutasi"
            keterangan="Tanggal efektif saldo awal, deposit, atau penarikan dana di akun broker (format WIB)."
          />
          <input
            v-model="form.tanggal"
            type="date"
            @blur="touched.tanggal = true"
            :class="kelasInput('tanggal')"
            class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] font-mono focus:outline-none focus:ring-1 transition"
          />
          <p v-if="harusTampilError('tanggal')" class="text-[11px] text-[#EF4444] mt-1">
            {{ errorPerField.tanggal }}
          </p>
        </div>

        <div>
          <FieldLabel
            label="Instrumen"
            keterangan="Saham wajib IDR, Forex wajib USD, dan Kripto mendukung IDR maupun USD (setara USDT)."
          />
          <select
            v-model="form.instrumen"
            @change="handleGantiInstrumen"
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
          >
            <option v-for="inst in ALLOWED_INSTRUMEN" :key="inst" :value="inst">
              {{ inst }}
            </option>
          </select>
        </div>

        <div>
          <FieldLabel
            label="Mata Uang"
            keterangan="Nilai IDR dibulatkan ke 0 desimal (Rupiah penuh) dan USD dibulatkan ke 2 desimal. USDT dicatat sebagai USD."
          />
          <select
            v-model="form.mata_uang"
            :disabled="opsiMataUang.length === 1"
            @change="handleGantiMataUang"
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] font-mono focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <option v-for="uang in opsiMataUang" :key="uang" :value="uang">
              {{ uang === 'USD' && form.instrumen === 'Kripto' ? 'USD (setara USDT)' : uang }}
            </option>
          </select>
        </div>

        <div>
          <FieldLabel
            label="Nama Broker"
            keterangan="Diambil dari daftar aktif Konfigurasi_Fee serta mutasi sebelumnya. Pilih input manual bila broker belum terdaftar."
          />
          <select
            v-if="tampilkanDropdownBroker"
            :value="nilaiSelectBroker"
            @change="handlePilihBroker"
            @blur="touched.nama_broker = true"
            :class="kelasInput('nama_broker')"
            class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-1 transition"
          >
            <option value="">Pilih broker...</option>
            <option v-for="nama in opsiBrokerTersedia" :key="nama" :value="nama">
              {{ nama }}
            </option>
            <option :value="OPSI_BROKER_MANUAL">+ Broker lainnya (input manual)</option>
          </select>
          <div v-else class="mt-1 space-y-1">
            <input
              v-model="form.nama_broker"
              type="text"
              placeholder="Contoh: BRI Sekuritas / Triv"
              @blur="touched.nama_broker = true"
              :class="kelasInput('nama_broker')"
              class="w-full bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:ring-1 transition"
            />
            <button
              v-if="opsiBrokerTersedia.length > 0"
              type="button"
              @click="kembaliKeDaftarBroker"
              class="text-[11px] text-[#06B6D4] hover:underline"
            >
              Pilih dari daftar broker
            </button>
          </div>
          <p v-if="harusTampilError('nama_broker')" class="text-[11px] text-[#EF4444] mt-1">
            {{ errorPerField.nama_broker }}
          </p>
        </div>

        <div>
          <FieldLabel
            label="Tipe Mutasi"
            keterangan="Saldo Awal untuk saldo pembuka akun, Deposit untuk dana masuk, dan Withdraw untuk penarikan dana keluar."
          />
          <select
            v-model="form.tipe_mutasi"
            @change="handleGantiTipeMutasi"
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
          >
            <option v-for="tipe in ALLOWED_MUTASI_MODAL" :key="tipe" :value="tipe">
              {{ formatLabelTipeMutasi(tipe) }}
            </option>
          </select>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <FieldLabel
              :label="`Nominal (${form.mata_uang})`"
              keterangan="Jumlah pokok mutasi sebelum perhitungan biaya admin. Angka bebas diterima lalu dibulatkan sesuai aturan mata uang."
            />
            <input
              v-model="form.nominal"
              type="number"
              step="any"
              inputmode="decimal"
              :placeholder="form.mata_uang === 'IDR' ? '1000000' : '100.00'"
              @blur="touched.nominal = true"
              :class="kelasInput('nominal')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('nominal')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.nominal }}
            </p>
          </div>

          <div>
            <FieldLabel
              :label="`Biaya Admin (${form.mata_uang})`"
              keterangan="Hanya berlaku untuk Deposit (mengurangi dana masuk) dan Withdraw (menambah dana terpotong). Diabaikan pada Saldo Awal."
            />
            <input
              v-model="form.biaya_admin"
              type="number"
              step="any"
              inputmode="decimal"
              :disabled="isSaldoAwal"
              placeholder="0"
              @blur="touched.biaya_admin = true"
              :class="kelasInput('biaya_admin')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed"
            />
            <p v-if="harusTampilError('biaya_admin')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.biaya_admin }}
            </p>
          </div>
        </div>
      </div>

      <!-- Catatan & Preview Dampak Bersih -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div class="lg:col-span-2">
          <FieldLabel
            label="Catatan (Opsional)"
            keterangan="Referensi singkat seperti bank pengirim, jaringan transfer, atau keterangan penyesuaian saldo."
          />
          <input
            v-model="form.catatan"
            type="text"
            placeholder="Contoh: Transfer via BI-Fast / top up margin bulanan"
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
          />
        </div>

        <div class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-3 space-y-1">
          <div class="flex items-center justify-between text-[11px] text-[#94A3B8]">
            <span>Dampak Bersih ke Saldo</span>
            <span class="font-mono">{{ form.mata_uang }}</span>
          </div>
          <p
            class="text-base font-bold font-mono tabular-nums"
            :class="[
              previewMutasi === null
                ? 'text-[#94A3B8]'
                : previewMutasi.dampak >= 0
                  ? 'text-[#22C55E]'
                  : 'text-[#EF4444]',
            ]"
          >
            <template v-if="previewMutasi !== null">
              {{ previewMutasi.dampak > 0 ? '+' : '' }}{{ formatMataUang(previewMutasi.dampak, form.mata_uang) }}
            </template>
            <template v-else>-</template>
          </p>
          <p v-if="previewMutasi?.adaPembulatan" class="text-[11px] text-[#F59E0B]">
            Akan dibulatkan ke {{ desimalForm }} desimal saat disimpan.
          </p>
        </div>
      </div>

      <div
        v-if="pesanErrorForm"
        class="p-3 bg-[#EF4444]/10 border border-[#EF4444]/25 rounded-lg text-xs text-[#EF4444]"
      >
        {{ pesanErrorForm }}
      </div>

      <div
        v-if="pesanSukses"
        class="p-3 bg-[#22C55E]/10 border border-[#22C55E]/25 rounded-lg text-xs text-[#22C55E] font-semibold"
      >
        {{ pesanSukses }}
      </div>

      <div class="flex items-center justify-end gap-3 pt-1">
        <button
          v-if="isModeEdit"
          type="button"
          @click="batalEdit"
          class="px-4 py-2.5 rounded-lg text-sm font-semibold bg-[#0B1120] border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] transition"
        >
          Batal
        </button>
        <button
          type="submit"
          :disabled="modalBrokerStore.sedangMenyimpan"
          class="px-5 py-2.5 bg-[#6366F1] hover:bg-[#6366F1]/90 text-white font-semibold rounded-lg text-sm transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          <span
            v-if="modalBrokerStore.sedangMenyimpan"
            class="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"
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
      </div>
    </form>

    <!-- Filter Instrumen -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="tab in FILTER_INSTRUMEN"
          :key="tab"
          type="button"
          @click="filterInstrumen = tab"
          class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition"
          :class="
            filterInstrumen === tab
              ? 'bg-[#6366F1] text-white border-[#6366F1]'
              : 'bg-[#172033] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
          "
        >
          {{ tab }}
        </button>
      </div>
      <span v-if="berhasilMuatAwal" class="text-[11px] font-mono text-[#94A3B8]">
        {{ daftarKelompokTerfilter.length }} KELOMPOK BROKER
      </span>
    </div>

    <!-- Peringatan Validasi Data Sheet (Bila Ada Baris Bermasalah) -->
    <div
      v-if="berhasilMuatAwal && daftarPeringatanData.length > 0"
      class="p-4 bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-xl space-y-1.5"
    >
      <p class="text-xs font-semibold text-[#F59E0B]">
        Catatan Integritas Data ({{ daftarPeringatanData.length }})
      </p>
      <ul class="text-xs text-[#F59E0B]/90 list-disc list-inside space-y-0.5">
        <li v-for="(pesan, idx) in daftarPeringatanData" :key="idx">{{ pesan }}</li>
      </ul>
    </div>

    <!-- Skeleton Loading State -->
    <div v-if="sedangMemuatBatch && !berhasilMuatAwal" class="space-y-6 animate-pulse">
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="h-44 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-44 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      </div>
      <div class="h-56 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
    </div>

    <template v-else-if="berhasilMuatAwal">
      <!-- Ringkasan 3 Indikator per (nama_broker, instrumen, mata_uang) -->
      <div v-if="daftarKelompokTerfilter.length > 0" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <article
          v-for="grup in daftarKelompokTerfilter"
          :key="grup.kunci"
          class="bg-[#172033] border border-[#1E293B] rounded-xl p-5 space-y-4 shadow-lg"
        >
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div class="flex items-center gap-2 min-w-0">
              <h3 class="text-sm font-bold text-[#F8FAFC] truncate">{{ grup.nama_broker }}</h3>
              <span class="px-2 py-0.5 text-[10px] font-mono rounded bg-[#0B1120] border border-[#1E293B] text-[#94A3B8]">
                {{ grup.instrumen }}
              </span>
              <span class="px-2 py-0.5 text-[10px] font-mono rounded bg-[#6366F1]/10 border border-[#6366F1]/20 text-[#6366F1]">
                {{ grup.mata_uang }}
              </span>
            </div>
            <div class="flex items-center gap-2 text-[10px] font-mono text-[#94A3B8]">
              <span>{{ grup.jumlahOpen }} OPEN</span>
              <span>{{ grup.jumlahClosed }} CLOSED</span>
            </div>
          </div>

          <!-- 3 Indikator Utama -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-3">
              <p class="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Saldo Terealisasi
              </p>
              <p
                class="text-sm font-bold font-mono tabular-nums mt-1"
                :class="grup.saldoTerealisasi >= 0 ? 'text-[#F8FAFC]' : 'text-[#EF4444]'"
              >
                {{ formatMataUang(grup.saldoTerealisasi, grup.mata_uang) }}
              </p>
            </div>

            <div class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-3">
              <p class="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Modal Terikat Open
              </p>
              <p class="text-sm font-bold font-mono tabular-nums mt-1 text-[#06B6D4]">
                {{ formatMataUang(grup.modalTerikatOpen, grup.mata_uang) }}
              </p>
            </div>

            <div class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-3">
              <p class="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Kas Tersedia
              </p>
              <p
                class="text-sm font-bold font-mono tabular-nums mt-1"
                :class="grup.kasTersedia >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
              >
                {{ formatMataUang(grup.kasTersedia, grup.mata_uang) }}
              </p>
            </div>
          </div>

          <!-- Rincian Komponen Perhitungan -->
          <dl class="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-[11px] pt-1">
            <div>
              <dt class="text-[#94A3B8]">Saldo Awal</dt>
              <dd class="font-mono tabular-nums text-[#F8FAFC]">
                {{ formatMataUang(grup.saldoAwal, grup.mata_uang) }}
              </dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Deposit Bersih</dt>
              <dd class="font-mono tabular-nums text-[#22C55E]">
                {{ formatMataUang(grup.totalDepositBersih, grup.mata_uang) }}
              </dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Withdraw (+Admin)</dt>
              <dd class="font-mono tabular-nums text-[#EF4444]">
                {{ formatMataUang(grup.totalWithdrawTotal, grup.mata_uang) }}
              </dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Total Biaya Admin</dt>
              <dd class="font-mono tabular-nums text-[#94A3B8]">
                {{ formatMataUang(grup.totalBiayaAdmin, grup.mata_uang) }}
              </dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">PnL Closed (Net)</dt>
              <dd
                class="font-mono tabular-nums font-semibold"
                :class="grup.totalProfitLossTerealisasi >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
              >
                {{ formatMataUang(grup.totalProfitLossTerealisasi, grup.mata_uang) }}
              </dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Fee Entry Open</dt>
              <dd class="font-mono tabular-nums text-[#F59E0B]">
                {{ formatMataUang(grup.totalFeeEntryOpen, grup.mata_uang) }}
              </dd>
            </div>
          </dl>
        </article>
      </div>

      <div
        v-else
        class="bg-[#172033] border border-[#1E293B] rounded-xl p-8 text-center text-xs text-[#94A3B8] font-mono"
      >
        BELUM ADA DATA BROKER UNTUK FILTER INI
      </div>

      <!-- Tabel Riwayat Mutasi Modal -->
      <div class="bg-[#172033] rounded-xl border border-[#1E293B] shadow-lg overflow-hidden">
        <div class="px-5 py-4 border-b border-[#1E293B] bg-[#0B1120]/40 flex items-center justify-between">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Riwayat Mutasi Modal
          </h3>
          <span class="text-[10px] font-mono text-[#94A3B8]">
            {{ daftarModalTerfilter.length }} ENTRI
          </span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-[#1E293B] bg-[#0B1120]/20 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                <th class="py-3 px-4">Tanggal</th>
                <th class="py-3 px-4">Broker</th>
                <th class="py-3 px-4">Instrumen</th>
                <th class="py-3 px-4">Tipe</th>
                <th class="py-3 px-4 text-right">Nominal</th>
                <th class="py-3 px-4 text-right">Biaya Admin</th>
                <th class="py-3 px-4 text-right">Dampak Bersih</th>
                <th class="py-3 px-4">Catatan</th>
                <th class="py-3 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1E293B]/60 text-xs font-mono">
              <tr
                v-for="item in daftarModalTerfilter"
                :key="item.id_modal"
                class="hover:bg-[#1E293B]/40 transition-colors"
                :class="idSedangDiedit === item.id_modal ? 'bg-[#6366F1]/10' : ''"
              >
                <td class="py-3 px-4 text-[#94A3B8] whitespace-nowrap">
                  {{ formatTanggalTampilan(item.tanggal) }}
                </td>
                <td class="py-3 px-4 font-sans font-semibold text-[#F8FAFC] whitespace-nowrap">
                  {{ item.nama_broker }}
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <span class="text-[#94A3B8]">{{ item.instrumen }}</span>
                  <span class="ml-1.5 text-[10px] text-[#6366F1]">{{ item.mata_uang }}</span>
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <span
                    class="px-2 py-0.5 text-[10px] rounded font-bold"
                    :class="kelasBadgeTipe(item.tipe_mutasi)"
                  >
                    {{ formatLabelTipeMutasi(item.tipe_mutasi) }}
                  </span>
                </td>
                <td class="py-3 px-4 text-right tabular-nums text-[#F8FAFC] whitespace-nowrap">
                  {{ formatMataUang(item.nominal, item.mata_uang) }}
                </td>
                <td class="py-3 px-4 text-right tabular-nums text-[#94A3B8] whitespace-nowrap">
                  <template v-if="item.tipe_mutasi === 'Saldo_Awal' && !isAdminSaldoAwalTersisa(item)">
                    -
                  </template>
                  <template v-else-if="isAdminSaldoAwalTersisa(item)">
                    <span>{{ formatMataUang(item.biaya_admin, item.mata_uang) }}</span>
                    <span class="block text-[10px] text-[#F59E0B] font-sans">diabaikan</span>
                  </template>
                  <template v-else>
                    {{ formatMataUang(item.biaya_admin ?? 0, item.mata_uang) }}
                  </template>
                </td>
                <td
                  class="py-3 px-4 text-right tabular-nums font-bold whitespace-nowrap"
                  :class="
                    hitungDampakBaris(item) === null
                      ? 'text-[#94A3B8]'
                      : hitungDampakBaris(item) >= 0
                        ? 'text-[#22C55E]'
                        : 'text-[#EF4444]'
                  "
                >
                  <template v-if="hitungDampakBaris(item) !== null">
                    {{ hitungDampakBaris(item) > 0 ? '+' : '' }}{{ formatMataUang(hitungDampakBaris(item), item.mata_uang) }}
                  </template>
                  <template v-else>-</template>
                </td>
                <td class="py-3 px-4 font-sans text-[#94A3B8] max-w-xs truncate">
                  {{ item.catatan || '-' }}
                </td>
                <td class="py-3 px-4 text-center whitespace-nowrap">
                  <button
                    type="button"
                    @click="mulaiEditMutasi(item)"
                    class="px-2.5 py-1 rounded bg-[#0B1120] border border-[#1E293B] text-[11px] font-sans font-semibold text-[#06B6D4] hover:border-[#06B6D4]/50 hover:bg-[#06B6D4]/10 transition"
                  >
                    Edit
                  </button>
                </td>
              </tr>
            </tbody>
          </table>

          <div
            v-if="daftarModalTerfilter.length === 0"
            class="p-8 text-center text-xs text-[#94A3B8] font-mono"
          >
            BELUM ADA MUTASI MODAL TERCATAT
          </div>
        </div>
      </div>
    </template>
  </div>
</template>