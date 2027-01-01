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

async function handleSubmit() {
  pernahSubmit.value = true
  pesanSukses.value = ''
  peringatanReload.value = ''
  forexStore.bersihkanError()

  if (!formValid.value || forexStore.sedangMenyimpan || sedangMemuatEdit.value) {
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
  <form
    novalidate
    @submit.prevent="handleSubmit"
    class="max-w-4xl mx-auto p-5 sm:p-6 bg-[#172033] border border-[#1E293B] rounded-xl shadow-2xl space-y-6 text-[#F8FAFC]"
  >
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1E293B] pb-4">
      <div>
        <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">
          {{
            sedangModeEdit
              ? aksiTutup
                ? 'Tutup Posisi Forex'
                : 'Edit Transaksi Forex'
              : 'Input Transaksi Forex'
          }}
        </h2>
        <p class="text-xs text-[#94A3B8] mt-0.5">
          Akun USD, contract size otomatis per pair, fee round-turn di fee_entry (fee_exit = 0)
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="px-2.5 py-1 text-xs font-mono font-semibold rounded border"
          :class="
            form.arah === 'Long'
              ? 'bg-[#22C55E]/10 text-[#22C55E] border-[#22C55E]/20'
              : 'bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444]/20'
          "
        >
          {{ form.arah.toUpperCase() }}
        </span>
        <span
          class="px-2.5 py-1 text-xs font-mono font-semibold rounded border"
          :class="
            form.status === 'Closed'
              ? 'bg-[#6366F1]/10 text-[#6366F1] border-[#6366F1]/30'
              : 'bg-[#06B6D4]/10 text-[#06B6D4] border-[#06B6D4]/20'
          "
        >
          {{ form.status.toUpperCase() }}
        </span>
        <RouterLink
          :to="{ name: 'forex-dashboard' }"
          class="px-3 py-1 text-xs font-medium rounded-lg border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#6366F1]/50 transition"
        >
          Dashboard
        </RouterLink>
      </div>
    </div>

    <div
      v-if="errorMuatConfig"
      class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg text-xs text-[#F59E0B]"
    >
      {{ errorMuatConfig }}
    </div>

    <!-- Tampilkan peringatan integritas Konfigurasi_Fee agar salah ketik baris di Sheet langsung terlihat saat input -->
    <div
      v-if="!errorMuatConfig && configFeeStore.peringatanConfig.length > 0"
      class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg text-xs text-[#F59E0B] space-y-1"
    >
      <p class="font-semibold">
        Catatan integritas Konfigurasi_Fee (periksa bila broker forex tidak muncul):
      </p>
      <ul class="list-disc list-inside space-y-0.5 text-[#F59E0B]/90">
        <li
          v-for="(pesan, idx) in configFeeStore.peringatanConfig"
          :key="`${idx}-${pesan}`"
        >
          {{ pesan }}
        </li>
      </ul>
    </div>

    <div v-if="sedangMemuatEdit" class="py-12 text-center text-xs font-mono text-[#94A3B8]">
      Memuat data transaksi forex...
    </div>

    <div
      v-else-if="errorMuatEdit"
      class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg space-y-3 text-xs text-[#EF4444]"
    >
      <p>{{ errorMuatEdit }}</p>
      <div class="flex items-center gap-2">
        <button
          type="button"
          @click="muatDataAwal"
          class="px-3 py-1.5 rounded-lg bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-[#F8FAFC] font-medium transition cursor-pointer"
        >
          Coba Lagi
        </button>
        <RouterLink
          :to="{ name: 'forex-dashboard' }"
          class="px-3 py-1.5 rounded-lg border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] transition"
        >
          Kembali ke Dashboard
        </RouterLink>
      </div>
    </div>

    <template v-else>
      <div
        v-if="errorBarisEdit"
        class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg text-xs text-[#EF4444]"
      >
        {{ errorBarisEdit }}
      </div>

      <div
        v-if="feeExitLamaPeringatan > 0"
        class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg text-xs text-[#F59E0B]"
      >
        Baris lama ini tercatat memiliki Fee Exit sebesar {{ formatUsdAman(feeExitLamaPeringatan) }}.
        Saat disimpan ulang, sistem menerapkan model round-turn (Fee Exit = $0.00), sehingga pastikan seluruh biaya sudah tercakup pada Override Fee Entry.
      </div>

      <div class="space-y-3">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Informasi Posisi & Broker (USD)
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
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
              @blur="tandaiTouched('tanggal')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p v-if="tampilkanErrorField('tanggal') && errorPerField.tanggal" class="mt-1 text-[11px] text-[#EF4444]">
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
              @blur="tandaiTouched('pair')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono uppercase font-bold tracking-wide transition"
            />
            <p v-if="tampilkanErrorField('pair') && errorPerField.pair" class="mt-1 text-[11px] text-[#EF4444]">
              {{ errorPerField.pair }}
            </p>
            <p v-else-if="specPair" class="mt-1 text-[11px] text-[#06B6D4] font-mono">
              {{ specPair.pairBersih }} | CS {{ specPair.contractSize }} | Pip {{ specPair.pipSize }} | {{ specPair.tipeKonversi }}
            </p>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-arah`"
              label="Arah Posisi"
              keterangan="Long membeli untuk kenaikan harga, Short menjual untuk penurunan harga."
            />
            <select
              :id="`${idPrefix}-arah`"
              v-model="form.arah"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
            >
              <option value="Long">Long</option>
              <option value="Short">Short</option>
            </select>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-status`"
              label="Status Posisi"
              keterangan="Open untuk posisi aktif yang belum ditutup, Closed untuk posisi selesai."
            />
            <select
              :id="`${idPrefix}-status`"
              v-model="form.status"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
            >
              <option value="Open">Open</option>
              <option value="Closed">Closed</option>
            </select>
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
              @blur="tandaiTouched('broker')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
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
              @blur="tandaiTouched('broker')"
              class="w-full mt-2 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
            />
            <p v-if="tampilkanErrorField('broker') && errorPerField.broker" class="mt-1 text-[11px] text-[#EF4444]">
              {{ errorPerField.broker }}
            </p>
          </div>

          <div class="flex flex-col justify-between rounded-lg border border-[#1E293B] bg-[#0B1120] px-3.5 py-2.5 text-xs">
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="text-[#94A3B8] font-semibold">Tarif Komisi Berlaku</p>
                <p class="font-mono text-[#F8FAFC] mt-0.5">{{ labelTarifFeeBerlaku }}</p>
              </div>
              <button
                v-if="adaTarifBaruBerbeda"
                type="button"
                @click="terapkanTarifBrokerSaatIni"
                class="px-2.5 py-1 rounded bg-[#6366F1]/20 border border-[#6366F1]/40 text-[#F8FAFC] hover:bg-[#6366F1]/30 text-[11px] font-medium transition cursor-pointer shrink-0"
              >
                Terapkan Tarif Saat Ini
              </button>
            </div>
            <p
              v-for="pesan in infoTarifAktif.peringatan"
              :key="pesan"
              class="mt-1.5 text-[11px] text-[#F59E0B]"
            >
              {{ pesan }}
            </p>
          </div>
        </div>
      </div>

      <div class="space-y-3">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Volume, Kontrak & Eksekusi Harga
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <FieldLabel
              :for-id="`${idPrefix}-lot`"
              label="Ukuran Lot"
              keterangan="Mendukung lot mikro (0.01) dan mini (0.1), dibulatkan ke 2 desimal."
            />
            <input
              :id="`${idPrefix}-lot`"
              v-model="form.lot"
              type="number"
              step="any"
              placeholder="0.10"
              @blur="tandaiTouched('lot')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p v-if="tampilkanErrorField('lot') && errorPerField.lot" class="mt-1 text-[11px] text-[#EF4444]">
              {{ errorPerField.lot }}
            </p>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-contract-size`"
              label="Contract Size (Opsional)"
              keterangan="Kosongkan untuk standar otomatis (XAU 100, XAG 5000, lainnya 100000). Isi manual untuk akun mini atau cent."
            />
            <input
              :id="`${idPrefix}-contract-size`"
              v-model="form.contract_size"
              type="number"
              step="any"
              :placeholder="specPair ? String(specPair.contractSize) : '100000'"
              @blur="tandaiTouched('contract_size')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('contract_size') && errorPerField.contract_size"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.contract_size }}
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
              placeholder="1.10000"
              @blur="tandaiTouched('harga_entry')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('harga_entry') && errorPerField.harga_entry"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.harga_entry }}
            </p>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-exit`"
              :label="form.status === 'Closed' ? 'Harga Exit' : 'Harga Exit (Non-aktif saat Open)'"
              keterangan="Harga pair saat posisi ditutup. Wajib diisi apabila status Closed."
            />
            <input
              :id="`${idPrefix}-exit`"
              v-model="form.harga_exit"
              type="number"
              step="any"
              :disabled="form.status !== 'Closed'"
              placeholder="1.10500"
              @blur="tandaiTouched('harga_exit')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono disabled:opacity-40 disabled:cursor-not-allowed transition"
            />
            <p
              v-if="tampilkanErrorField('harga_exit') && errorPerField.harga_exit"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.harga_exit }}
            </p>
          </div>
        </div>
      </div>

      <div class="space-y-3">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Risiko, Biaya Round-Turn & Konversi USD
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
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
              placeholder="1.09500"
              @blur="tandaiTouched('stop_loss')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#EF4444] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#EF4444] focus:ring-1 focus:ring-[#EF4444] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('stop_loss') && errorPerField.stop_loss"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.stop_loss }}
            </p>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-tp`"
              label="Take Profit"
              keterangan="Target keuntungan posisi. Dipakai untuk menghitung Risk to Reward Ratio."
            />
            <input
              :id="`${idPrefix}-tp`"
              v-model="form.take_profit"
              type="number"
              step="any"
              placeholder="1.11000"
              @blur="tandaiTouched('take_profit')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#22C55E] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#22C55E] focus:ring-1 focus:ring-[#22C55E] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('take_profit') && errorPerField.take_profit"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.take_profit }}
            </p>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-margin`"
              label="Modal Margin (USD, Opsional)"
              keterangan="Opsional. Dipakai untuk menghitung persentase PnL terhadap margin dan Modal Terikat di halaman Modal Broker (kosong dihitung $0.00)."
            />
            <input
              :id="`${idPrefix}-margin`"
              v-model="form.modal_margin"
              type="number"
              step="any"
              placeholder="100.00"
              @blur="tandaiTouched('modal_margin')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('modal_margin') && errorPerField.modal_margin"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.modal_margin }}
            </p>
          </div>

          <div>
            <div class="flex items-end justify-between gap-2">
              <div class="flex-1">
                <FieldLabel
                  :for-id="`${idPrefix}-fee-override`"
                  label="Override Fee Entry (USD, Opsional)"
                  keterangan="Isi hanya bila ingin menimpa fee otomatis round-turn (contoh isi 0 untuk akun spread-only, diskon, atau broker belum terkonfigurasi). Fee Exit selalu $0.00."
                />
              </div>
              <button
                v-if="!isKosong(form.fee_entry_override)"
                type="button"
                @click="resetOverrideFee"
                class="mb-1 text-[11px] text-[#06B6D4] hover:underline cursor-pointer shrink-0"
              >
                Reset
              </button>
            </div>
            <input
              :id="`${idPrefix}-fee-override`"
              v-model="form.fee_entry_override"
              type="number"
              step="any"
              placeholder="Otomatis dari broker"
              @input="tandaiOverrideFeeDiubah"
              @blur="tandaiTouched('fee_entry_override')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('fee_entry_override') && errorPerField.fee_entry_override"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.fee_entry_override }}
            </p>
            <p v-else-if="lotBerubahSaatOverride" class="mt-1 text-[11px] text-[#F59E0B]">
              Lot berubah dari {{ lotSaatOverrideDiaktifkan }} sementara override fee masih aktif. Periksa nominal atau tekan Reset.
            </p>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-swap`"
              label="Swap (USD, Opsional)"
              keterangan="Positif (+) diterima atau menambah profit, negatif (-) dibayar atau mengurangi profit. Baru masuk ringkasan performa saat status Closed."
            />
            <input
              :id="`${idPrefix}-swap`"
              v-model="form.swap"
              type="number"
              step="any"
              placeholder="0.00"
              @blur="tandaiTouched('swap')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p v-if="tampilkanErrorField('swap') && errorPerField.swap" class="mt-1 text-[11px] text-[#EF4444]">
              {{ errorPerField.swap }}
            </p>
          </div>

          <div>
            <FieldLabel
              :for-id="`${idPrefix}-kurs`"
              label="Kurs Konversi USD (Opsional)"
              keterangan="Nilai 1 unit quote currency ke USD (misal 0.0065 untuk quote JPY). Diprioritaskan di atas pip_value dan lebih akurat untuk lot mikro cross pair."
            />
            <input
              :id="`${idPrefix}-kurs`"
              v-model="form.kurs_konversi_usd"
              type="number"
              step="any"
              placeholder="Contoh: 0.0065"
              @blur="tandaiTouched('kurs_konversi_usd')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('kurs_konversi_usd') && errorPerField.kurs_konversi_usd"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.kurs_konversi_usd }}
            </p>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
          <div>
            <FieldLabel
              :for-id="`${idPrefix}-pip-value`"
              label="Pip Value Total Posisi (USD, Opsional)"
              keterangan="Nilai USD per 1 pip untuk keseluruhan ukuran lot posisi (dipakai menghitung PnL cross pair bila kurs konversi USD kosong). Dibulatkan ke 2 desimal."
            />
            <input
              :id="`${idPrefix}-pip-value`"
              v-model="form.pip_value"
              type="number"
              step="any"
              placeholder="Contoh: 0.65"
              @blur="tandaiTouched('pip_value')"
              class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition"
            />
            <p
              v-if="tampilkanErrorField('pip_value') && errorPerField.pip_value"
              class="mt-1 text-[11px] text-[#EF4444]"
            >
              {{ errorPerField.pip_value }}
            </p>
          </div>

          <div class="space-y-1.5 text-[11px] pt-1">
            <p
              v-if="specPair?.tipeKonversi === 'CROSS' && form.status === 'Open'"
              class="p-2.5 rounded-lg bg-[#06B6D4]/10 border border-[#06B6D4]/20 text-[#06B6D4]"
            >
              Cross pair terdeteksi. Saat posisi ditutup nanti, isi Kurs Konversi USD atau Pip Value (utamakan Kurs Konversi USD untuk lot mikro).
            </p>
            <p
              v-if="specPair?.tipeKonversi === 'CROSS' && form.status === 'Closed' && tampilkanErrorField('konversi') && errorPerField.konversi"
              class="p-2.5 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/20 text-[#EF4444]"
            >
              {{ errorPerField.konversi }}
            </p>
            <p
              v-if="kursTerisiUntukNonCross"
              class="p-2.5 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-[#F59E0B]"
            >
              Pair ini bertipe {{ specPair.tipeKonversi }}. Kurs Konversi USD manual tetap diprioritaskan di atas rumus otomatis, kosongkan bila tidak disengaja.
            </p>
            <p
              v-if="pasanganKursDanPipTerisi"
              class="p-2.5 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-[#F59E0B]"
            >
              Kurs Konversi USD dan Pip Value sama-sama terisi. Kalkulator memprioritaskan Kurs Konversi USD.
            </p>
          </div>
        </div>
      </div>

      <div class="bg-[#0B1120] p-4 rounded-lg border border-[#1E293B] space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Preview Kalkulasi (Identik dengan Payload Server)
          </h3>
          <span v-if="previewRakitan.hasil" class="text-[11px] font-mono text-[#06B6D4]">
            {{ previewRakitan.hasil.tipe_konversi }} | CS {{ formatAngkaTanpaEksponen(previewRakitan.hasil.contract_size, 4) }}
          </span>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="p-3 bg-[#172033] rounded-lg border border-[#1E293B]">
            <p class="text-[11px] text-[#94A3B8]">Fee Entry (Round-Turn)</p>
            <p class="font-mono font-bold text-sm text-[#F8FAFC] mt-1">
              {{ previewRakitan.hasil ? formatUsdAman(previewRakitan.hasil.fee_entry) : '-' }}
            </p>
            <p class="text-[10px] font-mono text-[#94A3B8] mt-0.5">Fee Exit: $0.00</p>
          </div>

          <div class="p-3 bg-[#172033] rounded-lg border border-[#1E293B]">
            <p class="text-[11px] text-[#94A3B8]">Risk / Reward</p>
            <p class="font-mono font-bold text-sm text-[#06B6D4] mt-1">
              {{ previewRakitan.hasil ? `1 : ${formatAngkaTanpaEksponen(previewRakitan.hasil.risk_reward_ratio, 2)}` : '-' }}
            </p>
            <p class="text-[10px] font-mono text-[#94A3B8] mt-0.5">
              Swap: {{ previewRakitan.hasil ? formatUsdBertanda(previewRakitan.hasil.swap) : '-' }}
            </p>
          </div>

          <div class="p-3 bg-[#172033] rounded-lg border border-[#1E293B]">
            <p class="text-[11px] text-[#94A3B8]">Jumlah Pips</p>
            <p class="font-mono font-bold text-sm text-[#F8FAFC] mt-1">
              {{
                previewRakitan.hasil && previewRakitan.hasil.jumlah_pips !== null
                  ? `${previewRakitan.hasil.jumlah_pips > 0 ? '+' : ''}${previewRakitan.hasil.jumlah_pips.toFixed(1)} pips`
                  : '-'
              }}
            </p>
            <p class="text-[10px] font-mono text-[#94A3B8] mt-0.5">
              {{ form.status === 'Closed' ? 'Terealisasi' : 'Posisi Open' }}
            </p>
          </div>

          <div
            class="p-3 rounded-lg border"
            :class="[
              !previewRakitan.hasil || previewRakitan.hasil.profit_loss_nominal === null
                ? 'bg-[#172033] border-[#1E293B]'
                : previewRakitan.hasil.profit_loss_nominal >= 0
                  ? 'bg-[#22C55E]/5 border-[#22C55E]/30'
                  : 'bg-[#EF4444]/5 border-[#EF4444]/30',
            ]"
          >
            <p class="text-[11px] text-[#94A3B8]">Estimasi Net PnL</p>
            <p
              class="font-mono font-bold text-sm mt-1"
              :class="[
                !previewRakitan.hasil || previewRakitan.hasil.profit_loss_nominal === null
                  ? 'text-[#94A3B8]'
                  : previewRakitan.hasil.profit_loss_nominal >= 0
                    ? 'text-[#22C55E]'
                    : 'text-[#EF4444]',
              ]"
            >
              {{
                previewRakitan.hasil && previewRakitan.hasil.profit_loss_nominal !== null
                  ? formatUsdBertanda(previewRakitan.hasil.profit_loss_nominal)
                  : '-'
              }}
            </p>
            <p class="text-[10px] font-mono text-[#94A3B8] mt-0.5">
              Margin %:
              {{
                previewRakitan.hasil && previewRakitan.hasil.profit_loss_persen !== null
                  ? formatPersenBertanda(previewRakitan.hasil.profit_loss_persen)
                  : '-'
              }}
            </p>
          </div>
        </div>

        <div
          v-if="previewRakitan.peringatan.length > 0"
          class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg space-y-1"
        >
          <p class="text-xs font-semibold text-[#F59E0B]">Peringatan (tidak memblokir simpan):</p>
          <ul class="text-xs text-[#F59E0B]/90 list-disc list-inside space-y-0.5">
            <li v-for="pesan in previewRakitan.peringatan" :key="pesan">{{ pesan }}</li>
          </ul>
        </div>
      </div>

      <div>
        <FieldLabel
          :for-id="`${idPrefix}-catatan`"
          label="Catatan Strategi"
          keterangan="Alasan teknikal, rilis berita makro, evaluasi eksekusi, atau kondisi psikologis."
        />
        <textarea
          :id="`${idPrefix}-catatan`"
          v-model="form.catatan"
          rows="3"
          placeholder="Alasan teknikal/fundamental, news event, atau psikologi saat transaksi..."
          class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg p-3 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
        ></textarea>
      </div>

      <div
        v-if="pernahSubmit && daftarErrorSubmit.length > 0"
        class="p-3 bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg space-y-1"
      >
        <p class="text-xs font-semibold text-[#EF4444]">Lengkapi parameter transaksi forex berikut:</p>
        <ul class="text-xs text-[#EF4444]/90 list-disc list-inside space-y-0.5">
          <li v-for="pesan in daftarErrorSubmit" :key="pesan">{{ pesan }}</li>
        </ul>
      </div>

      <div
        v-if="peringatanReload"
        class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg text-xs text-[#F59E0B] space-y-2"
      >
        <p>{{ peringatanReload }}</p>
        <RouterLink
          :to="{ name: 'forex-dashboard' }"
          class="inline-block underline font-semibold text-[#F8FAFC]"
        >
          Buka Dashboard Forex untuk memuat ulang
        </RouterLink>
      </div>

      <div
        v-if="forexStore.pesanError && !peringatanReload"
        class="p-3 bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg text-xs text-[#EF4444]"
      >
        {{ forexStore.pesanError }}
      </div>

      <div
        v-if="pesanSukses"
        class="p-3 bg-[#22C55E]/10 border border-[#22C55E]/20 rounded-lg text-xs text-[#22C55E] font-semibold flex flex-wrap items-center justify-between gap-2"
      >
        <span>{{ pesanSukses }}</span>
        <RouterLink
          :to="{ name: 'forex-dashboard' }"
          class="underline text-[#F8FAFC] font-medium"
        >
          Lihat Dashboard
        </RouterLink>
      </div>

      <div class="flex flex-col sm:flex-row gap-3">
        <button
          type="submit"
          :disabled="forexStore.sedangMenyimpan || sedangMemuatEdit || Boolean(errorBarisEdit)"
          class="flex-1 bg-[#6366F1] hover:bg-[#6366F1]/90 text-white font-semibold rounded-lg py-2.5 text-sm transition shadow-lg shadow-[#6366F1]/20 disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none flex items-center justify-center gap-2 cursor-pointer"
        >
          <span
            v-if="forexStore.sedangMenyimpan"
            class="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"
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
          class="px-5 py-2.5 rounded-lg border border-[#1E293B] text-center text-sm text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#6366F1]/50 transition"
        >
          Input Baru
        </RouterLink>
      </div>
    </template>
  </form>
</template>