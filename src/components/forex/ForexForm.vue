<script setup>
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import Decimal from 'decimal.js'
import FieldLabel from '@/components/common/FieldLabel.vue'
import {
  normalisasiNamaBroker,
  useConfigFeeStore,
} from '@/stores/configFeeStore'
import {
  ambilTarifFeeForexDariConfig,
  bangunPayloadForex,
  useForexStore,
} from '@/stores/forexStore'
import {
  ambilTanggalHariIniLokal,
  isTanggalValid,
} from '@/utils/dateHelper'
import {
  DECIMAL_PLACES,
  formatMataUang,
  keDecimal,
} from '@/utils/decimalHelper'
import { ambilSpesifikasiPairForex } from '@/utils/tradeCalculators'

const PILIHAN_MANUAL = '__manual__'

const route = useRoute()
const forexStore = useForexStore()
const configFeeStore = useConfigFeeStore()
const idPrefix = useId()

function buatFormAwal() {
  return {
    tanggal: ambilTanggalHariIniLokal(),
    pair: '',
    brokerPilihan: '',
    brokerManual: '',
    arah: 'Long',
    status: 'Open',
    lot: '',
    contract_size: '',
    kurs_konversi_usd: '',
    modal_margin: '',
    harga_entry: '',
    stop_loss: '',
    take_profit: '',
    harga_exit: '',
    fee_entry_override: '',
    swap: '',
    pip_value: '',
    catatan: '',
  }
}

const form = ref(buatFormAwal())
const touched = ref({})
const pernahSubmit = ref(false)
const sedangMemuatEdit = ref(false)
const errorMuatConfig = ref('')
const errorMuatEdit = ref('')
const errorBarisEdit = ref('')
const pesanSukses = ref('')
const peringatanReload = ref('')
const sedangMemakaiSnapshot = ref(false)
const snapshotFeePerLot = ref('')
const feeExitLamaPeringatan = ref(0)
const lotSaatOverrideDiaktifkan = ref('')

// State visual lokal untuk melipat kolom override dan parameter lanjutan
const overrideTerbuka = ref(false)

let urutanMuat = 0
let timerSukses = null

const modeEditId = computed(() => String(route.query.edit ?? '').trim())
const sedangModeEdit = computed(() => modeEditId.value.length > 0)
const aksiTutup = computed(
  () => String(route.query.aksi ?? '').trim().toLowerCase() === 'tutup'
)

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

function formatAngkaTanpaEksponen(nilai, maksDesimal = 5) {
  if (isKosong(nilai)) {
    return ''
  }
  try {
    const dec = new Decimal(nilai)
    if (!dec.isFinite()) {
      return ''
    }
    const bulat = dec.toDecimalPlaces(maksDesimal, Decimal.ROUND_HALF_UP)
    if (bulat.isZero()) {
      return '0'
    }
    return bulat.toFixed().replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '')
  } catch {
    return ''
  }
}

/**
 * Memformat angka input mentah ke format lokal Indonesia (titik ribuan,
 * koma desimal) untuk baris pratinjau tanpa mengubah nilai v-model.
 * Opsi bulatkan diaktifkan khusus bagi kolom yang memang dibulatkan sistem.
 */
function formatPratinjauInputId(nilai, maxDesimal = 0, satuan = '', opsi = {}) {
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

function formatUsdAman(nilai) {
  try {
    const dec = keDecimal(nilai, 'USD')
    return formatMataUang(dec.isZero() ? 0 : dec.toNumber(), 'USD')
  } catch {
    return '-'
  }
}

function formatUsdBertanda(nilai) {
  try {
    const dec = keDecimal(nilai, 'USD')
    if (dec.isZero()) {
      return formatMataUang(0, 'USD')
    }
    const absText = formatMataUang(dec.abs().toNumber(), 'USD')
    return dec.gt(0) ? `+${absText}` : `-${absText}`
  } catch {
    return '-'
  }
}

function formatPersenBertanda(nilai) {
  try {
    const dec = keDecimal(nilai, 'Persen')
    const bulat = dec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    if (bulat.isZero()) {
      return '0.00%'
    }
    return `${bulat.gt(0) ? '+' : ''}${bulat.toFixed(2)}%`
  } catch {
    return '-'
  }
}

function kelasWarnaNominal(nilai) {
  if (isKosong(nilai)) {
    return 'text-text-muted'
  }
  try {
    const dec = keDecimal(nilai, 'Nilai')
    if (dec.isZero()) {
      return 'text-text'
    }
    return dec.gt(0) ? 'text-profit' : 'text-loss'
  } catch {
    return 'text-text-muted'
  }
}

function tandaiTouched(namaField) {
  touched.value = {
    ...touched.value,
    [namaField]: true,
  }
}

function tampilkanErrorField(namaField) {
  return Boolean(pernahSubmit.value || touched.value[namaField])
}

function jadwalkanTutupSukses() {
  if (timerSukses !== null) {
    clearTimeout(timerSukses)
  }
  timerSukses = setTimeout(() => {
    pesanSukses.value = ''
    timerSukses = null
  }, 4000)
}

function bersihkanTimerSukses() {
  if (timerSukses !== null) {
    clearTimeout(timerSukses)
    timerSukses = null
  }
}

onBeforeUnmount(() => {
  bersihkanTimerSukses()
})

const daftarBrokerDropdown = computed(() =>
  configFeeStore.ambilDaftarBroker('Forex', { mataUang: 'USD' })
)

const memakaiBrokerManual = computed(
  () => form.value.brokerPilihan === PILIHAN_MANUAL
)

const brokerAktif = computed(() => {
  if (memakaiBrokerManual.value) {
    return String(form.value.brokerManual ?? '').trim()
  }
  return String(form.value.brokerPilihan ?? '').trim()
})

const configAktifBroker = computed(() => {
  if (!brokerAktif.value) {
    return null
  }
  return configFeeStore.cariKonfigurasiFee({
    namaBroker: brokerAktif.value,
    instrumen: 'Forex',
    mataUang: 'USD',
  })
})

const infoTarifAktif = computed(() => {
  if (!configAktifBroker.value) {
    return {
      adaConfig: false,
      tipeFee: '',
      feePerLot: 0,
      feeEntryFlat: null,
      peringatan: [],
      error: '',
    }
  }
  try {
    const hasil = ambilTarifFeeForexDariConfig(configAktifBroker.value)
    return {
      adaConfig: true,
      tipeFee: String(configAktifBroker.value.tipe_fee ?? '').trim().toLowerCase(),
      feePerLot: hasil.feePerLot,
      feeEntryFlat: hasil.feeEntryFlat,
      peringatan: hasil.peringatan,
      error: '',
    }
  } catch (error) {
    return {
      adaConfig: true,
      tipeFee: String(configAktifBroker.value.tipe_fee ?? '').trim().toLowerCase(),
      feePerLot: 0,
      feeEntryFlat: null,
      peringatan: [],
      error: error?.message || 'Konfigurasi fee tidak valid',
    }
  }
})

const adaTarifBaruBerbeda = computed(() => {
  if (!sedangMemakaiSnapshot.value || !infoTarifAktif.value.adaConfig) {
    return false
  }
  if (infoTarifAktif.value.tipeFee === 'persen') {
    return false
  }
  if (infoTarifAktif.value.tipeFee === 'flat') {
    const overrideSaatIni = isKosong(form.value.fee_entry_override)
      ? null
      : Number(form.value.fee_entry_override)
    return overrideSaatIni !== infoTarifAktif.value.feeEntryFlat
  }
  try {
    const snap = new Decimal(isKosong(snapshotFeePerLot.value) ? 0 : snapshotFeePerLot.value)
    const live = new Decimal(infoTarifAktif.value.feePerLot)
    return !snap.eq(live)
  } catch {
    return true
  }
})

const statusSumberTarif = computed(() => {
  if (sedangMemakaiSnapshot.value) {
    return {
      label: 'Snapshot tersimpan',
      kelas: 'bg-warning-soft text-warning border-warning/30',
    }
  }
  if (infoTarifAktif.value.error) {
    return {
      label: 'Perlu diperiksa',
      kelas: 'bg-loss-soft text-loss border-loss/30',
    }
  }
  if (infoTarifAktif.value.adaConfig) {
    return {
      label: 'Konfigurasi aktif',
      kelas: 'bg-profit-soft text-profit border-profit/30',
    }
  }
  return {
    label: 'Manual / $0.00',
    kelas: 'bg-surface-subtle text-text-muted border-border',
  }
})

const labelTarifFeeBerlaku = computed(() => {
  if (sedangMemakaiSnapshot.value) {
    const snap = isKosong(snapshotFeePerLot.value) ? '0' : snapshotFeePerLot.value
    return `Snapshot: $${formatAngkaTanpaEksponen(snap, 4)} / lot`
  }
  if (!brokerAktif.value) {
    return 'Pilih broker untuk memuat tarif fee'
  }
  if (!infoTarifAktif.value.adaConfig) {
    return 'Belum ada konfigurasi fee ($0.00 / lot)'
  }
  if (infoTarifAktif.value.error) {
    return infoTarifAktif.value.error
  }
  if (infoTarifAktif.value.tipeFee === 'flat') {
    return `Flat: ${formatUsdAman(infoTarifAktif.value.feeEntryFlat)} / transaksi`
  }
  if (infoTarifAktif.value.tipeFee === 'persen') {
    return 'Tipe persen tidak diterapkan otomatis ($0.00)'
  }
  return `Round-turn: $${formatAngkaTanpaEksponen(infoTarifAktif.value.feePerLot, 4)} / lot`
})

const specPair = computed(() => {
  if (!String(form.value.pair ?? '').trim()) {
    return null
  }
  try {
    return ambilSpesifikasiPairForex(form.value.pair)
  } catch {
    return null
  }
})

const lotBerubahSaatOverride = computed(() => {
  if (
    isKosong(form.value.fee_entry_override) ||
    isKosong(lotSaatOverrideDiaktifkan.value) ||
    isKosong(form.value.lot)
  ) {
    return false
  }
  try {
    const awal = new Decimal(lotSaatOverrideDiaktifkan.value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    const kini = new Decimal(form.value.lot).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    return !awal.eq(kini)
  } catch {
    return false
  }
})

const pasanganKursDanPipTerisi = computed(
  () => !isKosong(form.value.kurs_konversi_usd) && !isKosong(form.value.pip_value)
)

const kursTerisiUntukNonCross = computed(
  () =>
    specPair.value !== null &&
    specPair.value.tipeKonversi !== 'CROSS' &&
    !isKosong(form.value.kurs_konversi_usd)
)

function bangunObjekDataForm() {
  return {
    tanggal: String(form.value.tanggal ?? '').trim(),
    pair: String(form.value.pair ?? '').trim(),
    broker: brokerAktif.value,
    arah: form.value.arah,
    mata_uang: 'USD',
    status: form.value.status,
    lot: form.value.lot,
    contract_size: form.value.contract_size,
    kurs_konversi_usd: form.value.kurs_konversi_usd,
    modal_margin: form.value.modal_margin,
    harga_entry: form.value.harga_entry,
    stop_loss: form.value.stop_loss,
    take_profit: form.value.take_profit,
    harga_exit: form.value.status === 'Closed' ? form.value.harga_exit : '',
    fee_per_lot: sedangMemakaiSnapshot.value
      ? (isKosong(snapshotFeePerLot.value) ? '0' : snapshotFeePerLot.value)
      : '',
    fee_entry_override: form.value.fee_entry_override,
    swap: form.value.swap,
    pip_value: form.value.pip_value,
    catatan: String(form.value.catatan ?? ''),
  }
}

function validasiAngkaPositif(nilai, label, desimalBulat = null) {
  let dec
  try {
    dec = keDecimal(nilai, label)
  } catch {
    return `${label} wajib berupa angka valid`
  }
  if (dec.lte(0)) {
    return `${label} harus lebih dari 0`
  }
  if (desimalBulat !== null) {
    const bulat = dec.toDecimalPlaces(desimalBulat, Decimal.ROUND_HALF_UP)
    if (bulat.lte(0)) {
      return `${label} setelah pembulatan ${desimalBulat} desimal harus lebih dari 0`
    }
  }
  return ''
}

const errorPerField = computed(() => {
  const err = {}
  const f = form.value

  if (!isTanggalValid(String(f.tanggal ?? '').trim())) {
    err.tanggal = 'Tanggal wajib berformat YYYY-MM-DD yang valid'
  }

  if (!String(f.pair ?? '').trim()) {
    err.pair = 'Pair forex wajib diisi'
  } else if (!specPair.value) {
    err.pair = 'Simbol pair forex tidak valid'
  }

  if (!brokerAktif.value) {
    err.broker = 'Broker forex wajib dipilih atau diisi'
  }

  if (isKosong(f.lot)) {
    err.lot = 'Ukuran lot wajib diisi'
  } else {
    const pesan = validasiAngkaPositif(f.lot, 'Lot forex', 2)
    if (pesan) err.lot = pesan
  }

  if (!isKosong(f.contract_size)) {
    const pesan = validasiAngkaPositif(f.contract_size, 'Contract size')
    if (pesan) err.contract_size = pesan
  }

  if (!isKosong(f.kurs_konversi_usd)) {
    const pesan = validasiAngkaPositif(f.kurs_konversi_usd, 'Kurs konversi USD')
    if (pesan) err.kurs_konversi_usd = pesan
  }

  if (!isKosong(f.modal_margin)) {
    const pesan = validasiAngkaPositif(f.modal_margin, 'Modal margin', DECIMAL_PLACES.usd)
    if (pesan) err.modal_margin = pesan
  }

  if (!isKosong(f.pip_value)) {
    const pesan = validasiAngkaPositif(f.pip_value, 'Pip value', DECIMAL_PLACES.usd)
    if (pesan) err.pip_value = pesan
  }

  if (
    f.status === 'Closed' &&
    specPair.value?.tipeKonversi === 'CROSS' &&
    isKosong(f.kurs_konversi_usd) &&
    isKosong(f.pip_value)
  ) {
    err.konversi = 'Cross pair non-USD memerlukan Kurs Konversi USD atau Pip Value saat posisi Closed'
  }

  if (isKosong(f.harga_entry)) {
    err.harga_entry = 'Harga entry wajib diisi'
  } else {
    const pesan = validasiAngkaPositif(f.harga_entry, 'Harga entry')
    if (pesan) err.harga_entry = pesan
  }

  if (isKosong(f.stop_loss)) {
    err.stop_loss = 'Stop loss wajib diisi'
  } else {
    const pesan = validasiAngkaPositif(f.stop_loss, 'Stop loss')
    if (pesan) err.stop_loss = pesan
  }

  if (isKosong(f.take_profit)) {
    err.take_profit = 'Take profit wajib diisi'
  } else {
    const pesan = validasiAngkaPositif(f.take_profit, 'Take profit')
    if (pesan) err.take_profit = pesan
  }

  if (f.status === 'Closed') {
    if (isKosong(f.harga_exit)) {
      err.harga_exit = 'Harga exit wajib diisi saat status Closed'
    } else {
      const pesan = validasiAngkaPositif(f.harga_exit, 'Harga exit')
      if (pesan) err.harga_exit = pesan
    }
  }

  if (!isKosong(f.fee_entry_override)) {
    try {
      const feeDec = keDecimal(f.fee_entry_override, 'Override fee entry')
      if (feeDec.lt(0)) {
        err.fee_entry_override = 'Override fee entry tidak boleh negatif'
      }
    } catch {
      err.fee_entry_override = 'Override fee entry wajib berupa angka valid'
    }
  }

  if (!isKosong(f.swap)) {
    try {
      keDecimal(f.swap, 'Swap')
    } catch {
      err.swap = 'Swap wajib berupa angka valid (boleh negatif)'
    }
  }

  return err
})

const jumlahOverrideAktif = computed(() => {
  let hitung = 0
  if (!isKosong(form.value.fee_entry_override)) hitung += 1
  if (!isKosong(form.value.contract_size)) hitung += 1
  if (!isKosong(form.value.kurs_konversi_usd)) hitung += 1
  if (!isKosong(form.value.pip_value)) hitung += 1
  return hitung
})

const adaPeringatanOverride = computed(() =>
  Boolean(
    lotBerubahSaatOverride.value ||
    kursTerisiUntukNonCross.value ||
    pasanganKursDanPipTerisi.value ||
    feeExitLamaPeringatan.value > 0
  )
)

const adaErrorOverride = computed(() =>
  Boolean(
    errorPerField.value.fee_entry_override ||
    errorPerField.value.contract_size ||
    errorPerField.value.kurs_konversi_usd ||
    errorPerField.value.pip_value ||
    errorPerField.value.konversi
  )
)

function harusTampilError(namaField) {
  return Boolean(tampilkanErrorField(namaField) && errorPerField.value[namaField])
}

function kelasInput(namaField) {
  return harusTampilError(namaField) ? 'border-loss bg-loss-soft/30' : ''
}

function kelasInputKonversi(namaField) {
  return harusTampilError(namaField) || harusTampilError('konversi')
    ? 'border-loss bg-loss-soft/30'
    : ''
}

function kelasBadgeUnit(nonaktif = false, namaField = '', cekKonversi = false) {
  if (nonaktif) {
    return 'bg-surface-subtle border-border text-text-muted'
  }
  if (
    (namaField && harusTampilError(namaField)) ||
    (cekKonversi && harusTampilError('konversi'))
  ) {
    return 'bg-loss-soft/50 border-loss text-loss'
  }
  return 'bg-surface-subtle border-border-strong text-text-muted'
}

const semuaFieldDasarValid = computed(
  () => Object.keys(errorPerField.value).length === 0
)

const previewRakitan = computed(() => {
  if (!semuaFieldDasarValid.value) {
    return { hasil: null, payload: null, peringatan: [], error: '' }
  }
  try {
    const configUntukHitung = sedangMemakaiSnapshot.value ? null : configAktifBroker.value
    const rakitan = bangunPayloadForex(bangunObjekDataForm(), configUntukHitung)
    return {
      hasil: rakitan.hasil,
      payload: rakitan.payload,
      peringatan: rakitan.peringatan,
      error: '',
    }
  } catch (error) {
    return {
      hasil: null,
      payload: null,
      peringatan: [],
      error: error?.message || 'Gagal menghitung preview transaksi forex',
    }
  }
})

// Memisahkan kondisi nol sebagai Impas agar nilai netral tidak dilabeli Profit
const statusPnlPreview = computed(() => {
  const nilai = previewRakitan.value.hasil?.profit_loss_nominal
  if (nilai === null || nilai === undefined || isKosong(nilai)) {
    return null
  }
  try {
    const dec = keDecimal(nilai, 'PnL')
    if (dec.isZero()) {
      return {
        label: 'Impas',
        kelasBadge: 'bg-surface-subtle text-text border border-border',
      }
    }
    if (dec.gt(0)) {
      return {
        label: 'Profit',
        kelasBadge: 'bg-profit-soft text-profit border border-profit/30',
      }
    }
    return {
      label: 'Loss',
      kelasBadge: 'bg-loss-soft text-loss border border-loss/30',
    }
  } catch {
    return null
  }
})

const daftarErrorSubmit = computed(() => {
  const daftar = Object.values(errorPerField.value)
  if (previewRakitan.value.error) {
    daftar.push(previewRakitan.value.error)
  }
  return daftar
})

const formValid = computed(
  () =>
    !errorBarisEdit.value &&
    daftarErrorSubmit.value.length === 0 &&
    previewRakitan.value.hasil !== null
)

function tandaiOverrideFeeDiubah() {
  lotSaatOverrideDiaktifkan.value = isKosong(form.value.lot)
    ? ''
    : String(form.value.lot)
}

function resetOverrideFee() {
  form.value.fee_entry_override = ''
  lotSaatOverrideDiaktifkan.value = ''
}

function terapkanTarifBrokerSaatIni() {
  if (!infoTarifAktif.value.adaConfig || infoTarifAktif.value.error) {
    return
  }
  if (infoTarifAktif.value.tipeFee === 'persen') {
    snapshotFeePerLot.value = '0'
    sedangMemakaiSnapshot.value = false
    return
  }
  if (infoTarifAktif.value.tipeFee === 'flat') {
    snapshotFeePerLot.value = '0'
    form.value.fee_entry_override = String(infoTarifAktif.value.feeEntryFlat)
    lotSaatOverrideDiaktifkan.value = ''
    sedangMemakaiSnapshot.value = false
    return
  }
  snapshotFeePerLot.value = String(infoTarifAktif.value.feePerLot)
  form.value.fee_entry_override = ''
  lotSaatOverrideDiaktifkan.value = ''
  sedangMemakaiSnapshot.value = false
}

function resetStatePesan() {
  forexStore.bersihkanError()
  pesanSukses.value = ''
  peringatanReload.value = ''
  touched.value = {}
  pernahSubmit.value = false
}

function resetFormKeBaru() {
  form.value = buatFormAwal()
  if (daftarBrokerDropdown.value.length === 0) {
    form.value.brokerPilihan = PILIHAN_MANUAL
  }
  sedangMemakaiSnapshot.value = false
  snapshotFeePerLot.value = ''
  feeExitLamaPeringatan.value = 0
  lotSaatOverrideDiaktifkan.value = ''
  overrideTerbuka.value = false
  errorMuatEdit.value = ''
  errorBarisEdit.value = ''
  resetStatePesan()
}

function terapkanBarisEdit(baris) {
  errorBarisEdit.value = ''
  feeExitLamaPeringatan.value = 0

  const mataUangBaris = String(baris.mata_uang ?? '').trim().toUpperCase()
  if (mataUangBaris && mataUangBaris !== 'USD' && mataUangBaris !== 'USDT') {
    errorBarisEdit.value = `Baris transaksi ini memiliki mata_uang "${baris.mata_uang}" yang tidak sesuai akun Forex USD sehingga dikunci dari pengeditan.`
    return
  }

  const statusBaris = String(baris.status ?? '').trim()
  if (statusBaris !== 'Open' && statusBaris !== 'Closed') {
    errorBarisEdit.value = `Baris transaksi ini memiliki status "${baris.status ?? ''}" yang tidak dikenali sehingga dikunci dari pengeditan.`
    return
  }

  const arahBaris = String(baris.arah ?? '').trim()
  const arahFinal = arahBaris === 'Short' ? 'Short' : 'Long'

  const brokerBaris = String(baris.broker ?? '').trim()
  const brokerMatch = daftarBrokerDropdown.value.find(
    (nama) => normalisasiNamaBroker(nama) === normalisasiNamaBroker(brokerBaris)
  )

  const pairBaris = String(baris.pair ?? '').trim().toUpperCase()
  let defaultContractSize = null
  if (pairBaris) {
    try {
      defaultContractSize = ambilSpesifikasiPairForex(pairBaris).contractSize
    } catch {
      defaultContractSize = null
    }
  }

  let contractSizeField = ''
  if (!isKosong(baris.contract_size)) {
    try {
      const savedCs = new Decimal(baris.contract_size)
      if (defaultContractSize === null || !savedCs.eq(defaultContractSize)) {
        contractSizeField = formatAngkaTanpaEksponen(savedCs, 4)
      }
    } catch {
      contractSizeField = String(baris.contract_size)
    }
  }

  const lotStr = formatAngkaTanpaEksponen(baris.lot, 2)
  const snapRate = isKosong(baris.fee_per_lot_snapshot)
    ? new Decimal(0)
    : (() => {
        try {
          return keDecimal(baris.fee_per_lot_snapshot, 'Snapshot fee')
        } catch {
          return new Decimal(0)
        }
      })()

  snapshotFeePerLot.value = formatAngkaTanpaEksponen(snapRate, 4)
  sedangMemakaiSnapshot.value = true

  let feeEntryOverride = ''
  lotSaatOverrideDiaktifkan.value = ''
  if (!isKosong(baris.fee_entry)) {
    try {
      const savedFee = keDecimal(baris.fee_entry, 'Fee entry').toDecimalPlaces(
        DECIMAL_PLACES.usd,
        Decimal.ROUND_HALF_UP
      )
      const lotDec = new Decimal(lotStr || 0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      const feeOtomatis = lotDec.times(snapRate).toDecimalPlaces(
        DECIMAL_PLACES.usd,
        Decimal.ROUND_HALF_UP
      )
      if (!savedFee.eq(feeOtomatis)) {
        feeEntryOverride = formatAngkaTanpaEksponen(savedFee, DECIMAL_PLACES.usd)
        lotSaatOverrideDiaktifkan.value = lotStr
      }
    } catch {
      feeEntryOverride = ''
    }
  }

  if (!isKosong(baris.fee_exit)) {
    try {
      const savedFeeExit = keDecimal(baris.fee_exit, 'Fee exit')
      if (savedFeeExit.gt(0)) {
        feeExitLamaPeringatan.value = savedFeeExit.toNumber()
      }
    } catch {
      feeExitLamaPeringatan.value = 0
    }
  }

  form.value = {
    tanggal: String(baris.tanggal ?? '').trim() || ambilTanggalHariIniLokal(),
    pair: pairBaris,
    brokerPilihan: brokerMatch ?? PILIHAN_MANUAL,
    brokerManual: brokerMatch ? '' : brokerBaris,
    arah: arahFinal,
    status: aksiTutup.value && statusBaris === 'Open' ? 'Closed' : statusBaris,
    lot: lotStr,
    contract_size: contractSizeField,
    kurs_konversi_usd: formatAngkaTanpaEksponen(baris.kurs_konversi_usd, 8),
    modal_margin: formatAngkaTanpaEksponen(baris.modal_margin, DECIMAL_PLACES.usd),
    harga_entry: formatAngkaTanpaEksponen(baris.harga_entry, DECIMAL_PLACES.forex),
    stop_loss: formatAngkaTanpaEksponen(baris.stop_loss, DECIMAL_PLACES.forex),
    take_profit: formatAngkaTanpaEksponen(baris.take_profit, DECIMAL_PLACES.forex),
    harga_exit: formatAngkaTanpaEksponen(baris.harga_exit, DECIMAL_PLACES.forex),
    fee_entry_override: feeEntryOverride,
    swap: isKosong(baris.swap) ? '' : formatAngkaTanpaEksponen(baris.swap, DECIMAL_PLACES.usd),
    pip_value: formatAngkaTanpaEksponen(baris.pip_value, DECIMAL_PLACES.usd),
    catatan: String(baris.catatan ?? ''),
  }

  // Otomatis membuka panel lanjutan bila ada override tersimpan atau cross pair Closed
  overrideTerbuka.value =
    contractSizeField.length > 0 ||
    feeEntryOverride.length > 0 ||
    !isKosong(form.value.kurs_konversi_usd) ||
    !isKosong(form.value.pip_value) ||
    feeExitLamaPeringatan.value > 0 ||
    (specPair.value?.tipeKonversi === 'CROSS' && form.value.status === 'Closed')

  touched.value = {}
  pernahSubmit.value = false
}

async function muatDataAwal() {
  urutanMuat += 1
  const urutanSaatIni = urutanMuat
  errorMuatConfig.value = ''
  errorMuatEdit.value = ''
  errorBarisEdit.value = ''
  forexStore.bersihkanError()

  if (!sedangModeEdit.value) {
    sedangMemuatEdit.value = false
    const hasilConfig = await Promise.allSettled([configFeeStore.ambilDaftarConfig()])
    if (urutanSaatIni !== urutanMuat) return
    if (hasilConfig[0].status === 'rejected') {
      errorMuatConfig.value =
        hasilConfig[0].reason?.message || 'Gagal memuat Konfigurasi_Fee. Input broker manual tetap tersedia.'
    }
    resetFormKeBaru()
    return
  }

  sedangMemuatEdit.value = true
  const [hasilTransaksi, hasilConfig] = await Promise.allSettled([
    forexStore.ambilDaftarTransaksi(),
    configFeeStore.ambilDaftarConfig(),
  ])
  if (urutanSaatIni !== urutanMuat) return

  if (hasilConfig.status === 'rejected') {
    errorMuatConfig.value =
      hasilConfig.reason?.message || 'Gagal memuat Konfigurasi_Fee. Snapshot historis tetap dapat diedit.'
  }

  if (hasilTransaksi.status === 'rejected') {
    errorMuatEdit.value =
      hasilTransaksi.reason?.message || 'Gagal memuat data transaksi forex dari server.'
    sedangMemuatEdit.value = false
    return
  }

  const baris = forexStore.ambilTransaksiById(modeEditId.value)
  if (!baris) {
    errorMuatEdit.value = `Transaksi Forex dengan ID "${modeEditId.value}" tidak ditemukan.`
    sedangMemuatEdit.value = false
    return
  }

  terapkanBarisEdit(baris)
  sedangMemuatEdit.value = false
}

watch(
  () => [modeEditId.value, aksiTutup.value],
  () => {
    muatDataAwal()
  },
  { immediate: true }
)

// Membuka panel konversi secara otomatis ketika cross pair berpindah ke status Closed
watch(
  () => [specPair.value?.tipeKonversi, form.value.status],
  ([tipeKonversi, status]) => {
    if (tipeKonversi === 'CROSS' && status === 'Closed') {
      overrideTerbuka.value = true
    }
  }
)

async function handleSubmit() {
  pernahSubmit.value = true
  pesanSukses.value = ''
  peringatanReload.value = ''
  forexStore.bersihkanError()

  if (!formValid.value) {
    if (adaErrorOverride.value) {
      overrideTerbuka.value = true
    }
    return
  }

  if (forexStore.sedangMenyimpan || sedangMemuatEdit.value) {
    return
  }

  const payloadInput = bangunObjekDataForm()
  const hasil = sedangModeEdit.value
    ? await forexStore.updateTransaksiForex(modeEditId.value, payloadInput)
    : await forexStore.simpanTransaksiBaru(payloadInput)

  if (!hasil.simpanBerhasil) {
    return
  }

  if (!hasil.reloadBerhasil) {
    if (!sedangModeEdit.value) {
      resetFormKeBaru()
    }
    peringatanReload.value = hasil.error
    return
  }

  if (sedangModeEdit.value) {
    const barisTerbaru = forexStore.ambilTransaksiById(modeEditId.value)
    if (barisTerbaru) {
      terapkanBarisEdit(barisTerbaru)
    }
    pesanSukses.value = 'Perubahan transaksi forex berhasil disimpan.'
    jadwalkanTutupSukses()
    return
  }

  resetFormKeBaru()
  pesanSukses.value = 'Transaksi forex baru berhasil disimpan ke jurnal.'
  jadwalkanTutupSukses()
}
</script>

<template>
  <main class="max-w-[1360px] mx-auto px-4 lg:px-6 py-6 space-y-6 text-text">
    <!-- Header halaman -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-4">
      <div class="space-y-1 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
            {{
              sedangModeEdit
                ? aksiTutup
                  ? 'Tutup Posisi Forex'
                  : 'Edit Transaksi Forex'
                : 'Input Transaksi Forex'
            }}
          </h1>
          <span
            v-if="sedangModeEdit"
            class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-warning-soft text-warning border border-warning/30"
          >
            Mode Edit
          </span>
        </div>
        <p class="text-[0.8125rem] text-text-muted">
          Akun USD, contract size otomatis per pair, dan fee round-turn di fee_entry (fee_exit = $0.00).
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <span class="px-2 py-1 text-[11px] font-mono font-semibold rounded-badge bg-surface-subtle text-text-muted border border-border">
          USD
        </span>
        <RouterLink
          :to="{ name: 'forex-dashboard' }"
          class="ledger-btn ledger-btn-secondary"
        >
          Dashboard
        </RouterLink>
      </div>
    </div>

    <!-- Peringatan pemuatan konfigurasi fee -->
    <div
      v-if="errorMuatConfig"
      role="alert"
      class="ledger-banner ledger-banner-warning"
    >
      {{ errorMuatConfig }}
    </div>

    <!-- Kerangka muat awal statis tanpa animasi pulse -->
    <div
      v-if="sedangMemuatEdit"
      role="status"
      aria-label="Memuat form transaksi forex"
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
        <div v-for="n in 5" :key="`sk-s-${n}`" class="h-6 rounded-badge bg-row-zebra"></div>
      </div>
    </div>

    <!-- Error pemuatan data mode edit -->
    <div
      v-else-if="errorMuatEdit"
      role="alert"
      class="ledger-panel p-6 space-y-4 max-w-xl"
    >
      <div class="ledger-banner ledger-banner-error">
        {{ errorMuatEdit }}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          @click="muatDataAwal"
          class="ledger-btn ledger-btn-primary"
        >
          Coba Lagi
        </button>
        <RouterLink
          :to="{ name: 'forex-dashboard' }"
          class="ledger-btn ledger-btn-secondary"
        >
          Kembali ke Dashboard
        </RouterLink>
      </div>
    </div>

    <!-- Form utama: 2 kolom di desktop (input kiri, ringkasan kalkulasi sticky kanan) -->
    <form
      v-else
      novalidate
      @submit.prevent="handleSubmit"
      class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start"
    >
      <!-- Kolom kiri: seluruh seksi input dalam satu panel bergaris tipis -->
      <div class="ledger-panel divide-y divide-border">
        <!-- Peringatan integritas Konfigurasi_Fee bila ada -->
        <div
          v-if="!errorMuatConfig && configFeeStore.peringatanConfig.length > 0"
          class="p-5"
        >
          <div role="status" class="ledger-banner ledger-banner-warning space-y-1">
            <p class="font-semibold">
              Catatan integritas Konfigurasi_Fee (periksa bila broker forex tidak muncul):
            </p>
            <ul class="list-disc list-inside space-y-0.5 text-xs">
              <li
                v-for="(pesan, idx) in configFeeStore.peringatanConfig"
                :key="`${idx}-${pesan}`"
              >
                {{ pesan }}
              </li>
            </ul>
          </div>
        </div>

        <!-- Penguncian baris edit tidak sesuai kontrak -->
        <div v-if="errorBarisEdit" class="p-5">
          <div role="alert" class="ledger-banner ledger-banner-error">
            {{ errorBarisEdit }}
          </div>
        </div>

        <!-- Peringatan model fee_exit lama -->
        <div v-if="feeExitLamaPeringatan > 0" class="p-5">
          <div role="status" class="ledger-banner ledger-banner-warning">
            Baris lama ini tercatat memiliki Fee Exit sebesar {{ formatUsdAman(feeExitLamaPeringatan) }}.
            Saat disimpan ulang, sistem menerapkan model round-turn (Fee Exit = $0.00), sehingga pastikan seluruh biaya sudah tercakup pada Override Fee Entry.
          </div>
        </div>

        <!-- Seksi 1: Informasi Posisi & Broker -->
        <section class="p-5 space-y-4" aria-labelledby="forex-seksi-eksekusi">
          <h2 id="forex-seksi-eksekusi" class="text-[0.9375rem] font-semibold text-text">
            Informasi Posisi &amp; Broker (USD)
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div>
              <FieldLabel
                :for-id="`${idPrefix}-tanggal`"
                label="Tanggal"
                keterangan="Tanggal eksekusi transaksi (zona waktu Asia/Jakarta)."
              />
              <input
                :id="`${idPrefix}-tanggal`"
                v-model="form.tanggal"
                type="date"
                :aria-invalid="harusTampilError('tanggal') ? 'true' : undefined"
                @blur="tandaiTouched('tanggal')"
                :class="['ledger-input ledger-num', kelasInput('tanggal')]"
              />
              <p v-if="harusTampilError('tanggal')" class="text-xs text-loss mt-1">
                {{ errorPerField.tanggal }}
              </p>
            </div>

            <div>
              <FieldLabel
                :for-id="`${idPrefix}-pair`"
                label="Pair"
                keterangan="Simbol pasangan mata uang atau logam mulia, contoh EURUSD, USDJPY, GBPJPY, XAUUSD, XAGUSD."
              />
              <input
                :id="`${idPrefix}-pair`"
                v-model="form.pair"
                type="text"
                placeholder="EURUSD"
                :aria-invalid="harusTampilError('pair') ? 'true' : undefined"
                @blur="tandaiTouched('pair')"
                :class="['ledger-input font-mono uppercase font-semibold tracking-wide placeholder:font-sans placeholder:normal-case placeholder:font-normal', kelasInput('pair')]"
              />
              <p v-if="harusTampilError('pair')" class="text-xs text-loss mt-1">
                {{ errorPerField.pair }}
              </p>
              <p v-else-if="specPair" class="text-xs ledger-num text-info mt-1">
                {{ specPair.pairBersih }} | CS {{ specPair.contractSize }} | Pip {{ specPair.pipSize }} | {{ specPair.tipeKonversi }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Arah Posisi"
                keterangan="Long membeli untuk kenaikan harga, Short menjual untuk penurunan harga."
              />
              <div
                role="group"
                aria-label="Pilih arah posisi"
                class="grid grid-cols-2 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  type="button"
                  :aria-pressed="form.arah === 'Long' ? 'true' : 'false'"
                  @click="form.arah = 'Long'"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.arah === 'Long' ? 'bg-profit-soft text-profit font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Long
                </button>
                <button
                  type="button"
                  :aria-pressed="form.arah === 'Short' ? 'true' : 'false'"
                  @click="form.arah = 'Short'"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.arah === 'Short' ? 'bg-loss-soft text-loss font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Short
                </button>
              </div>
            </div>

            <div>
              <FieldLabel
                label="Status Posisi"
                keterangan="Open untuk posisi aktif yang belum ditutup, Closed untuk posisi selesai."
              />
              <div
                role="group"
                aria-label="Pilih status posisi"
                class="grid grid-cols-2 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  type="button"
                  :aria-pressed="form.status === 'Open' ? 'true' : 'false'"
                  @click="form.status = 'Open'"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.status === 'Open' ? 'bg-accent-soft text-info font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Open
                </button>
                <button
                  type="button"
                  :aria-pressed="form.status === 'Closed' ? 'true' : 'false'"
                  @click="form.status = 'Closed'"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.status === 'Closed' ? 'bg-accent text-surface font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Closed
                </button>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel
                :for-id="`${idPrefix}-broker`"
                label="Broker Forex"
                keterangan="Pilih broker aktif dari tab Konfigurasi_Fee atau pilih Lainnya untuk input manual."
              />
              <select
                :id="`${idPrefix}-broker`"
                v-model="form.brokerPilihan"
                :aria-invalid="harusTampilError('broker') ? 'true' : undefined"
                @blur="tandaiTouched('broker')"
                :class="['ledger-input', kelasInput('broker')]"
              >
                <option value="" disabled>Pilih broker forex...</option>
                <option v-for="nama in daftarBrokerDropdown" :key="nama" :value="nama">
                  {{ nama }}
                </option>
                <option :value="PILIHAN_MANUAL">Lainnya (input manual)</option>
              </select>
              <input
                v-if="memakaiBrokerManual"
                :id="`${idPrefix}-broker-manual`"
                v-model="form.brokerManual"
                type="text"
                placeholder="Nama broker forex"
                aria-label="Nama broker forex manual"
                :aria-invalid="harusTampilError('broker') ? 'true' : undefined"
                @blur="tandaiTouched('broker')"
                :class="['ledger-input mt-2', kelasInput('broker')]"
              />
              <p v-if="harusTampilError('broker')" class="text-xs text-loss mt-1">
                {{ errorPerField.broker }}
              </p>
            </div>
          </div>

          <!-- Pita tarif komisi broker yang diterapkan (datar tanpa kotak bersarang) -->
          <div class="-mx-5 px-5 py-3.5 bg-row-zebra border-y border-border/80 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-semibold text-text">Tarif Komisi Berlaku</span>
                <span
                  class="px-1.5 py-0.5 text-[11px] font-semibold rounded-badge border"
                  :class="statusSumberTarif.kelas"
                >
                  {{ statusSumberTarif.label }}
                </span>
              </div>
              <button
                v-if="adaTarifBaruBerbeda"
                type="button"
                @click="terapkanTarifBrokerSaatIni"
                class="text-xs font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
              >
                Terapkan Tarif Saat Ini
              </button>
            </div>

            <p class="text-xs ledger-num font-medium text-text">
              {{ labelTarifFeeBerlaku }}
            </p>

            <p
              v-for="pesan in infoTarifAktif.peringatan"
              :key="pesan"
              class="text-xs text-warning"
            >
              {{ pesan }}
            </p>
          </div>
        </section>

        <!-- Seksi 2: Volume & Harga Eksekusi -->
        <section class="p-5 space-y-4" aria-labelledby="forex-seksi-harga">
          <h2 id="forex-seksi-harga" class="text-[0.9375rem] font-semibold text-text">
            Volume &amp; Harga Eksekusi
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel
                :for-id="`${idPrefix}-lot`"
                label="Ukuran Lot"
                keterangan="Mendukung lot mikro (0.01) dan mini (0.1), dibulatkan ke 2 desimal."
              />
              <div class="flex">
                <input
                  :id="`${idPrefix}-lot`"
                  v-model="form.lot"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  placeholder="0.10"
                  :aria-invalid="harusTampilError('lot') ? 'true' : undefined"
                  @blur="tandaiTouched('lot')"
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
              <p
                v-else-if="formatPratinjauInputId(form.lot, 2, 'lot', { bulatkan: true })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.lot, 2, 'lot', { bulatkan: true }) }}
              </p>
              <p v-else class="text-xs text-text-muted mt-1">
                Mendukung lot mikro (0,01) dan mini (0,1).
              </p>
            </div>

            <div>
              <FieldLabel
                :for-id="`${idPrefix}-entry`"
                label="Harga Entry"
                keterangan="Harga pair saat posisi dibuka."
              />
              <input
                :id="`${idPrefix}-entry`"
                v-model="form.harga_entry"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="1.10000"
                :aria-invalid="harusTampilError('harga_entry') ? 'true' : undefined"
                @blur="tandaiTouched('harga_entry')"
                :class="['ledger-input ledger-num', kelasInput('harga_entry')]"
              />
              <p v-if="harusTampilError('harga_entry')" class="text-xs text-loss mt-1">
                {{ errorPerField.harga_entry }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.harga_entry, DECIMAL_PLACES.forex, '', { bulatkan: false })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.harga_entry, DECIMAL_PLACES.forex, '', { bulatkan: false }) }}
              </p>
            </div>

            <div>
              <FieldLabel
                :for-id="`${idPrefix}-exit`"
                label="Harga Exit"
                keterangan="Harga pair saat posisi ditutup. Wajib diisi apabila status Closed."
              />
              <input
                :id="`${idPrefix}-exit`"
                v-model="form.harga_exit"
                type="number"
                step="any"
                inputmode="decimal"
                :disabled="form.status !== 'Closed'"
                :placeholder="form.status === 'Closed' ? '1.10500' : 'Diisi saat ditutup'"
                :aria-invalid="harusTampilError('harga_exit') ? 'true' : undefined"
                @blur="tandaiTouched('harga_exit')"
                :class="['ledger-input ledger-num', kelasInput('harga_exit')]"
              />
              <p v-if="harusTampilError('harga_exit')" class="text-xs text-loss mt-1">
                {{ errorPerField.harga_exit }}
              </p>
              <p
                v-else-if="form.status === 'Closed' && formatPratinjauInputId(form.harga_exit, DECIMAL_PLACES.forex, '', { bulatkan: false })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.harga_exit, DECIMAL_PLACES.forex, '', { bulatkan: false }) }}
              </p>
              <p v-else-if="form.status !== 'Closed'" class="text-xs text-text-muted mt-1">
                Tidak diperlukan untuk posisi Open.
              </p>
            </div>
          </div>
        </section>

        <!-- Seksi 3: Manajemen Risiko, Margin, Swap & Parameter Lanjutan -->
        <section class="p-5 space-y-4" aria-labelledby="forex-seksi-risiko">
          <h2 id="forex-seksi-risiko" class="text-[0.9375rem] font-semibold text-text">
            Manajemen Risiko, Margin &amp; Swap
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div>
              <FieldLabel
                :for-id="`${idPrefix}-sl`"
                label="Stop Loss"
                keterangan="Batas risiko. Skenario trailing stop atau breakeven hanya memberi peringatan dan tidak memblokir simpan."
              />
              <input
                :id="`${idPrefix}-sl`"
                v-model="form.stop_loss"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="1.09500"
                :aria-invalid="harusTampilError('stop_loss') ? 'true' : undefined"
                @blur="tandaiTouched('stop_loss')"
                :class="['ledger-input ledger-num', kelasInput('stop_loss')]"
              />
              <p v-if="harusTampilError('stop_loss')" class="text-xs text-loss mt-1">
                {{ errorPerField.stop_loss }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.stop_loss, DECIMAL_PLACES.forex, '', { bulatkan: false })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.stop_loss, DECIMAL_PLACES.forex, '', { bulatkan: false }) }}
              </p>
            </div>

            <div>
              <FieldLabel
                :for-id="`${idPrefix}-tp`"
                label="Take Profit"
                keterangan="Target keuntungan posisi. Dipakai untuk menghitung RRR."
              />
              <input
                :id="`${idPrefix}-tp`"
                v-model="form.take_profit"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="1.11000"
                :aria-invalid="harusTampilError('take_profit') ? 'true' : undefined"
                @blur="tandaiTouched('take_profit')"
                :class="['ledger-input ledger-num', kelasInput('take_profit')]"
              />
              <p v-if="harusTampilError('take_profit')" class="text-xs text-loss mt-1">
                {{ errorPerField.take_profit }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.take_profit, DECIMAL_PLACES.forex, '', { bulatkan: false })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.take_profit, DECIMAL_PLACES.forex, '', { bulatkan: false }) }}
              </p>
            </div>

            <div>
              <FieldLabel
                :for-id="`${idPrefix}-margin`"
                label="Modal Margin (Opsional)"
                keterangan="Opsional. Dipakai untuk menghitung persentase PnL terhadap margin dan Modal Terikat di halaman Modal Broker (kosong dihitung $0.00)."
              />
              <div class="flex">
                <input
                  :id="`${idPrefix}-margin`"
                  v-model="form.modal_margin"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  placeholder="100.00"
                  :aria-invalid="harusTampilError('modal_margin') ? 'true' : undefined"
                  @blur="tandaiTouched('modal_margin')"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('modal_margin')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'modal_margin')"
                >
                  USD
                </span>
              </div>
              <p v-if="harusTampilError('modal_margin')" class="text-xs text-loss mt-1">
                {{ errorPerField.modal_margin }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.modal_margin, DECIMAL_PLACES.usd, 'USD', { bulatkan: true })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.modal_margin, DECIMAL_PLACES.usd, 'USD', { bulatkan: true }) }}
              </p>
            </div>

            <div>
              <FieldLabel
                :for-id="`${idPrefix}-swap`"
                label="Swap (Opsional)"
                keterangan="Positif (+) diterima atau menambah profit, negatif (-) dibayar atau mengurangi profit. Baru masuk ringkasan performa saat status Closed."
              />
              <div class="flex">
                <input
                  :id="`${idPrefix}-swap`"
                  v-model="form.swap"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  placeholder="0.00"
                  :aria-invalid="harusTampilError('swap') ? 'true' : undefined"
                  @blur="tandaiTouched('swap')"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('swap')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'swap')"
                >
                  USD
                </span>
              </div>
              <p v-if="harusTampilError('swap')" class="text-xs text-loss mt-1">
                {{ errorPerField.swap }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.swap, DECIMAL_PLACES.usd, 'USD', { bulatkan: true })"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.swap, DECIMAL_PLACES.usd, 'USD', { bulatkan: true }) }}
              </p>
            </div>
          </div>

          <div
            v-if="specPair?.tipeKonversi === 'CROSS' && form.status === 'Open'"
            role="status"
            class="ledger-banner ledger-banner-info"
          >
            Cross pair terdeteksi. Saat posisi ditutup nanti, isi Kurs Konversi USD atau Pip Value (utamakan Kurs Konversi USD untuk lot mikro).
          </div>

          <!-- Tombol lipat untuk override fee dan parameter lanjutan -->
          <div class="space-y-4 pt-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                @click="overrideTerbuka = !overrideTerbuka"
                :aria-expanded="overrideTerbuka ? 'true' : 'false'"
                :aria-controls="`${idPrefix}-panel-override`"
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
                <span v-if="pernahSubmit && adaErrorOverride" class="font-semibold text-loss">
                  Ada galat
                </span>
                <span v-else-if="adaPeringatanOverride" class="font-semibold text-warning">
                  Perlu dicek
                </span>
                <span v-else-if="jumlahOverrideAktif > 0" class="ledger-num text-text-muted">
                  {{ jumlahOverrideAktif }} parameter aktif
                </span>
                <span v-else-if="specPair?.tipeKonversi === 'CROSS'" class="text-info">
                  Cross pair: isi saat Closed
                </span>
                <span v-else class="text-text-muted">Otomatis dari pair &amp; tarif</span>
              </div>
            </div>

            <div
              v-if="overrideTerbuka"
              :id="`${idPrefix}-panel-override`"
              class="pt-3 border-t border-border/70 space-y-4"
            >
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FieldLabel
                    :for-id="`${idPrefix}-fee-override`"
                    label="Override Fee Entry (Opsional)"
                    keterangan="Isi hanya bila ingin menimpa fee otomatis round-turn (contoh isi 0 untuk akun spread-only, diskon, atau broker belum terkonfigurasi). Fee Exit selalu $0.00."
                  />
                  <div class="flex">
                    <input
                      :id="`${idPrefix}-fee-override`"
                      v-model="form.fee_entry_override"
                      type="number"
                      step="any"
                      inputmode="decimal"
                      placeholder="Otomatis dari broker"
                      :aria-invalid="harusTampilError('fee_entry_override') ? 'true' : undefined"
                      @input="tandaiOverrideFeeDiubah"
                      @blur="tandaiTouched('fee_entry_override')"
                      :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('fee_entry_override')]"
                    />
                    <span
                      class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                      :class="kelasBadgeUnit(false, 'fee_entry_override')"
                    >
                      USD
                    </span>
                  </div>
                  <p v-if="harusTampilError('fee_entry_override')" class="text-xs text-loss mt-1">
                    {{ errorPerField.fee_entry_override }}
                  </p>
                  <p
                    v-else-if="formatPratinjauInputId(form.fee_entry_override, DECIMAL_PLACES.usd, 'USD', { bulatkan: true })"
                    class="text-xs ledger-num text-text mt-1"
                  >
                    <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.fee_entry_override, DECIMAL_PLACES.usd, 'USD', { bulatkan: true }) }}
                  </p>
                  <div class="flex flex-wrap items-center justify-between gap-2 mt-1 text-xs">
                    <span class="text-text-muted">
                      {{ isKosong(form.fee_entry_override) ? 'Mode otomatis' : 'Override aktif' }}
                    </span>
                    <button
                      v-if="!isKosong(form.fee_entry_override)"
                      type="button"
                      @click="resetOverrideFee"
                      class="font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
                    >
                      Reset ke otomatis
                    </button>
                  </div>
                  <p v-if="lotBerubahSaatOverride" class="text-xs text-warning mt-1">
                    Lot berubah dari {{ lotSaatOverrideDiaktifkan }} sementara override fee masih aktif. Periksa nominal atau tekan Reset ke otomatis.
                  </p>
                </div>

                <div>
                  <FieldLabel
                    :for-id="`${idPrefix}-contract-size`"
                    label="Contract Size (Opsional)"
                    keterangan="Kosongkan untuk standar otomatis (XAU 100, XAG 5000, lainnya 100000). Isi manual untuk akun mini atau cent."
                  />
                  <div class="flex">
                    <input
                      :id="`${idPrefix}-contract-size`"
                      v-model="form.contract_size"
                      type="number"
                      step="any"
                      inputmode="decimal"
                      :placeholder="specPair ? String(specPair.contractSize) : '100000'"
                      :aria-invalid="harusTampilError('contract_size') ? 'true' : undefined"
                      @blur="tandaiTouched('contract_size')"
                      :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('contract_size')]"
                    />
                    <span
                      class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                      :class="kelasBadgeUnit(false, 'contract_size')"
                    >
                      unit
                    </span>
                  </div>
                  <p v-if="harusTampilError('contract_size')" class="text-xs text-loss mt-1">
                    {{ errorPerField.contract_size }}
                  </p>
                  <p
                    v-else-if="formatPratinjauInputId(form.contract_size, 4, 'unit', { bulatkan: false })"
                    class="text-xs ledger-num text-text mt-1"
                  >
                    <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.contract_size, 4, 'unit', { bulatkan: false }) }}
                  </p>
                  <p v-else class="text-xs text-text-muted mt-1">
                    Default otomatis: {{ specPair ? formatPratinjauInputId(specPair.contractSize, 4, 'unit', { bulatkan: false }) : '100.000 unit' }}.
                  </p>
                </div>

                <div>
                  <FieldLabel
                    :for-id="`${idPrefix}-kurs`"
                    label="Kurs Konversi USD (Opsional)"
                    keterangan="Nilai 1 unit quote currency ke USD (misal 0.0065 untuk quote JPY). Diprioritaskan di atas pip_value dan lebih akurat untuk lot mikro cross pair."
                  />
                  <div class="flex">
                    <input
                      :id="`${idPrefix}-kurs`"
                      v-model="form.kurs_konversi_usd"
                      type="number"
                      step="any"
                      inputmode="decimal"
                      placeholder="Contoh: 0.0065"
                      :aria-invalid="(harusTampilError('kurs_konversi_usd') || harusTampilError('konversi')) ? 'true' : undefined"
                      @blur="tandaiTouched('kurs_konversi_usd')"
                      :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInputKonversi('kurs_konversi_usd')]"
                    />
                    <span
                      class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                      :class="kelasBadgeUnit(false, 'kurs_konversi_usd', true)"
                    >
                      USD
                    </span>
                  </div>
                  <p v-if="harusTampilError('kurs_konversi_usd')" class="text-xs text-loss mt-1">
                    {{ errorPerField.kurs_konversi_usd }}
                  </p>
                  <p
                    v-else-if="formatPratinjauInputId(form.kurs_konversi_usd, 8, 'USD', { bulatkan: false })"
                    class="text-xs ledger-num text-text mt-1"
                  >
                    <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.kurs_konversi_usd, 8, 'USD', { bulatkan: false }) }}
                  </p>
                </div>

                <div>
                  <FieldLabel
                    :for-id="`${idPrefix}-pip-value`"
                    label="Pip Value Total Posisi (Opsional)"
                    keterangan="Nilai USD per 1 pip untuk keseluruhan ukuran lot posisi (dipakai menghitung PnL cross pair bila kurs konversi USD kosong). Dibulatkan ke 2 desimal."
                  />
                  <div class="flex">
                    <input
                      :id="`${idPrefix}-pip-value`"
                      v-model="form.pip_value"
                      type="number"
                      step="any"
                      inputmode="decimal"
                      placeholder="Contoh: 0.65"
                      :aria-invalid="(harusTampilError('pip_value') || harusTampilError('konversi')) ? 'true' : undefined"
                      @blur="tandaiTouched('pip_value')"
                      :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInputKonversi('pip_value')]"
                    />
                    <span
                      class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                      :class="kelasBadgeUnit(false, 'pip_value', true)"
                    >
                      USD
                    </span>
                  </div>
                  <p v-if="harusTampilError('pip_value')" class="text-xs text-loss mt-1">
                    {{ errorPerField.pip_value }}
                  </p>
                  <p
                    v-else-if="formatPratinjauInputId(form.pip_value, DECIMAL_PLACES.usd, 'USD', { bulatkan: true })"
                    class="text-xs ledger-num text-text mt-1"
                  >
                    <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.pip_value, DECIMAL_PLACES.usd, 'USD', { bulatkan: true }) }}
                  </p>
                </div>
              </div>

              <div
                v-if="specPair?.tipeKonversi === 'CROSS' && form.status === 'Closed' && tampilkanErrorField('konversi') && errorPerField.konversi"
                role="alert"
                class="ledger-banner ledger-banner-error"
              >
                {{ errorPerField.konversi }}
              </div>

              <div
                v-if="kursTerisiUntukNonCross"
                role="status"
                class="ledger-banner ledger-banner-warning"
              >
                Pair ini bertipe {{ specPair.tipeKonversi }}. Kurs Konversi USD manual tetap diprioritaskan di atas rumus otomatis, kosongkan bila tidak disengaja.
              </div>

              <div
                v-if="pasanganKursDanPipTerisi"
                role="status"
                class="ledger-banner ledger-banner-warning"
              >
                Kurs Konversi USD dan Pip Value sama-sama terisi. Kalkulator memprioritaskan Kurs Konversi USD.
              </div>
            </div>
          </div>
        </section>

        <!-- Seksi 4: Catatan Strategi -->
        <section class="p-5 space-y-1.5" aria-labelledby="forex-seksi-catatan">
          <h2 id="forex-seksi-catatan" class="sr-only">Catatan Strategi</h2>
          <FieldLabel
            :for-id="`${idPrefix}-catatan`"
            label="Catatan Strategi (Opsional)"
            keterangan="Alasan teknikal, rilis berita makro, evaluasi eksekusi, atau kondisi psikologis."
          />
          <textarea
            :id="`${idPrefix}-catatan`"
            v-model="form.catatan"
            rows="3"
            placeholder="Alasan teknikal/fundamental, rilis berita makro, atau catatan evaluasi..."
            class="ledger-input resize-y"
          ></textarea>
        </section>
      </div>

      <!-- Kolom kanan: ringkasan kalkulasi real-time (sticky di desktop), banner status, dan tombol simpan -->
      <aside aria-label="Ringkasan kalkulasi dan simpan" class="space-y-4 lg:sticky lg:top-[7rem]">
        <div class="ledger-panel overflow-hidden">
          <div class="px-5 py-3 bg-surface-subtle/70 border-b border-border flex items-center justify-between gap-2">
            <h2 class="text-[0.8125rem] font-semibold text-text">Ringkasan Kalkulasi</h2>
            <span class="text-[11px] font-mono text-text-muted">
              {{ previewRakitan.hasil ? `${previewRakitan.hasil.tipe_konversi} / USD` : 'USD' }}
            </span>
          </div>

          <!-- Estimasi Net PnL -->
          <div class="px-5 py-4 border-b border-border space-y-2">
            <p class="ledger-label">Estimasi Net PnL</p>
            <p
              class="text-[1.5rem] font-semibold leading-tight tracking-[-0.01em] ledger-num"
              :class="
                previewRakitan.hasil && previewRakitan.hasil.profit_loss_nominal !== null
                  ? kelasWarnaNominal(previewRakitan.hasil.profit_loss_nominal)
                  : 'text-text-muted'
              "
            >
              {{
                previewRakitan.hasil && previewRakitan.hasil.profit_loss_nominal !== null
                  ? formatUsdBertanda(previewRakitan.hasil.profit_loss_nominal)
                  : '-'
              }}
            </p>

            <div
              v-if="statusPnlPreview"
              class="flex flex-wrap items-center gap-2 text-xs ledger-num"
            >
              <span
                class="px-1.5 py-0.5 rounded-badge font-semibold"
                :class="statusPnlPreview.kelasBadge"
              >
                {{ statusPnlPreview.label }}
              </span>
              <span
                v-if="previewRakitan.hasil && previewRakitan.hasil.profit_loss_persen !== null"
                class="text-text-muted"
              >
                {{ formatPersenBertanda(previewRakitan.hasil.profit_loss_persen) }} margin
              </span>
            </div>

            <p class="text-xs text-text-muted leading-relaxed">
              {{
                form.status === 'Closed'
                  ? 'Identik dengan payload server; sudah memperhitungkan fee entry round-turn dan swap.'
                  : 'Posisi Open belum menghitung Profit/Loss hingga transaksi ditutup.'
              }}
            </p>
          </div>

          <!-- Rincian angka hasil hitung -->
          <dl class="px-5 divide-y divide-border/70 text-[0.8125rem]">
            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Fee Entry (Round-Turn)"
                  keterangan="Seluruh komisi buka dan tutup dicatat di fee_entry. Fee exit selalu $0.00."
                />
              </dt>
              <dd class="text-right shrink-0">
                <span class="block ledger-num font-semibold text-text">
                  {{ previewRakitan.hasil ? formatUsdAman(previewRakitan.hasil.fee_entry) : '-' }}
                </span>
                <span class="block text-[11px] ledger-num text-text-muted mt-0.5">
                  Fee exit: $0.00
                </span>
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Swap"
                  keterangan="Nilai swap yang diterima (+) atau dibayar (-). Masuk ke Net PnL saat posisi Closed."
                />
              </dt>
              <dd
                class="ledger-num font-medium text-right shrink-0"
                :class="previewRakitan.hasil ? kelasWarnaNominal(previewRakitan.hasil.swap) : 'text-text-muted'"
              >
                {{ previewRakitan.hasil ? formatUsdBertanda(previewRakitan.hasil.swap) : '-' }}
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Jumlah Pips"
                  keterangan="Selisih harga exit terhadap entry dalam satuan pip."
                />
              </dt>
              <dd class="text-right shrink-0">
                <span class="block ledger-num font-medium text-text">
                  {{
                    previewRakitan.hasil && previewRakitan.hasil.jumlah_pips !== null
                      ? `${previewRakitan.hasil.jumlah_pips > 0 ? '+' : ''}${previewRakitan.hasil.jumlah_pips.toFixed(1)} pips`
                      : '-'
                  }}
                </span>
                <span class="block text-[11px] text-text-muted mt-0.5">
                  {{ form.status === 'Closed' ? 'Terealisasi' : 'Posisi Open' }}
                </span>
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="RRR"
                  keterangan="Perbandingan potensi imbal hasil terhadap risiko berdasarkan Entry, Stop Loss, dan Take Profit."
                />
              </dt>
              <dd class="ledger-num font-semibold text-text text-right shrink-0">
                {{ previewRakitan.hasil ? `1 : ${formatAngkaTanpaEksponen(previewRakitan.hasil.risk_reward_ratio, 2)}` : '-' }}
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Contract Size"
                  keterangan="Ukuran kontrak efektif yang digunakan kalkulator."
                />
              </dt>
              <dd class="ledger-num font-medium text-text text-right shrink-0">
                {{
                  previewRakitan.hasil
                    ? formatPratinjauInputId(previewRakitan.hasil.contract_size, 4, 'unit', { bulatkan: false })
                    : '-'
                }}
              </dd>
            </div>
          </dl>
        </div>

        <!-- Peringatan non-pemblokir -->
        <div
          v-if="previewRakitan.peringatan.length > 0"
          role="status"
          class="ledger-banner ledger-banner-warning space-y-1"
        >
          <p class="font-semibold">Peringatan (tidak memblokir simpan):</p>
          <ul class="text-xs list-disc list-inside space-y-0.5">
            <li v-for="pesan in previewRakitan.peringatan" :key="pesan">{{ pesan }}</li>
          </ul>
        </div>

        <!-- Ringkasan error validasi saat submit -->
        <div
          v-if="pernahSubmit && daftarErrorSubmit.length > 0"
          role="alert"
          class="ledger-banner ledger-banner-error space-y-1"
        >
          <p class="font-semibold">Lengkapi parameter transaksi forex berikut:</p>
          <ul class="text-xs list-disc list-inside space-y-0.5">
            <li v-for="pesan in daftarErrorSubmit" :key="pesan">{{ pesan }}</li>
          </ul>
        </div>

        <!-- Peringatan sinkronisasi pasca-simpan (sukses parsial) -->
        <div
          v-if="peringatanReload"
          role="status"
          class="ledger-banner ledger-banner-warning space-y-1.5"
        >
          <p class="font-semibold">Data tersimpan, perlu muat ulang</p>
          <p>{{ peringatanReload }}</p>
          <RouterLink
            :to="{ name: 'forex-dashboard' }"
            class="inline-block text-xs font-semibold underline hover:text-text"
          >
            Lihat Dashboard
          </RouterLink>
        </div>

        <!-- Banner error simpan -->
        <div
          v-if="forexStore.pesanError && !peringatanReload"
          role="alert"
          class="ledger-banner ledger-banner-error"
        >
          {{ forexStore.pesanError }}
        </div>

        <!-- Banner sukses simpan -->
        <div
          v-if="pesanSukses"
          role="status"
          class="ledger-banner ledger-banner-success space-y-1.5"
        >
          <p class="font-semibold">{{ pesanSukses }}</p>
          <RouterLink
            :to="{ name: 'forex-dashboard' }"
            class="inline-block text-xs font-semibold underline hover:text-accent"
          >
            Lihat Dashboard
          </RouterLink>
        </div>

        <!-- Tombol aksi -->
        <div class="space-y-2">
          <button
            type="submit"
            :disabled="forexStore.sedangMenyimpan || sedangMemuatEdit || Boolean(errorBarisEdit)"
            class="ledger-btn ledger-btn-primary w-full min-h-[2.625rem]"
          >
            <span
              v-if="forexStore.sedangMenyimpan"
              class="animate-spin h-4 w-4 border-2 border-surface border-t-transparent rounded-full"
              aria-hidden="true"
            ></span>
            <span>
              {{
                forexStore.sedangMenyimpan
                  ? 'Menyimpan...'
                  : sedangModeEdit
                    ? aksiTutup && form.status === 'Closed'
                      ? 'Simpan & Tutup Posisi'
                      : 'Simpan Perubahan'
                    : 'Simpan Transaksi Forex'
              }}
            </span>
          </button>

          <RouterLink
            v-if="sedangModeEdit"
            :to="{ name: 'forex-input' }"
            class="ledger-btn ledger-btn-secondary w-full"
          >
            Input Baru
          </RouterLink>
        </div>
      </aside>
    </form>
  </main>
</template>