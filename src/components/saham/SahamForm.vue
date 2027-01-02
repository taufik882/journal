<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Decimal from 'decimal.js'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import { normalisasiNamaBroker, useConfigFeeStore } from '@/stores/configFeeStore'
import { useSahamStore } from '@/stores/sahamStore'
import { ambilTanggalHariIniLokal, isTanggalValid } from '@/utils/dateHelper'
import { DECIMAL_PLACES, formatMataUang, keDecimal } from '@/utils/decimalHelper'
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

// State visual lokal untuk melipat kolom override fee
const overrideTerbuka = ref(false)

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

/**
 * Memformat angka input mentah ke format lokal Indonesia (titik ribuan,
 * koma desimal) untuk baris pratinjau tanpa mengubah nilai v-model.
 * Opsi bulatkan diaktifkan khusus bagi kolom override yang dibulatkan sistem.
 */
function formatPratinjauInputId(nilai, maxDesimal = 0, satuan = 'IDR', opsi = {}) {
  if (isKosong(nilai)) {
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
  const angkaFormat = bagianPecahan.length > 0 ? `${bulatFormat},${bagianPecahan}` : bulatFormat
  const teksSatuan = satuan ? ` ${satuan}` : ''
  const catatanBulat = dibulatkan ? ` (dibulatkan ${maxDesimal} desimal)` : ''

  return `${tanda}${angkaFormat}${teksSatuan}${catatanBulat}`
}

function formatPratinjauLot(nilai) {
  const dasar = formatPratinjauInputId(nilai, 0, 'lot', { bulatkan: false })
  if (!dasar) {
    return ''
  }
  try {
    const lotDec = keDecimal(nilai, 'Lot')
    if (lotDec.gt(0) && lotDec.isInteger()) {
      const lembar = lotDec.times(100).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
      return `${dasar} (${lembar} lembar)`
    }
  } catch {
    return dasar
  }
  return dasar
}

function formatMataUangBertanda(nilai, mataUang = 'IDR') {
  const teks = formatMataUang(nilai, mataUang)
  if (isKosong(nilai) || teks === '-') {
    return teks
  }
  try {
    const dec = keDecimal(nilai, 'Nilai')
    if (dec.gt(0) && !teks.startsWith('+')) {
      return `+${teks}`
    }
  } catch {
    return teks
  }
  return teks
}

function formatPersenBertanda(nilai) {
  if (isKosong(nilai)) {
    return ''
  }
  try {
    const dec = keDecimal(nilai, 'Persen')
    const prefiks = dec.gt(0) ? '+' : ''
    return `${prefiks}${dec.toFixed(2)}%`
  } catch {
    return ''
  }
}

function kelasWarnaNominal(nilai) {
  if (isKosong(nilai)) {
    return 'text-text-muted'
  }
  try {
    const dec = keDecimal(nilai, 'Nilai')
    if (dec.isZero()) return 'text-text'
    return dec.gt(0) ? 'text-profit' : 'text-loss'
  } catch {
    return 'text-text-muted'
  }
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
  overrideTerbuka.value = false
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
  // Otomatis membuka panel lanjutan saat transaksi lama menyimpan nilai fee
  overrideTerbuka.value =
    feeEntryOverrideDariLama.value || feeExitOverrideDariLama.value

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

const jumlahOverrideAktif = computed(() => {
  let hitung = 0
  if (!isKosong(form.value.fee_entry_override)) hitung += 1
  if (isStatusClosed.value && !isKosong(form.value.fee_exit_override)) hitung += 1
  return hitung
})

const adaPeringatanOverride = computed(() =>
  Boolean(peringatanOverrideEntry.value || peringatanOverrideExit.value)
)

const adaErrorOverride = computed(() =>
  Boolean(
    errorPerField.value.fee_entry_override ||
    errorPerField.value.fee_exit_override
  )
)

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
  if (sumberTarif.value === 'snapshot') return 'Snapshot tersimpan'
  if (sumberTarif.value === 'config') return 'Konfigurasi aktif'
  return 'Manual / Rp0'
})

const kelasBadgeSumberTarif = computed(() => {
  if (sumberTarif.value === 'snapshot') {
    return 'bg-warning-soft text-warning border-warning/30'
  }
  if (sumberTarif.value === 'config') {
    return 'bg-profit-soft text-profit border-profit/30'
  }
  return 'bg-surface-subtle text-text-muted border-border'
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
    if (adaErrorOverride.value) {
      overrideTerbuka.value = true
    }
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
  <main class="max-w-[1360px] mx-auto px-4 lg:px-6 py-6 space-y-6 text-text">
    <!-- Header halaman -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-4">
      <div class="space-y-1 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
            {{ isModeEdit ? 'Edit / Tutup Transaksi Saham' : 'Input Transaksi Saham BEI' }}
          </h1>
          <span
            v-if="isModeEdit"
            class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-warning-soft text-warning border border-warning/30"
          >
            Mode Edit
          </span>
        </div>
        <p class="text-[0.8125rem] text-text-muted">
          Posisi reguler khusus Long (1 lot = 100 lembar), fraksi resmi BEI, dan pembulatan Rupiah penuh.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <span class="px-2 py-1 text-[11px] font-mono font-semibold rounded-badge bg-surface-subtle text-text-muted border border-border">
          IDR / Long only
        </span>
        <button
          v-if="isModeEdit"
          type="button"
          @click="batalEdit"
          class="ledger-btn ledger-btn-secondary"
        >
          Batal Edit
        </button>
      </div>
    </div>

    <!-- Error pemuatan awal -->
    <div
      v-if="errorMuatBatch"
      role="alert"
      class="ledger-banner ledger-banner-error flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5 min-w-0">
        <p class="font-semibold">Gagal memuat data saham</p>
        <p>{{ errorMuatBatch }}</p>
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
      <div class="space-y-0.5 min-w-0">
        <p class="font-semibold">Data tersimpan, perlu muat ulang</p>
        <p>{{ pesanPeringatanReload }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <RouterLink :to="{ path: '/saham/dashboard' }" class="ledger-btn ledger-btn-ghost">
          Lihat Dashboard
        </RouterLink>
        <button
          type="button"
          :disabled="sedangMemuatBatch"
          @click="muatDataBatch"
          class="ledger-btn ledger-btn-secondary"
        >
          Muat Ulang Data
        </button>
      </div>
    </div>

    <!-- Kerangka muat awal statis tanpa animasi pulse -->
    <div
      v-if="sedangMemuatBatch && !berhasilMuatAwal"
      role="status"
      aria-label="Memuat form transaksi Saham"
      class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] gap-6"
    >
      <div class="ledger-panel p-5 space-y-5">
        <div class="h-4 w-48 rounded-badge bg-surface-subtle"></div>
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div v-for="n in 4" :key="`sk-t-${n}`" class="h-9 rounded-control bg-surface-subtle"></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div v-for="n in 3" :key="`sk-f-${n}`" class="h-9 rounded-control bg-row-zebra"></div>
        </div>
      </div>
      <div class="ledger-panel p-5 space-y-3">
        <div class="h-3 w-36 rounded-badge bg-surface-subtle"></div>
        <div class="h-7 w-44 rounded-badge bg-surface-subtle"></div>
        <div v-for="n in 4" :key="`sk-s-${n}`" class="h-6 rounded-badge bg-row-zebra"></div>
      </div>
    </div>

    <!-- Error ID edit tidak ditemukan -->
    <div
      v-else-if="errorTransaksiTidakDitemukan"
      role="alert"
      class="ledger-panel p-6 space-y-4 max-w-xl"
    >
      <div class="ledger-banner ledger-banner-error">
        {{ errorTransaksiTidakDitemukan }}
      </div>
      <button type="button" @click="batalEdit" class="ledger-btn ledger-btn-primary">
        Kembali ke Input Transaksi Baru
      </button>
    </div>

    <!-- Form utama: 2 kolom di desktop (input di kiri, ringkasan kalkulasi sticky di kanan) -->
    <form
      v-else
      novalidate
      @submit.prevent="handleSubmit"
      class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start"
    >
      <!-- Kolom kiri: seluruh seksi input dalam satu panel bergaris tipis -->
      <div class="ledger-panel divide-y divide-border">
        <!-- Peringatan konfigurasi fee bila ada -->
        <div v-if="configFeeStore.peringatanConfig.length > 0" class="p-5">
          <div role="status" class="ledger-banner ledger-banner-warning space-y-1">
            <p class="font-semibold">Catatan Konfigurasi Fee</p>
            <ul class="list-disc list-inside space-y-0.5 text-xs">
              <li v-for="(pesan, idx) in configFeeStore.peringatanConfig" :key="idx">{{ pesan }}</li>
            </ul>
          </div>
        </div>

        <!-- Seksi 1: Informasi Eksekusi & Status -->
        <section class="p-5 space-y-4" aria-labelledby="saham-seksi-eksekusi">
          <h2 id="saham-seksi-eksekusi" class="text-[0.9375rem] font-semibold text-text">
            Informasi Eksekusi
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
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
                label="Ticker"
                for-id="saham-ticker"
                keterangan="Kode saham resmi di Bursa Efek Indonesia, contoh BBCA, TLKM, atau GOTO."
              />
              <input
                id="saham-ticker"
                v-model="form.ticker"
                type="text"
                placeholder="BBCA"
                :aria-invalid="harusTampilError('ticker') ? 'true' : undefined"
                @blur="touched.ticker = true"
                :class="['ledger-input font-mono uppercase font-semibold tracking-wide', kelasInput('ticker')]"
              />
              <p v-if="harusTampilError('ticker')" class="text-xs text-loss mt-1">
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
                :aria-invalid="harusTampilError('broker') ? 'true' : undefined"
                @change="handlePilihBroker"
                @blur="touched.broker = true"
                :class="['ledger-input', kelasInput('broker')]"
              >
                <option value="">Pilih sekuritas...</option>
                <option v-for="nama in opsiBrokerTersedia" :key="nama" :value="nama">
                  {{ nama }}
                </option>
                <option :value="OPSI_BROKER_MANUAL">+ Broker lainnya (input manual)</option>
              </select>
              <div v-else class="space-y-1">
                <input
                  id="saham-broker"
                  v-model="form.broker"
                  type="text"
                  placeholder="Contoh: BRI Sekuritas"
                  :aria-invalid="harusTampilError('broker') ? 'true' : undefined"
                  @input="handleInputBrokerManual"
                  @blur="touched.broker = true"
                  :class="['ledger-input', kelasInput('broker')]"
                />
                <button
                  v-if="opsiBrokerTersedia.length > 0"
                  type="button"
                  @click="kembaliKeDaftarBroker"
                  class="text-xs font-medium text-accent hover:text-accent-hover hover:underline cursor-pointer"
                >
                  Pilih dari daftar sekuritas
                </button>
              </div>
              <p v-if="harusTampilError('broker')" class="text-xs text-loss mt-1">
                {{ errorPerField.broker }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Status Posisi"
                keterangan="Pilih Open bila saham masih disimpan (harga exit belum diisi). Pilih Closed bila sudah terjual."
              />
              <div
                role="group"
                aria-label="Pilih status posisi"
                class="grid grid-cols-2 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  type="button"
                  :aria-pressed="form.status === 'Open' ? 'true' : 'false'"
                  @click="gantiStatusTransaksi('Open')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.status === 'Open' ? 'bg-accent-soft text-info font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Open
                </button>
                <button
                  type="button"
                  :aria-pressed="form.status === 'Closed' ? 'true' : 'false'"
                  @click="gantiStatusTransaksi('Closed')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.status === 'Closed' ? 'bg-accent text-surface font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Closed
                </button>
              </div>
            </div>
          </div>

          <!-- Toggle Papan Pemantauan Khusus (FCA) -->
          <label class="flex items-start gap-2.5 p-3 rounded-control bg-row-zebra/60 border border-border cursor-pointer hover:border-border-strong transition-colors">
            <input
              v-model="form.papan_pemantauan_khusus"
              type="checkbox"
              class="mt-0.5 h-4 w-4 rounded-badge border-border-strong accent-accent shrink-0"
            />
            <span class="text-xs leading-relaxed">
              <span class="font-semibold text-text">Papan Pemantauan Khusus (FCA)</span>
              <span class="block text-text-muted mt-0.5">
                Aktifkan untuk saham FCA dengan harga di atas Rp199 agar validasi fraksi harga menggunakan kelipatan Rp1.
              </span>
            </span>
          </label>
        </section>

        <!-- Seksi 2: Kuantitas & Harga Eksekusi -->
        <section class="p-5 space-y-4" aria-labelledby="saham-seksi-harga">
          <h2 id="saham-seksi-harga" class="text-[0.9375rem] font-semibold text-text">
            Kuantitas &amp; Harga Eksekusi (IDR)
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel
                label="Jumlah Lot"
                for-id="saham-lot"
                keterangan="Satu lot setara 100 lembar saham sesuai aturan BEI. Harus bilangan bulat positif."
              />
              <div class="flex">
                <input
                  id="saham-lot"
                  v-model="form.lot"
                  type="number"
                  step="any"
                  inputmode="numeric"
                  placeholder="10"
                  :aria-invalid="harusTampilError('lot') ? 'true' : undefined"
                  @blur="touched.lot = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('lot')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'lot')"
                >
                  lot
                </span>
              </div>
              <p v-if="harusTampilError('lot')" class="text-xs text-loss mt-1">
                {{ errorPerField.lot }}
              </p>
              <p v-else-if="formatPratinjauLot(form.lot)" class="text-xs ledger-num text-text mt-1">
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauLot(form.lot) }}
              </p>
              <p v-else class="text-xs text-text-muted mt-1">
                1 lot = 100 lembar saham.
              </p>
            </div>

            <div>
              <FieldLabel
                label="Harga Entry"
                for-id="saham-entry"
                keterangan="Harga beli per lembar saham, wajib sesuai fraksi harga BEI (Rp1, Rp2, Rp5, Rp10, atau Rp25)."
              />
              <div class="flex">
                <input
                  id="saham-entry"
                  v-model="form.harga_entry"
                  type="number"
                  step="any"
                  inputmode="numeric"
                  placeholder="9000"
                  :aria-invalid="harusTampilError('harga_entry') ? 'true' : undefined"
                  @blur="touched.harga_entry = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('harga_entry')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'harga_entry')"
                >
                  IDR
                </span>
              </div>
              <p v-if="harusTampilError('harga_entry')" class="text-xs text-loss mt-1">
                {{ errorPerField.harga_entry }}
              </p>
              <div v-else class="text-xs mt-1 space-y-0.5">
                <p v-if="formatPratinjauInputId(form.harga_entry, DECIMAL_PLACES.saham, 'IDR')" class="ledger-num text-text">
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.harga_entry, DECIMAL_PLACES.saham, 'IDR') }}
                </p>
                <p class="text-text-muted">{{ labelFraksiHarga(form.harga_entry) }}</p>
              </div>
            </div>

            <div>
              <FieldLabel
                label="Harga Exit"
                for-id="saham-exit"
                keterangan="Harga jual per lembar saham. Wajib diisi sesuai fraksi BEI saat status transaksi Closed."
              />
              <div class="flex">
                <input
                  id="saham-exit"
                  v-model="form.harga_exit"
                  type="number"
                  step="any"
                  inputmode="numeric"
                  :disabled="!isStatusClosed"
                  :placeholder="isStatusClosed ? '9400' : 'Diisi saat ditutup'"
                  :aria-invalid="harusTampilError('harga_exit') ? 'true' : undefined"
                  @blur="touched.harga_exit = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('harga_exit')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(!isStatusClosed, 'harga_exit')"
                >
                  IDR
                </span>
              </div>
              <p v-if="harusTampilError('harga_exit')" class="text-xs text-loss mt-1">
                {{ errorPerField.harga_exit }}
              </p>
              <div v-else-if="isStatusClosed" class="text-xs mt-1 space-y-0.5">
                <p v-if="formatPratinjauInputId(form.harga_exit, DECIMAL_PLACES.saham, 'IDR')" class="ledger-num text-text">
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.harga_exit, DECIMAL_PLACES.saham, 'IDR') }}
                </p>
                <p class="text-text-muted">{{ labelFraksiHarga(form.harga_exit) }}</p>
              </div>
              <p v-else class="text-xs text-text-muted mt-1">
                Tidak diperlukan untuk posisi Open.
              </p>
            </div>
          </div>
        </section>

        <!-- Seksi 3: Manajemen Risiko, Tarif Broker, dan Override Lipat -->
        <section class="p-5 space-y-4" aria-labelledby="saham-seksi-risiko">
          <h2 id="saham-seksi-risiko" class="text-[0.9375rem] font-semibold text-text">
            Manajemen Risiko &amp; Biaya Sekuritas
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel
                label="Stop Loss"
                for-id="saham-sl"
                keterangan="Batas harga keluar untuk membatasi rugi. Skenario trailing stop atau breakeven hanya memberi peringatan tanpa memblokir simpan."
              />
              <div class="flex">
                <input
                  id="saham-sl"
                  v-model="form.stop_loss"
                  type="number"
                  step="any"
                  inputmode="numeric"
                  placeholder="8750"
                  :aria-invalid="harusTampilError('stop_loss') ? 'true' : undefined"
                  @blur="touched.stop_loss = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('stop_loss')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'stop_loss')"
                >
                  IDR
                </span>
              </div>
              <p v-if="harusTampilError('stop_loss')" class="text-xs text-loss mt-1">
                {{ errorPerField.stop_loss }}
              </p>
              <div v-else class="text-xs mt-1 space-y-0.5">
                <p v-if="formatPratinjauInputId(form.stop_loss, DECIMAL_PLACES.saham, 'IDR')" class="ledger-num text-text">
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.stop_loss, DECIMAL_PLACES.saham, 'IDR') }}
                </p>
                <p class="text-text-muted">{{ labelFraksiHarga(form.stop_loss) }}</p>
              </div>
            </div>

            <div>
              <FieldLabel
                label="Take Profit"
                for-id="saham-tp"
                keterangan="Target harga keluar untuk merealisasikan keuntungan sesuai fraksi harga BEI."
              />
              <div class="flex">
                <input
                  id="saham-tp"
                  v-model="form.take_profit"
                  type="number"
                  step="any"
                  inputmode="numeric"
                  placeholder="9500"
                  :aria-invalid="harusTampilError('take_profit') ? 'true' : undefined"
                  @blur="touched.take_profit = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('take_profit')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'take_profit')"
                >
                  IDR
                </span>
              </div>
              <p v-if="harusTampilError('take_profit')" class="text-xs text-loss mt-1">
                {{ errorPerField.take_profit }}
              </p>
              <div v-else class="text-xs mt-1 space-y-0.5">
                <p v-if="formatPratinjauInputId(form.take_profit, DECIMAL_PLACES.saham, 'IDR')" class="ledger-num text-text">
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.take_profit, DECIMAL_PLACES.saham, 'IDR') }}
                </p>
                <p class="text-text-muted">{{ labelFraksiHarga(form.take_profit) }}</p>
              </div>
            </div>
          </div>

          <!-- Pita tarif broker yang diterapkan (datar tanpa kotak bersarang) -->
          <div class="-mx-5 px-5 py-3.5 bg-row-zebra border-y border-border/80 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-semibold text-text">Tarif Broker Diterapkan</span>
                <span
                  class="px-1.5 py-0.5 text-[11px] font-semibold rounded-badge border"
                  :class="kelasBadgeSumberTarif"
                >
                  {{ labelSumberTarif }}
                </span>
              </div>
              <button
                v-if="sumberTarif === 'snapshot' && configAktifBrokerSaatIni"
                type="button"
                @click="terapkanTarifBrokerSaatIni"
                class="text-xs font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
              >
                Terapkan Tarif Broker Saat Ini
              </button>
            </div>

            <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <dt class="ledger-label">Fee Beli</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">{{ tarifAktif.fee_entry_rate }}%</dd>
              </div>
              <div>
                <dt class="ledger-label">Fee Jual</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">{{ tarifAktif.fee_exit_rate }}%</dd>
              </div>
              <div>
                <dt class="ledger-label">Pajak Jual (PPh)</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">{{ tarifAktif.pajak_jual_persen }}%</dd>
              </div>
              <div>
                <dt class="ledger-label">Komisi Minimum</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatMataUang(tarifAktif.fee_min, 'IDR') }}
                </dd>
              </div>
            </dl>

            <p v-if="sumberTarif === 'snapshot'" class="text-xs text-warning">
              Menggunakan snapshot tarif historis transaksi tersimpan. Komisi minimum tidak tersimpan di riwayat Sheet sehingga dianggap Rp0 apabila dihitung ulang.
            </p>
            <p v-else-if="sumberTarif === 'manual' && form.broker.trim()" class="text-xs text-text-muted">
              Broker belum memiliki konfigurasi aktif di tab Konfigurasi_Fee. Tarif otomatis dianggap 0%; buka panel override di bawah bila diperlukan.
            </p>
          </div>

          <!-- Tombol lipat untuk override fee -->
          <div class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                @click="overrideTerbuka = !overrideTerbuka"
                :aria-expanded="overrideTerbuka ? 'true' : 'false'"
                aria-controls="saham-panel-override"
                class="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:text-accent-hover cursor-pointer py-1"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  class="w-4 h-4 shrink-0 transition-transform duration-150"
                  :class="overrideTerbuka ? 'rotate-90' : ''"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
                <span>Ubah fee/parameter lanjutan</span>
              </button>

              <div v-if="!overrideTerbuka" class="flex items-center gap-2 text-xs">
                <span v-if="adaPeringatanOverride" class="font-semibold text-warning">
                  Perlu dicek
                </span>
                <span v-else-if="jumlahOverrideAktif > 0" class="ledger-num text-text-muted">
                  {{ jumlahOverrideAktif }} override aktif
                </span>
                <span v-else class="text-text-muted">Otomatis dari tarif</span>
              </div>
            </div>

            <div
              v-if="overrideTerbuka"
              id="saham-panel-override"
              class="pt-3 border-t border-border/70 grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <div>
                <FieldLabel
                  label="Override Fee Entry (Opsional)"
                  for-id="saham-fee-entry-override"
                  keterangan="Biarkan kosong untuk hitung otomatis. Isi angka 0 untuk transaksi tanpa biaya. Nilai dibulatkan ke Rupiah penuh."
                />
                <div class="flex">
                  <input
                    id="saham-fee-entry-override"
                    v-model="form.fee_entry_override"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    placeholder="Otomatis dari tarif broker"
                    :aria-invalid="harusTampilError('fee_entry_override') ? 'true' : undefined"
                    @blur="touched.fee_entry_override = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('fee_entry_override')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(false, 'fee_entry_override')"
                  >
                    IDR
                  </span>
                </div>
                <p v-if="harusTampilError('fee_entry_override')" class="text-xs text-loss mt-1">
                  {{ errorPerField.fee_entry_override }}
                </p>
                <p
                  v-else-if="formatPratinjauInputId(form.fee_entry_override, DECIMAL_PLACES.rupiah, 'IDR', { bulatkan: true })"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.fee_entry_override, DECIMAL_PLACES.rupiah, 'IDR', { bulatkan: true }) }}
                </p>
                <div class="flex flex-wrap items-center justify-between gap-2 mt-1 text-xs">
                  <span
                    v-if="feeEntryOverrideDariLama && !isKosong(form.fee_entry_override)"
                    class="text-warning"
                  >
                    Mempertahankan fee tersimpan
                  </span>
                  <span v-else class="text-text-muted">
                    {{ isKosong(form.fee_entry_override) ? 'Mode otomatis' : 'Override aktif' }}
                  </span>
                  <button
                    v-if="!isKosong(form.fee_entry_override)"
                    type="button"
                    @click="resetOverrideFeeEntry"
                    class="font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
                  >
                    Reset ke otomatis
                  </button>
                </div>
                <p v-if="peringatanOverrideEntry" class="text-xs text-warning mt-1">
                  {{ peringatanOverrideEntry }}
                </p>
              </div>

              <div>
                <FieldLabel
                  label="Override Fee Exit (Opsional)"
                  for-id="saham-fee-exit-override"
                  keterangan="Berlaku saat status Closed. Kosongkan untuk menghitung otomatis komisi jual (dengan fee minimum) ditambah pajak jual."
                />
                <div class="flex">
                  <input
                    id="saham-fee-exit-override"
                    v-model="form.fee_exit_override"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    :disabled="!isStatusClosed"
                    :placeholder="isStatusClosed ? 'Otomatis dari tarif broker' : 'Tidak berlaku saat Open'"
                    :aria-invalid="harusTampilError('fee_exit_override') ? 'true' : undefined"
                    @blur="touched.fee_exit_override = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('fee_exit_override')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(!isStatusClosed, 'fee_exit_override')"
                  >
                    IDR
                  </span>
                </div>
                <p v-if="harusTampilError('fee_exit_override')" class="text-xs text-loss mt-1">
                  {{ errorPerField.fee_exit_override }}
                </p>
                <p
                  v-else-if="isStatusClosed && formatPratinjauInputId(form.fee_exit_override, DECIMAL_PLACES.rupiah, 'IDR', { bulatkan: true })"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.fee_exit_override, DECIMAL_PLACES.rupiah, 'IDR', { bulatkan: true }) }}
                </p>
                <div class="flex flex-wrap items-center justify-between gap-2 mt-1 text-xs">
                  <span
                    v-if="isStatusClosed && feeExitOverrideDariLama && !isKosong(form.fee_exit_override)"
                    class="text-warning"
                  >
                    Mempertahankan fee tersimpan
                  </span>
                  <span v-else class="text-text-muted">
                    {{ !isStatusClosed ? 'Non-aktif (Open)' : isKosong(form.fee_exit_override) ? 'Mode otomatis' : 'Override aktif' }}
                  </span>
                  <button
                    v-if="isStatusClosed && !isKosong(form.fee_exit_override)"
                    type="button"
                    @click="resetOverrideFeeExit"
                    class="font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
                  >
                    Reset ke otomatis
                  </button>
                </div>
                <p v-if="peringatanOverrideExit" class="text-xs text-warning mt-1">
                  {{ peringatanOverrideExit }}
                </p>
              </div>
            </div>
          </div>
        </section>

        <!-- Seksi 4: Catatan Strategi -->
        <section class="p-5 space-y-1.5" aria-labelledby="saham-seksi-catatan">
          <h2 id="saham-seksi-catatan" class="sr-only">Catatan Strategi</h2>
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
            class="ledger-input resize-y"
          ></textarea>
        </section>
      </div>

      <!-- Kolom kanan: ringkasan kalkulasi real-time (sticky di desktop), banner status, dan tombol simpan -->
      <aside aria-label="Ringkasan kalkulasi dan simpan" class="space-y-4 lg:sticky lg:top-[7rem]">
        <div class="ledger-panel overflow-hidden">
          <div class="px-5 py-3 bg-surface-subtle/70 border-b border-border flex items-center justify-between gap-2">
            <h2 class="text-[0.8125rem] font-semibold text-text">Ringkasan Kalkulasi</h2>
            <span class="text-[11px] font-mono text-text-muted">IDR</span>
          </div>

          <!-- Estimasi Profit / Loss Bersih (Net) -->
          <div class="px-5 py-4 border-b border-border space-y-2">
            <p class="ledger-label">Estimasi Profit / Loss Bersih</p>
            <p
              class="text-[1.5rem] font-semibold leading-tight tracking-[-0.01em] ledger-num"
              :class="
                previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'
                  ? kelasWarnaNominal(previewKalkulasi.hasil.profit_loss_nominal)
                  : 'text-text-muted'
              "
            >
              {{
                previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'
                  ? formatMataUangBertanda(previewKalkulasi.hasil.profit_loss_nominal, 'IDR')
                  : '-'
              }}
            </p>

            <div
              v-if="previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'"
              class="flex flex-wrap items-center gap-2 text-xs ledger-num"
            >
              <span
                class="px-1.5 py-0.5 rounded-badge font-semibold"
                :class="
                  previewKalkulasi.hasil.profit_loss_persen > 0
                    ? 'bg-profit-soft text-profit'
                    : previewKalkulasi.hasil.profit_loss_persen < 0
                      ? 'bg-loss-soft text-loss'
                      : 'bg-surface-subtle text-text'
                "
              >
                {{ formatPersenBertanda(previewKalkulasi.hasil.profit_loss_persen) }}
              </span>
            </div>

            <p class="text-xs text-text-muted leading-relaxed">
              {{
                isStatusClosed
                  ? 'Selisih harga exit dan entry dikali lembar dikurangi fee entry dan fee exit.'
                  : 'Posisi Open belum menghitung Profit/Loss hingga transaksi ditutup.'
              }}
            </p>
          </div>

          <!-- Rincian angka hasil hitung -->
          <dl class="px-5 divide-y divide-border/70 text-[0.8125rem]">
            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Modal Posisi"
                  keterangan="Lot x 100 lembar x harga entry (sebelum biaya transaksi beli)."
                />
              </dt>
              <dd class="text-right shrink-0">
                <span class="block ledger-num font-semibold text-text">
                  {{ previewKalkulasi.hasil ? formatMataUang(previewKalkulasi.hasil.modal_posisi, 'IDR') : '-' }}
                </span>
                <span v-if="jumlahLembarTampilan" class="block text-[11px] ledger-num text-text-muted mt-0.5">
                  {{ jumlahLembarTampilan }}
                </span>
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Fee Entry"
                  keterangan="Total biaya beli yang langsung mengurangi saldo terealisasi saat posisi dibuka."
                />
              </dt>
              <dd class="ledger-num font-medium text-text text-right shrink-0">
                {{ previewKalkulasi.hasil ? formatMataUang(previewKalkulasi.hasil.fee_entry, 'IDR') : '-' }}
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Fee Exit"
                  keterangan="Total biaya jual (komisi sekuritas setelah fee minimum ditambah pajak jual/PPh final). Hanya tersimpan sebagai total fee_exit di Sheet."
                />
              </dt>
              <dd class="text-right shrink-0">
                <span class="block ledger-num font-medium text-text">
                  {{
                    previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'
                      ? formatMataUang(previewKalkulasi.hasil.fee_exit, 'IDR')
                      : '-'
                  }}
                </span>
                <span
                  v-if="
                    previewKalkulasi.hasil &&
                    previewKalkulasi.hasil.status === 'Closed' &&
                    previewKalkulasi.hasil.komisi_jual !== null
                  "
                  class="block text-[11px] ledger-num text-text-muted mt-0.5"
                >
                  Komisi {{ formatMataUang(previewKalkulasi.hasil.komisi_jual, 'IDR') }} + Pajak {{ formatMataUang(previewKalkulasi.hasil.pajak_jual, 'IDR') }}
                </span>
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="RRR"
                  keterangan="Perbandingan potensi imbal hasil terhadap risiko. Bernilai 0 pada skenario trailing stop, breakeven, atau target terbalik."
                />
              </dt>
              <dd class="ledger-num font-semibold text-text text-right shrink-0">
                {{ previewKalkulasi.hasil ? `1 : ${previewKalkulasi.hasil.risk_reward_ratio}` : '-' }}
              </dd>
            </div>
          </dl>

          <p
            v-if="adaSelisihPembulatanFeeExit"
            class="px-5 py-3 bg-row-zebra/60 border-t border-border/70 text-xs text-text-muted leading-relaxed"
          >
            Catatan pembulatan: komisi jual dan pajak jual dibulatkan masing-masing untuk rincian tampilan, sedangkan total fee exit dibulatkan dari jumlah mentahnya sehingga dapat berselisih Rp1.
          </p>
        </div>

        <!-- Peringatan non-pemblokir SL/TP -->
        <div
          v-if="previewKalkulasi.peringatan.length > 0"
          role="status"
          class="ledger-banner ledger-banner-warning space-y-1"
        >
          <p class="font-semibold">
            Peringatan Stop Loss / Take Profit (tetap dapat disimpan):
          </p>
          <ul class="text-xs list-disc list-inside space-y-0.5">
            <li v-for="pesan in previewKalkulasi.peringatan" :key="pesan">{{ pesan }}</li>
          </ul>
        </div>

        <!-- Banner error simpan -->
        <div v-if="pesanErrorForm" role="alert" class="ledger-banner ledger-banner-error">
          {{ pesanErrorForm }}
        </div>

        <!-- Banner sukses simpan -->
        <div v-if="pesanSukses" role="status" class="ledger-banner ledger-banner-success space-y-1.5">
          <p class="font-semibold">{{ pesanSukses }}</p>
          <RouterLink
            :to="{ path: '/saham/dashboard' }"
            class="inline-block text-xs font-semibold underline hover:text-accent"
          >
            Lihat Dashboard
          </RouterLink>
        </div>

        <!-- Tombol aksi -->
        <div class="space-y-2">
          <button
            type="submit"
            :disabled="sahamStore.sedangMenyimpan"
            class="ledger-btn ledger-btn-primary w-full min-h-[2.625rem]"
          >
            <span
              v-if="sahamStore.sedangMenyimpan"
              class="animate-spin h-4 w-4 border-2 border-surface border-t-transparent rounded-full"
              aria-hidden="true"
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
  </main>
</template>