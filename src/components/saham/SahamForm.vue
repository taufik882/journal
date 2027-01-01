<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import { normalisasiNamaBroker, useConfigFeeStore } from '@/stores/configFeeStore'
import { useSahamStore } from '@/stores/sahamStore'
import { ambilTanggalHariIniLokal, isTanggalValid } from '@/utils/dateHelper'
import { formatMataUang, keDecimal } from '@/utils/decimalHelper'
import {
  ambilFraksiBEI,
  hitungTransaksiSaham,
  validasiHargaBEI,
} from '@/utils/tradeCalculators'
import FieldLabel from '@/components/common/FieldLabel.vue'

const OPSI_BROKER_MANUAL = '__MANUAL__'
const DAFTAR_SHEET_BATCH = [
  apiService.NAMA_SHEET.SAHAM,
  apiService.NAMA_SHEET.CONFIG_FEE,
]

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const configFeeStore = useConfigFeeStore()
const sahamStore = useSahamStore()

const sedangMemuatBatch = ref(false)
const berhasilMuatAwal = ref(false)
const errorMuatBatch = ref('')
const errorTransaksiTidakDitemukan = ref('')

const form = ref(buatFormKosong())
const tarifAktif = ref(buatTarifKosong())
const sumberTarif = ref('manual')

const idSedangDiedit = ref(null)
const brokerLamaEdit = ref('')
const brokerManualDipilihUser = ref(false)
const feeEntryOverrideDariLama = ref(false)
const feeExitOverrideDariLama = ref(false)
const acuanEditLama = ref({ lot: '', harga_entry: '', harga_exit: '' })

const pernahSubmit = ref(false)
const touched = ref(buatTouchedKosong())
const sedangResetPascaSimpan = ref(false)

const pesanSukses = ref('')
const pesanErrorForm = ref('')
const pesanPeringatanReload = ref('')

let timerSukses = null

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

function normalisasiQueryParam(nilai) {
  if (Array.isArray(nilai)) {
    return String(nilai[0] ?? '').trim()
  }
  return String(nilai ?? '').trim()
}

function buatFormKosong() {
  return {
    tanggal: ambilTanggalHariIniLokal(),
    ticker: '',
    broker: '',
    arah: 'Long',
    status: 'Closed',
    lot: '',
    harga_entry: '',
    stop_loss: '',
    take_profit: '',
    harga_exit: '',
    papan_pemantauan_khusus: false,
    fee_entry_override: '',
    fee_exit_override: '',
    catatan: '',
  }
}

function buatTarifKosong() {
  return {
    fee_entry_rate: '0',
    fee_exit_rate: '0',
    pajak_jual_persen: '0',
    fee_min: '0',
  }
}

function buatTouchedKosong() {
  return {
    tanggal: false,
    ticker: false,
    broker: false,
    lot: false,
    harga_entry: false,
    stop_loss: false,
    take_profit: false,
    harga_exit: false,
    fee_entry_override: false,
    fee_exit_override: false,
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

function keStringInput(nilai, fallback = '') {
  if (nilai === null || nilai === undefined || nilai === '') {
    return fallback
  }
  return String(nilai)
}

function cariConfigSaham(namaBroker, sertakanNonAktif = false) {
  return configFeeStore.cariKonfigurasiFee({
    namaBroker,
    instrumen: 'Saham',
    tipeProduk: 'Reguler',
    mataUang: 'IDR',
    sertakanNonAktif,
  })
}

function terapkanTarifDariConfig(namaBroker, opsi = {}) {
  const config = cariConfigSaham(namaBroker, opsi.sertakanNonAktif === true)
  if (config) {
    tarifAktif.value = {
      fee_entry_rate: keStringInput(config.fee_entry_rate, '0'),
      fee_exit_rate: keStringInput(config.fee_exit_rate, '0'),
      pajak_jual_persen: keStringInput(config.pajak_jual_persen, '0'),
      fee_min: keStringInput(config.fee_min, '0'),
    }
    sumberTarif.value = 'config'
    return true
  }

  tarifAktif.value = buatTarifKosong()
  sumberTarif.value = 'manual'
  return false
}

const isModeEdit = computed(() => idSedangDiedit.value !== null)
const isStatusClosed = computed(() => form.value.status === 'Closed')

const configAktifBrokerSaatIni = computed(() =>
  cariConfigSaham(form.value.broker, false)
)

const opsiBrokerTersedia = computed(() => {
  const petaNama = new Map()
  const dariConfig = configFeeStore.ambilDaftarBroker('Saham', {
    tipeProduk: 'Reguler',
    mataUang: 'IDR',
  })

  for (const nama of dariConfig) {
    const kunci = normalisasiNamaBroker(nama)
    if (kunci && !petaNama.has(kunci)) {
      petaNama.set(kunci, nama)
    }
  }

  for (const tx of sahamStore.daftarTransaksi) {
    const nama = String(tx.broker ?? '').trim()
    const kunci = normalisasiNamaBroker(nama)
    if (kunci && !petaNama.has(kunci)) {
      petaNama.set(kunci, nama)
    }
  }

  const brokerSaatIni = String(form.value.broker ?? '').trim()
  const kunciSaatIni = normalisasiNamaBroker(brokerSaatIni)
  if (kunciSaatIni && !petaNama.has(kunciSaatIni)) {
    petaNama.set(kunciSaatIni, brokerSaatIni)
  }

  return Array.from(petaNama.values()).sort((a, b) => a.localeCompare(b, 'id'))
})

const tampilkanDropdownBroker = computed(
  () => opsiBrokerTersedia.value.length > 0 && !brokerManualDipilihUser.value
)

const nilaiSelectBroker = computed(() => {
  const target = normalisasiNamaBroker(form.value.broker)
  if (!target) return ''
  const cocok = opsiBrokerTersedia.value.find(
    (nama) => normalisasiNamaBroker(nama) === target
  )
  return cocok ?? ''
})

function resetStateKeBaru() {
  idSedangDiedit.value = null
  brokerLamaEdit.value = ''
  errorTransaksiTidakDitemukan.value = ''
  form.value = buatFormKosong()
  tarifAktif.value = buatTarifKosong()
  sumberTarif.value = 'manual'
  brokerManualDipilihUser.value = false
  feeEntryOverrideDariLama.value = false
  feeExitOverrideDariLama.value = false
  acuanEditLama.value = { lot: '', harga_entry: '', harga_exit: '' }
  pernahSubmit.value = false
  touched.value = buatTouchedKosong()
  sahamStore.bersihkanError()
}

function terapkanTransaksiKeForm(tx, aksiQuery) {
  idSedangDiedit.value = tx.id_transaksi
  brokerLamaEdit.value = String(tx.broker ?? '').trim()
  errorTransaksiTidakDitemukan.value = ''
  pernahSubmit.value = false
  touched.value = buatTouchedKosong()

  const statusAwal = aksiQuery === 'tutup'
    ? 'Closed'
    : tx.status === 'Open'
      ? 'Open'
      : 'Closed'

  const lotStr = keStringInput(tx.lot)
  const entryStr = keStringInput(tx.harga_entry)
  const exitStr = keStringInput(tx.harga_exit)

  form.value = {
    tanggal: tx.tanggal || ambilTanggalHariIniLokal(),
    ticker: String(tx.ticker ?? '').trim().toUpperCase(),
    broker: brokerLamaEdit.value,
    arah: 'Long',
    status: statusAwal,
    lot: lotStr,
    harga_entry: entryStr,
    stop_loss: keStringInput(tx.stop_loss),
    take_profit: keStringInput(tx.take_profit),
    harga_exit: exitStr,
    papan_pemantauan_khusus: Boolean(tx.papan_pemantauan_khusus),
    fee_entry_override: !isKosong(tx.fee_entry) ? String(tx.fee_entry) : '',
    fee_exit_override:
      tx.status === 'Closed' && !isKosong(tx.fee_exit) ? String(tx.fee_exit) : '',
    catatan: String(tx.catatan ?? ''),
  }

  feeEntryOverrideDariLama.value = !isKosong(tx.fee_entry)
  feeExitOverrideDariLama.value = tx.status === 'Closed' && !isKosong(tx.fee_exit)
  acuanEditLama.value = {
    lot: lotStr,
    harga_entry: entryStr,
    harga_exit: exitStr,
  }

  const punyaSnapshot =
    !isKosong(tx.fee_entry_rate_snapshot) ||
    !isKosong(tx.fee_exit_rate_snapshot) ||
    !isKosong(tx.pajak_jual_snapshot)

  if (punyaSnapshot) {
    // Skema Sheet belum menyimpan fee_min_snapshot sehingga default 0 bila dihitung ulang
    tarifAktif.value = {
      fee_entry_rate: keStringInput(tx.fee_entry_rate_snapshot, '0'),
      fee_exit_rate: keStringInput(tx.fee_exit_rate_snapshot, '0'),
      pajak_jual_persen: keStringInput(tx.pajak_jual_snapshot, '0'),
      fee_min: '0',
    }
    sumberTarif.value = 'snapshot'
  } else {
    terapkanTarifDariConfig(brokerLamaEdit.value, { sertakanNonAktif: true })
  }

  const targetBroker = normalisasiNamaBroker(brokerLamaEdit.value)
  const adaDiOpsi = opsiBrokerTersedia.value.some(
    (nama) => normalisasiNamaBroker(nama) === targetBroker
  )
  brokerManualDipilihUser.value = !adaDiOpsi && targetBroker.length > 0
}

function sinkronkanModeDariRoute() {
  const idQuery = normalisasiQueryParam(route.query.edit)
  const aksiQuery = normalisasiQueryParam(route.query.aksi).toLowerCase()

  if (!idQuery) {
    if (sedangResetPascaSimpan.value) {
      resetStateKeBaru()
      sedangResetPascaSimpan.value = false
      return
    }
    if (idSedangDiedit.value !== null || errorTransaksiTidakDitemukan.value) {
      resetStateKeBaru()
    }
    return
  }

  if (!berhasilMuatAwal.value) {
    return
  }

  if (idQuery !== idSedangDiedit.value) {
    bersihkanTimerSukses()
    pesanSukses.value = ''
    pesanErrorForm.value = ''
    pesanPeringatanReload.value = ''
  }

  const tx = sahamStore.ambilTransaksiById(idQuery)
  if (!tx) {
    idSedangDiedit.value = null
    errorTransaksiTidakDitemukan.value =
      `Transaksi dengan ID "${idQuery}" tidak ditemukan di tab Transaksi_Saham.`
    return
  }

  terapkanTransaksiKeForm(tx, aksiQuery)
}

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
    sahamStore.terapkanDaftarTransaksi(batch[apiService.NAMA_SHEET.SAHAM])

    berhasilMuatAwal.value = true
    pesanPeringatanReload.value = ''
    sinkronkanModeDariRoute()
  } catch (error) {
    errorMuatBatch.value =
      error?.message || 'Gagal memuat data transaksi saham dan konfigurasi fee.'
  } finally {
    sedangMemuatBatch.value = false
  }
}

watch(
  [() => route.query.edit, () => route.query.aksi, berhasilMuatAwal],
  () => {
    sinkronkanModeDariRoute()
  }
)

onMounted(() => {
  muatDataBatch()
})

onBeforeUnmount(() => {
  bersihkanTimerSukses()
})

function handlePilihBroker(event) {
  const nilai = event.target.value
  touched.value.broker = true

  if (nilai === OPSI_BROKER_MANUAL) {
    brokerManualDipilihUser.value = true
    form.value.broker = ''
    tarifAktif.value = buatTarifKosong()
    sumberTarif.value = 'manual'
    return
  }

  brokerManualDipilihUser.value = false
  form.value.broker = nilai
  if (!nilai) {
    tarifAktif.value = buatTarifKosong()
    sumberTarif.value = 'manual'
    return
  }

  const brokerBerubahSaatEdit =
    isModeEdit.value &&
    normalisasiNamaBroker(nilai) !== normalisasiNamaBroker(brokerLamaEdit.value)

  if (!isModeEdit.value || brokerBerubahSaatEdit || sumberTarif.value !== 'snapshot') {
    terapkanTarifDariConfig(nilai, { sertakanNonAktif: isModeEdit.value && !brokerBerubahSaatEdit })
  }
}

function handleInputBrokerManual() {
  const brokerSaatIni = String(form.value.broker ?? '').trim()
  if (!brokerSaatIni) {
    tarifAktif.value = buatTarifKosong()
    sumberTarif.value = 'manual'
    return
  }

  const brokerBerubahSaatEdit =
    isModeEdit.value &&
    normalisasiNamaBroker(brokerSaatIni) !== normalisasiNamaBroker(brokerLamaEdit.value)

  if (!isModeEdit.value || brokerBerubahSaatEdit || sumberTarif.value !== 'snapshot') {
    terapkanTarifDariConfig(brokerSaatIni, {
      sertakanNonAktif: isModeEdit.value && !brokerBerubahSaatEdit,
    })
  }
}

function kembaliKeDaftarBroker() {
  brokerManualDipilihUser.value = false
  form.value.broker = ''
  tarifAktif.value = buatTarifKosong()
  sumberTarif.value = 'manual'
}

function gantiStatusTransaksi(statusBaru) {
  form.value.status = statusBaru
  if (statusBaru === 'Open') {
    touched.value.harga_exit = false
    touched.value.fee_exit_override = false
  }
}

function terapkanTarifBrokerSaatIni() {
  if (!form.value.broker.trim()) return
  terapkanTarifDariConfig(form.value.broker, { sertakanNonAktif: false })
}

function resetOverrideFeeEntry() {
  form.value.fee_entry_override = ''
  feeEntryOverrideDariLama.value = false
  touched.value.fee_entry_override = false
}

function resetOverrideFeeExit() {
  form.value.fee_exit_override = ''
  feeExitOverrideDariLama.value = false
  touched.value.fee_exit_override = false
}

function labelFraksiHarga(nilai) {
  if (form.value.papan_pemantauan_khusus) {
    return 'Fraksi: Rp1 (FCA)'
  }
  if (isKosong(nilai)) {
    return 'Fraksi BEI otomatis (Rp1 s/d Rp25)'
  }
  try {
    const angka = keDecimal(nilai, 'Harga')
    if (angka.lte(0)) {
      return 'Fraksi BEI otomatis (Rp1 s/d Rp25)'
    }
    return `Fraksi BEI: Rp${ambilFraksiBEI(angka, false)}`
  } catch {
    return 'Fraksi BEI otomatis (Rp1 s/d Rp25)'
  }
}

function validasiOverrideFee(nilai, label) {
  if (isKosong(nilai)) {
    return ''
  }
  try {
    const angka = keDecimal(nilai, label)
    if (angka.lt(0)) {
      return `${label} tidak boleh negatif.`
    }
    return ''
  } catch {
    return `${label} harus berupa angka yang valid.`
  }
}

const peringatanOverrideEntry = computed(() => {
  if (!isModeEdit.value || !feeEntryOverrideDariLama.value || isKosong(form.value.fee_entry_override)) {
    return ''
  }
  const berubah =
    String(form.value.lot ?? '').trim() !== acuanEditLama.value.lot ||
    String(form.value.harga_entry ?? '').trim() !== acuanEditLama.value.harga_entry
  return berubah
    ? 'Lot atau harga entry berubah. Periksa kembali override fee entry atau klik Reset ke otomatis.'
    : ''
})

const peringatanOverrideExit = computed(() => {
  if (
    !isModeEdit.value ||
    !isStatusClosed.value ||
    !feeExitOverrideDariLama.value ||
    isKosong(form.value.fee_exit_override)
  ) {
    return ''
  }
  const berubah =
    String(form.value.lot ?? '').trim() !== acuanEditLama.value.lot ||
    String(form.value.harga_exit ?? '').trim() !== acuanEditLama.value.harga_exit
  return berubah
    ? 'Lot atau harga exit berubah. Periksa kembali override fee exit atau klik Reset ke otomatis.'
    : ''
})

const errorPerField = computed(() => {
  const hasil = {
    tanggal: '',
    ticker: '',
    broker: '',
    lot: '',
    harga_entry: '',
    stop_loss: '',
    take_profit: '',
    harga_exit: '',
    fee_entry_override: '',
    fee_exit_override: '',
  }

  if (!isTanggalValid(form.value.tanggal)) {
    hasil.tanggal = 'Tanggal wajib berformat YYYY-MM-DD yang valid.'
  }

  if (!String(form.value.ticker ?? '').trim()) {
    hasil.ticker = 'Ticker saham wajib diisi.'
  }

  if (!String(form.value.broker ?? '').trim()) {
    hasil.broker = 'Broker saham wajib dipilih atau diisi.'
  }

  if (isKosong(form.value.lot)) {
    hasil.lot = 'Jumlah lot wajib diisi.'
  } else {
    try {
      const lotDecimal = keDecimal(form.value.lot, 'Lot saham')
      if (lotDecimal.lte(0) || !lotDecimal.isInteger()) {
        hasil.lot = 'Lot saham harus berupa bilangan bulat lebih dari 0.'
      }
    } catch {
      hasil.lot = 'Lot saham harus berupa angka bulat yang valid.'
    }
  }

  const papanKhusus = form.value.papan_pemantauan_khusus === true
  const cekEntry = validasiHargaBEI(form.value.harga_entry, papanKhusus, 'Harga entry')
  if (!cekEntry.valid) hasil.harga_entry = cekEntry.pesan

  const cekSl = validasiHargaBEI(form.value.stop_loss, papanKhusus, 'Stop loss')
  if (!cekSl.valid) hasil.stop_loss = cekSl.pesan

  const cekTp = validasiHargaBEI(form.value.take_profit, papanKhusus, 'Take profit')
  if (!cekTp.valid) hasil.take_profit = cekTp.pesan

  if (isStatusClosed.value) {
    const cekExit = validasiHargaBEI(form.value.harga_exit, papanKhusus, 'Harga exit')
    if (!cekExit.valid) hasil.harga_exit = cekExit.pesan
  }

  hasil.fee_entry_override = validasiOverrideFee(
    form.value.fee_entry_override,
    'Override fee entry'
  )

  if (isStatusClosed.value) {
    hasil.fee_exit_override = validasiOverrideFee(
      form.value.fee_exit_override,
      'Override fee exit'
    )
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

function kelasInput(namaField, aksenDefault = 'indigo') {
  if (harusTampilError(namaField)) {
    return 'border-[#EF4444]/60 focus:border-[#EF4444] focus:ring-[#EF4444]'
  }
  if (aksenDefault === 'red') {
    return 'border-[#1E293B] focus:border-[#EF4444] focus:ring-[#EF4444]'
  }
  if (aksenDefault === 'green') {
    return 'border-[#1E293B] focus:border-[#22C55E] focus:ring-[#22C55E]'
  }
  return 'border-[#1E293B] focus:border-[#6366F1] focus:ring-[#6366F1]'
}

const previewKalkulasi = computed(() => {
  if (!formValid.value) {
    return { hasil: null, peringatan: [] }
  }

  try {
    const hasil = hitungTransaksiSaham({
      arah: 'Long',
      status: form.value.status,
      lot: form.value.lot,
      harga_entry: form.value.harga_entry,
      stop_loss: form.value.stop_loss,
      take_profit: form.value.take_profit,
      harga_exit: isStatusClosed.value ? form.value.harga_exit : null,
      papan_pemantauan_khusus: form.value.papan_pemantauan_khusus === true,
      fee_entry_rate: tarifAktif.value.fee_entry_rate,
      fee_exit_rate: tarifAktif.value.fee_exit_rate,
      fee_min: tarifAktif.value.fee_min,
      pajak_jual_persen: tarifAktif.value.pajak_jual_persen,
      fee_entry_override: form.value.fee_entry_override,
      fee_exit_override: isStatusClosed.value ? form.value.fee_exit_override : '',
    })

    return {
      hasil,
      peringatan: hasil.peringatan ?? [],
    }
  } catch {
    return { hasil: null, peringatan: [] }
  }
})

const adaSelisihPembulatanFeeExit = computed(() => {
  const h = previewKalkulasi.value.hasil
  if (
    !h ||
    h.status !== 'Closed' ||
    h.komisi_jual === null ||
    h.pajak_jual === null ||
    h.fee_exit === null
  ) {
    return false
  }
  return h.komisi_jual + h.pajak_jual !== h.fee_exit
})

const jumlahLembarTampilan = computed(() => {
  const h = previewKalkulasi.value.hasil
  if (!h) return ''
  return `${new Intl.NumberFormat('id-ID').format(h.lot * 100)} lembar`
})

const labelSumberTarif = computed(() => {
  if (sumberTarif.value === 'snapshot') return 'Snapshot Tersimpan'
  if (sumberTarif.value === 'config') return 'Konfigurasi Aktif'
  return 'Manual / Rp0'
})

const kelasBadgeSumberTarif = computed(() => {
  if (sumberTarif.value === 'snapshot') {
    return 'bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/30'
  }
  if (sumberTarif.value === 'config') {
    return 'bg-[#22C55E]/10 text-[#22C55E] border-[#22C55E]/30'
  }
  return 'bg-[#1E293B] text-[#94A3B8] border-[#1E293B]'
})

async function batalEdit() {
  pesanErrorForm.value = ''
  errorTransaksiTidakDitemukan.value = ''
  if (normalisasiQueryParam(route.query.edit)) {
    await router.replace({ path: route.path, query: {} })
  }
  resetStateKeBaru()
}

async function handleSubmit() {
  pernahSubmit.value = true
  pesanErrorForm.value = ''
  pesanSukses.value = ''
  bersihkanTimerSukses()

  if (!formValid.value) {
    return
  }

  const dataKirim = {
    tanggal: form.value.tanggal,
    ticker: form.value.ticker,
    broker: form.value.broker,
    arah: 'Long',
    status: form.value.status,
    lot: form.value.lot,
    harga_entry: form.value.harga_entry,
    stop_loss: form.value.stop_loss,
    take_profit: form.value.take_profit,
    harga_exit: isStatusClosed.value ? form.value.harga_exit : null,
    papan_pemantauan_khusus: form.value.papan_pemantauan_khusus === true,
    fee_entry_rate: tarifAktif.value.fee_entry_rate,
    fee_exit_rate: tarifAktif.value.fee_exit_rate,
    pajak_jual_persen: tarifAktif.value.pajak_jual_persen,
    fee_min: tarifAktif.value.fee_min,
    fee_entry_override: form.value.fee_entry_override,
    fee_exit_override: isStatusClosed.value ? form.value.fee_exit_override : '',
    catatan: form.value.catatan,
  }

  const sedangEdit = isModeEdit.value
  const idTarget = idSedangDiedit.value
  const hasil = sedangEdit
    ? await sahamStore.updateTransaksiSaham(idTarget, dataKirim)
    : await sahamStore.simpanTransaksiBaru(dataKirim)

  if (!hasil.simpanBerhasil) {
    pesanErrorForm.value = hasil.error || 'Gagal menyimpan transaksi saham.'
    return
  }

  if (sedangEdit && normalisasiQueryParam(route.query.edit)) {
    sedangResetPascaSimpan.value = true
    await router.replace({ path: route.path, query: {} })
  } else {
    resetStateKeBaru()
  }

  if (!hasil.reloadBerhasil) {
    pesanPeringatanReload.value = hasil.error
    return
  }

  pesanPeringatanReload.value = ''
  pesanSukses.value = sedangEdit
    ? 'Perubahan transaksi saham berhasil disimpan.'
    : 'Transaksi saham baru berhasil disimpan ke jurnal.'
  jadwalkanSembunyikanSukses()
}
</script>

<template>
  <div class="max-w-4xl mx-auto p-4 sm:p-6 space-y-5 text-[#F8FAFC]">
    <!-- Error Pemuatan Awal (L6) -->
    <div
      v-if="errorMuatBatch"
      class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="text-xs font-semibold text-[#EF4444]">Gagal memuat data saham</p>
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

    <!-- Skeleton saat memuat ID Edit dari URL -->
    <div
      v-if="sedangMemuatBatch && !berhasilMuatAwal"
      class="p-6 bg-[#172033] border border-[#1E293B] rounded-xl animate-pulse space-y-4"
    >
      <div class="h-7 w-56 bg-[#0B1120] rounded"></div>
      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div class="h-10 bg-[#0B1120] rounded-lg"></div>
        <div class="h-10 bg-[#0B1120] rounded-lg"></div>
        <div class="h-10 bg-[#0B1120] rounded-lg"></div>
        <div class="h-10 bg-[#0B1120] rounded-lg"></div>
      </div>
      <div class="h-28 bg-[#0B1120] rounded-lg"></div>
    </div>

    <!-- Error ID Edit Tidak Ditemukan -->
    <div
      v-else-if="errorTransaksiTidakDitemukan"
      class="p-6 bg-[#172033] border border-[#EF4444]/30 rounded-xl space-y-4 text-center"
    >
      <p class="text-sm font-semibold text-[#EF4444]">{{ errorTransaksiTidakDitemukan }}</p>
      <button
        type="button"
        @click="batalEdit"
        class="px-4 py-2 rounded-lg text-xs font-semibold bg-[#6366F1] hover:bg-[#6366F1]/90 text-white transition"
      >
        Kembali ke Input Transaksi Baru
      </button>
    </div>

    <form
      v-else
      novalidate
      @submit.prevent="handleSubmit"
      class="p-5 sm:p-6 bg-[#172033] border border-[#1E293B] rounded-xl shadow-2xl space-y-6"
    >
      <!-- Header Komponen -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1E293B] pb-4">
        <div>
          <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">
            {{ isModeEdit ? 'Edit / Tutup Transaksi Saham' : 'Input Transaksi Saham BEI' }}
          </h2>
          <p class="text-xs text-[#94A3B8] mt-0.5">
            Posisi reguler khusus Long (1 lot = 100 lembar), fraksi resmi BEI, dan pembulatan Rupiah penuh
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2.5 py-1 text-[11px] font-mono font-semibold rounded bg-[#22C55E]/10 text-[#22C55E] border border-[#22C55E]/20">
            LONG ONLY
          </span>
          <span
            v-if="isModeEdit"
            class="px-2.5 py-1 text-[11px] font-mono font-semibold rounded bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/30"
          >
            MODE EDIT
          </span>
          <button
            v-if="isModeEdit"
            type="button"
            @click="batalEdit"
            class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#0B1120] border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] transition"
          >
            Batal Edit
          </button>
        </div>
      </div>

      <!-- Peringatan Konfigurasi Fee bila ada baris rusak/duplikat -->
      <div
        v-if="configFeeStore.peringatanConfig.length > 0"
        class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-lg text-[11px] text-[#F59E0B]/90 space-y-0.5"
      >
        <p class="font-semibold text-[#F59E0B]">Catatan Konfigurasi Fee:</p>
        <ul class="list-disc list-inside space-y-0.5">
          <li v-for="(pesan, idx) in configFeeStore.peringatanConfig" :key="idx">{{ pesan }}</li>
        </ul>
      </div>

      <!-- Seksi 1: Informasi Eksekusi & Status -->
      <div class="space-y-3">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Informasi Eksekusi
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <FieldLabel
              label="Tanggal"
              for-id="saham-tanggal"
              keterangan="Tanggal saat posisi dibuka dalam format YYYY-MM-DD (zona waktu WIB)."
            />
            <input
              id="saham-tanggal"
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
              label="Ticker"
              for-id="saham-ticker"
              keterangan="Kode saham resmi di Bursa Efek Indonesia, contoh BBCA, TLKM, atau GOTO."
            />
            <input
              id="saham-ticker"
              v-model="form.ticker"
              type="text"
              placeholder="BBCA"
              @blur="touched.ticker = true"
              :class="kelasInput('ticker')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono uppercase font-bold tracking-wide focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('ticker')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.ticker }}
            </p>
          </div>

          <div>
            <FieldLabel
              label="Broker / Sekuritas"
              for-id="saham-broker"
              keterangan="Daftar broker diambil dari Konfigurasi_Fee aktif dan riwayat transaksi sebelumnya. Pilih input manual jika belum terdaftar."
            />
            <select
              v-if="tampilkanDropdownBroker"
              id="saham-broker"
              :value="nilaiSelectBroker"
              @change="handlePilihBroker"
              @blur="touched.broker = true"
              :class="kelasInput('broker')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-1 transition"
            >
              <option value="">Pilih sekuritas...</option>
              <option v-for="nama in opsiBrokerTersedia" :key="nama" :value="nama">
                {{ nama }}
              </option>
              <option :value="OPSI_BROKER_MANUAL">+ Broker lainnya (input manual)</option>
            </select>
            <div v-else class="mt-1 space-y-1">
              <input
                id="saham-broker"
                v-model="form.broker"
                type="text"
                placeholder="Contoh: BRI Sekuritas"
                @input="handleInputBrokerManual"
                @blur="touched.broker = true"
                :class="kelasInput('broker')"
                class="w-full bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:ring-1 transition"
              />
              <button
                v-if="opsiBrokerTersedia.length > 0"
                type="button"
                @click="kembaliKeDaftarBroker"
                class="text-[11px] text-[#06B6D4] hover:underline"
              >
                Pilih dari daftar sekuritas
              </button>
            </div>
            <p v-if="harusTampilError('broker')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.broker }}
            </p>
          </div>

          <div>
            <FieldLabel
              label="Status Posisi"
              keterangan="Pilih Open bila saham masih disimpan (harga exit belum diisi). Pilih Closed bila sudah terjual."
            />
            <div class="mt-1 grid grid-cols-2 gap-1.5 bg-[#0B1120] p-1 rounded-lg border border-[#1E293B]">
              <button
                type="button"
                @click="gantiStatusTransaksi('Open')"
                class="py-1.5 rounded text-xs font-semibold transition"
                :class="
                  form.status === 'Open'
                    ? 'bg-[#06B6D4]/20 text-[#06B6D4] border border-[#06B6D4]/30'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                Open
              </button>
              <button
                type="button"
                @click="gantiStatusTransaksi('Closed')"
                class="py-1.5 rounded text-xs font-semibold transition"
                :class="
                  form.status === 'Closed'
                    ? 'bg-[#6366F1] text-white border border-[#6366F1]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                Closed
              </button>
            </div>
          </div>
        </div>

        <!-- Toggle Papan Pemantauan Khusus (FCA) -->
        <label class="flex items-start gap-2.5 p-3 rounded-lg bg-[#0B1120] border border-[#1E293B] cursor-pointer hover:border-[#6366F1]/40 transition">
          <input
            v-model="form.papan_pemantauan_khusus"
            type="checkbox"
            class="mt-0.5 h-4 w-4 rounded border-[#1E293B] accent-[#6366F1]"
          />
          <span class="text-xs leading-relaxed">
            <span class="font-semibold text-[#F8FAFC]">Papan Pemantauan Khusus (FCA)</span>
            <span class="block text-[#94A3B8] mt-0.5">
              Aktifkan untuk saham FCA dengan harga di atas Rp199 agar validasi fraksi harga menggunakan kelipatan Rp1.
            </span>
          </span>
        </label>
      </div>

      <!-- Seksi 2: Kuantitas & Harga Eksekusi -->
      <div class="space-y-3">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Kuantitas & Harga Eksekusi (IDR)
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <FieldLabel
              label="Jumlah Lot"
              for-id="saham-lot"
              keterangan="Satu lot setara 100 lembar saham sesuai aturan BEI. Harus bilangan bulat positif."
            />
            <input
              id="saham-lot"
              v-model="form.lot"
              type="number"
              step="any"
              inputmode="numeric"
              placeholder="10"
              @blur="touched.lot = true"
              :class="kelasInput('lot')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('lot')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.lot }}
            </p>
            <p v-else-if="jumlahLembarTampilan" class="text-[11px] text-[#94A3B8] mt-1 font-mono">
              Setara {{ jumlahLembarTampilan }}
            </p>
          </div>

          <div>
            <FieldLabel
              label="Harga Entry (IDR)"
              for-id="saham-entry"
              keterangan="Harga beli per lembar saham, wajib sesuai fraksi harga BEI (Rp1, Rp2, Rp5, Rp10, atau Rp25)."
            />
            <input
              id="saham-entry"
              v-model="form.harga_entry"
              type="number"
              step="any"
              inputmode="numeric"
              placeholder="9000"
              @blur="touched.harga_entry = true"
              :class="kelasInput('harga_entry')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('harga_entry')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.harga_entry }}
            </p>
            <p v-else class="text-[11px] text-[#94A3B8] mt-1 font-mono">
              {{ labelFraksiHarga(form.harga_entry) }}
            </p>
          </div>

          <div>
            <FieldLabel
              label="Harga Exit (IDR)"
              for-id="saham-exit"
              keterangan="Harga jual per lembar saham. Wajib diisi sesuai fraksi BEI saat status transaksi Closed."
            />
            <input
              id="saham-exit"
              v-model="form.harga_exit"
              type="number"
              step="any"
              inputmode="numeric"
              :disabled="!isStatusClosed"
              :placeholder="isStatusClosed ? '9400' : 'Diisi saat ditutup'"
              @blur="touched.harga_exit = true"
              :class="kelasInput('harga_exit')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed"
            />
            <p v-if="harusTampilError('harga_exit')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.harga_exit }}
            </p>
            <p v-else class="text-[11px] text-[#94A3B8] mt-1 font-mono">
              {{ isStatusClosed ? labelFraksiHarga(form.harga_exit) : 'Tidak diperlukan untuk posisi Open' }}
            </p>
          </div>
        </div>
      </div>

      <!-- Seksi 3: Manajemen Risiko & Biaya Sekuritas -->
      <div class="space-y-4">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Manajemen Risiko & Biaya Sekuritas
        </h3>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <FieldLabel
              label="Stop Loss (IDR)"
              for-id="saham-sl"
              keterangan="Batas harga keluar untuk membatasi rugi. Skenario trailing stop atau breakeven hanya memberi peringatan tanpa memblokir simpan."
            />
            <input
              id="saham-sl"
              v-model="form.stop_loss"
              type="number"
              step="any"
              inputmode="numeric"
              placeholder="8750"
              @blur="touched.stop_loss = true"
              :class="kelasInput('stop_loss', 'red')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#EF4444] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('stop_loss')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.stop_loss }}
            </p>
            <p v-else class="text-[11px] text-[#94A3B8] mt-1 font-mono">
              {{ labelFraksiHarga(form.stop_loss) }}
            </p>
          </div>

          <div>
            <FieldLabel
              label="Take Profit (IDR)"
              for-id="saham-tp"
              keterangan="Target harga keluar untuk merealisasikan keuntungan sesuai fraksi harga BEI."
            />
            <input
              id="saham-tp"
              v-model="form.take_profit"
              type="number"
              step="any"
              inputmode="numeric"
              placeholder="9500"
              @blur="touched.take_profit = true"
              :class="kelasInput('take_profit', 'green')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#22C55E] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('take_profit')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.take_profit }}
            </p>
            <p v-else class="text-[11px] text-[#94A3B8] mt-1 font-mono">
              {{ labelFraksiHarga(form.take_profit) }}
            </p>
          </div>
        </div>

        <!-- Ringkasan Tarif Aktif & Override Manual -->
        <div class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-4 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-xs font-semibold text-[#F8FAFC]">Tarif Broker Diterapkan</span>
              <span
                class="px-2 py-0.5 text-[10px] font-mono rounded border"
                :class="kelasBadgeSumberTarif"
              >
                {{ labelSumberTarif }}
              </span>
            </div>
            <button
              v-if="sumberTarif === 'snapshot' && configAktifBrokerSaatIni"
              type="button"
              @click="terapkanTarifBrokerSaatIni"
              class="text-[11px] font-semibold text-[#06B6D4] hover:underline"
            >
              Terapkan Tarif Broker Saat Ini
            </button>
          </div>

          <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
            <div>
              <dt class="text-[#94A3B8]">Fee Beli</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">{{ tarifAktif.fee_entry_rate }}%</dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Fee Jual</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">{{ tarifAktif.fee_exit_rate }}%</dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Pajak Jual (PPh)</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">{{ tarifAktif.pajak_jual_persen }}%</dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Komisi Minimum</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">
                {{ formatMataUang(tarifAktif.fee_min, 'IDR') }}
              </dd>
            </div>
          </dl>

          <p v-if="sumberTarif === 'snapshot'" class="text-[11px] text-[#94A3B8]">
            Menggunakan snapshot tarif historis transaksi tersimpan. Komisi minimum tidak tersimpan di riwayat Sheet sehingga dianggap Rp0 apabila dihitung ulang.
          </p>
          <p v-else-if="sumberTarif === 'manual' && form.broker.trim()" class="text-[11px] text-[#94A3B8]">
            Broker belum memiliki konfigurasi aktif di tab Konfigurasi_Fee. Tarif otomatis dianggap 0%; isi override manual di bawah bila diperlukan.
          </p>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#1E293B]">
            <div>
              <FieldLabel
                label="Override Fee Entry (Opsional, IDR)"
                for-id="saham-fee-entry-override"
                keterangan="Biarkan kosong untuk hitung otomatis. Isi angka 0 untuk transaksi tanpa biaya. Nilai dibulatkan ke Rupiah penuh."
              />
              <input
                id="saham-fee-entry-override"
                v-model="form.fee_entry_override"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="Otomatis dari tarif broker"
                @blur="touched.fee_entry_override = true"
                :class="kelasInput('fee_entry_override')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
              />
              <div class="flex flex-wrap items-center justify-between gap-2 mt-1">
                <span v-if="harusTampilError('fee_entry_override')" class="text-[11px] text-[#EF4444]">
                  {{ errorPerField.fee_entry_override }}
                </span>
                <span v-else-if="feeEntryOverrideDariLama && !isKosong(form.fee_entry_override)" class="text-[11px] text-[#F59E0B]">
                  Mempertahankan fee tersimpan
                </span>
                <span v-else class="text-[11px] text-[#94A3B8]">
                  {{ isKosong(form.fee_entry_override) ? 'Mode otomatis' : 'Override aktif' }}
                </span>
                <button
                  v-if="!isKosong(form.fee_entry_override)"
                  type="button"
                  @click="resetOverrideFeeEntry"
                  class="text-[11px] text-[#06B6D4] hover:underline"
                >
                  Reset ke otomatis
                </button>
              </div>
              <p v-if="peringatanOverrideEntry" class="text-[11px] text-[#F59E0B] mt-1">
                {{ peringatanOverrideEntry }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Override Fee Exit (Opsional, IDR)"
                for-id="saham-fee-exit-override"
                keterangan="Berlaku saat status Closed. Kosongkan untuk menghitung otomatis komisi jual (dengan fee minimum) ditambah pajak jual."
              />
              <input
                id="saham-fee-exit-override"
                v-model="form.fee_exit_override"
                type="number"
                step="any"
                inputmode="decimal"
                :disabled="!isStatusClosed"
                :placeholder="isStatusClosed ? 'Otomatis dari tarif broker' : 'Tidak berlaku saat Open'"
                @blur="touched.fee_exit_override = true"
                :class="kelasInput('fee_exit_override')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <div class="flex flex-wrap items-center justify-between gap-2 mt-1">
                <span v-if="harusTampilError('fee_exit_override')" class="text-[11px] text-[#EF4444]">
                  {{ errorPerField.fee_exit_override }}
                </span>
                <span
                  v-else-if="isStatusClosed && feeExitOverrideDariLama && !isKosong(form.fee_exit_override)"
                  class="text-[11px] text-[#F59E0B]"
                >
                  Mempertahankan fee tersimpan
                </span>
                <span v-else class="text-[11px] text-[#94A3B8]">
                  {{ !isStatusClosed ? 'Non-aktif (Open)' : isKosong(form.fee_exit_override) ? 'Mode otomatis' : 'Override aktif' }}
                </span>
                <button
                  v-if="isStatusClosed && !isKosong(form.fee_exit_override)"
                  type="button"
                  @click="resetOverrideFeeExit"
                  class="text-[11px] text-[#06B6D4] hover:underline"
                >
                  Reset ke otomatis
                </button>
              </div>
              <p v-if="peringatanOverrideExit" class="text-[11px] text-[#F59E0B] mt-1">
                {{ peringatanOverrideExit }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- Seksi 4: Panel Preview Kalkulasi Real-Time -->
      <div class="bg-[#0B1120] p-4 rounded-lg border border-[#1E293B] space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Modal Posisi"
              keterangan="Lot x 100 lembar x harga entry (sebelum biaya transaksi beli)."
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#F8FAFC] mt-1">
              {{ previewKalkulasi.hasil ? formatMataUang(previewKalkulasi.hasil.modal_posisi, 'IDR') : '-' }}
            </p>
          </div>

          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Fee Entry"
              keterangan="Total biaya beli yang langsung mengurangi saldo terealisasi saat posisi dibuka."
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#F59E0B] mt-1">
              {{ previewKalkulasi.hasil ? formatMataUang(previewKalkulasi.hasil.fee_entry, 'IDR') : '-' }}
            </p>
          </div>

          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Fee Exit"
              keterangan="Total biaya jual (komisi sekuritas setelah fee minimum ditambah pajak jual/PPh final). Hanya tersimpan sebagai total fee_exit di Sheet."
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#F59E0B] mt-1">
              {{
                previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'
                  ? formatMataUang(previewKalkulasi.hasil.fee_exit, 'IDR')
                  : '-'
              }}
            </p>
            <p
              v-if="
                previewKalkulasi.hasil &&
                previewKalkulasi.hasil.status === 'Closed' &&
                previewKalkulasi.hasil.komisi_jual !== null
              "
              class="text-[10px] text-[#94A3B8] font-mono mt-1"
            >
              Komisi {{ formatMataUang(previewKalkulasi.hasil.komisi_jual, 'IDR') }} + Pajak {{ formatMataUang(previewKalkulasi.hasil.pajak_jual, 'IDR') }}
            </p>
          </div>

          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Risk to Reward Ratio"
              keterangan="Perbandingan potensi imbal hasil terhadap risiko. Bernilai 0 pada skenario trailing stop, breakeven, atau target terbalik."
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#06B6D4] mt-1">
              {{ previewKalkulasi.hasil ? `1 : ${previewKalkulasi.hasil.risk_reward_ratio}` : '-' }}
            </p>
          </div>
        </div>

        <p v-if="adaSelisihPembulatanFeeExit" class="text-[11px] text-[#94A3B8]">
          Catatan pembulatan: komisi jual dan pajak jual dibulatkan masing-masing untuk rincian tampilan, sedangkan total fee exit dibulatkan dari jumlah mentahnya sehingga dapat berselisih Rp1.
        </p>

        <!-- Ringkasan Estimasi Profit / Loss Nominal + Persen -->
        <div
          class="px-4 py-3 bg-[#172033] border rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition"
          :class="[
            !previewKalkulasi.hasil || previewKalkulasi.hasil.status !== 'Closed'
              ? 'border-[#1E293B]'
              : previewKalkulasi.hasil.profit_loss_nominal >= 0
                ? 'border-[#22C55E]/30 bg-[#22C55E]/5'
                : 'border-[#EF4444]/30 bg-[#EF4444]/5',
          ]"
        >
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Estimasi Profit / Loss Bersih (Net)
            </p>
            <p class="text-[11px] text-[#94A3B8]">
              {{
                isStatusClosed
                  ? 'Selisih harga exit dan entry dikali lembar dikurangi fee entry dan fee exit'
                  : 'Posisi Open belum menghitung Profit/Loss hingga transaksi ditutup'
              }}
            </p>
          </div>
          <div class="flex items-baseline gap-2.5 font-mono tabular-nums">
            <span
              class="text-lg font-bold"
              :class="[
                !previewKalkulasi.hasil || previewKalkulasi.hasil.status !== 'Closed'
                  ? 'text-[#94A3B8]'
                  : previewKalkulasi.hasil.profit_loss_nominal >= 0
                    ? 'text-[#22C55E]'
                    : 'text-[#EF4444]',
              ]"
            >
              {{
                previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'
                  ? formatMataUang(previewKalkulasi.hasil.profit_loss_nominal, 'IDR')
                  : '-'
              }}
            </span>
            <span
              v-if="previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'"
              class="px-2 py-0.5 rounded text-xs font-semibold"
              :class="
                previewKalkulasi.hasil.profit_loss_persen >= 0
                  ? 'bg-[#22C55E]/15 text-[#22C55E]'
                  : 'bg-[#EF4444]/15 text-[#EF4444]'
              "
            >
              {{ previewKalkulasi.hasil.profit_loss_persen > 0 ? '+' : '' }}{{ previewKalkulasi.hasil.profit_loss_persen.toFixed(2) }}%
            </span>
          </div>
        </div>
      </div>

      <!-- Peringatan Non-Pemblokir SL/TP -->
      <div
        v-if="previewKalkulasi.peringatan.length > 0"
        class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-lg space-y-1"
      >
        <p class="text-xs font-semibold text-[#F59E0B]">
          Peringatan Stop Loss / Take Profit (transaksi tetap dapat disimpan):
        </p>
        <ul class="text-xs text-[#F59E0B]/90 list-disc list-inside space-y-0.5">
          <li v-for="pesan in previewKalkulasi.peringatan" :key="pesan">{{ pesan }}</li>
        </ul>
      </div>

      <!-- Catatan Strategi -->
      <div>
        <FieldLabel
          label="Catatan Strategi (Opsional)"
          for-id="saham-catatan"
          keterangan="Dokumentasikan alasan masuk posisi, konteks sentimen pasar, maupun evaluasi psikologis eksekusi."
        />
        <textarea
          id="saham-catatan"
          v-model="form.catatan"
          rows="3"
          placeholder="Alasan masuk posisi, kondisi pasar, atau catatan evaluasi..."
          class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg p-3 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
        ></textarea>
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

      <!-- Tombol Aksi -->
      <div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3">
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
          :disabled="sahamStore.sedangMenyimpan"
          class="px-6 py-2.5 bg-[#6366F1] hover:bg-[#6366F1]/90 text-white font-semibold rounded-lg text-sm transition shadow-lg shadow-[#6366F1]/20 disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none flex items-center justify-center gap-2"
        >
          <span
            v-if="sahamStore.sedangMenyimpan"
            class="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"
          ></span>
          <span>
            {{
              sahamStore.sedangMenyimpan
                ? 'Menyimpan...'
                : isModeEdit
                  ? 'Simpan Perubahan'
                  : 'Simpan Transaksi'
            }}
          </span>
        </button>
      </div>
    </form>
  </div>
</template>