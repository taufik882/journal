<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Decimal from 'decimal.js'
import { normalisasiNamaBroker, useConfigFeeStore } from '@/stores/configFeeStore'
import { useKriptoStore } from '@/stores/kriptoStore'
import { ambilTanggalHariIniLokal, isTanggalValid } from '@/utils/dateHelper'
import {
  DECIMAL_PLACES,
  formatKeAngka,
  formatMataUang,
  keDecimal,
} from '@/utils/decimalHelper'
import { hitungTransaksiKripto } from '@/utils/tradeCalculators'
import FieldLabel from '@/components/common/FieldLabel.vue'

const OPSI_EXCHANGE_MANUAL = '__MANUAL__'
const OPSI_MODE_MARGIN = [
  { nilai: '', label: 'Tidak diisi' },
  { nilai: 'Isolated', label: 'Isolated' },
  { nilai: 'Cross', label: 'Cross' },
]

const route = useRoute()
const router = useRouter()
const configFeeStore = useConfigFeeStore()
const kriptoStore = useKriptoStore()

const sedangMemuatAwal = ref(false)
const berhasilMuatTransaksi = ref(false)
const berhasilMuatConfig = ref(false)
const errorMuatTransaksi = ref('')
const errorMuatConfig = ref('')
const errorTransaksiTidakDitemukan = ref('')

const form = ref(buatFormKosong())
const tarifAktif = ref(buatTarifKosong())
const sumberTarif = ref('manual')

const idSedangDiedit = ref(null)
const brokerLamaEdit = ref('')
const brokerManualDipilihUser = ref(false)
const feeEntryOverrideDariLama = ref(false)
const feeExitOverrideDariLama = ref(false)
const jumlahKoinOverrideDariLama = ref(false)
const acuanEditLama = ref({
  modal_margin: '',
  leverage: '',
  harga_entry: '',
  harga_exit: '',
  fee_entry: '',
  jumlah_koin: '',
})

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

function keStringAngkaPresisi(nilai, fallback = '') {
  if (isKosong(nilai)) {
    return fallback
  }
  try {
    const dec = keDecimal(nilai, 'Angka')
    return dec.isZero() ? '0' : dec.toFixed()
  } catch {
    return String(nilai)
  }
}

function nilaiBerbedaDariAcuan(nilaiBaru, acuan) {
  const baruKosong = isKosong(nilaiBaru)
  const acuanKosong = isKosong(acuan)
  if (baruKosong && acuanKosong) return false
  if (baruKosong !== acuanKosong) return true
  try {
    return !keDecimal(nilaiBaru, 'Nilai').eq(keDecimal(acuan, 'Acuan'))
  } catch {
    return String(nilaiBaru).trim() !== String(acuan).trim()
  }
}

function buatFormKosong() {
  return {
    tanggal: ambilTanggalHariIniLokal(),
    koin: '',
    broker: '',
    tipe_produk: 'Spot',
    mata_uang: 'IDR',
    arah: 'Long',
    status: 'Closed',
    modal_margin: '',
    leverage: '1',
    mode_margin: '',
    harga_entry: '',
    stop_loss: '',
    take_profit: '',
    harga_exit: '',
    harga_likuidasi: '',
    funding_fee: '',
    fee_entry_override: '',
    fee_exit_override: '',
    jumlah_koin_override: '',
    catatan: '',
  }
}

function buatTarifKosong() {
  return {
    fee_entry_rate: '0',
    fee_exit_rate: '0',
    fee_min: '0',
    pajak_jual_persen: '0',
  }
}

function buatTouchedKosong() {
  return {
    tanggal: false,
    koin: false,
    broker: false,
    modal_margin: false,
    leverage: false,
    harga_entry: false,
    stop_loss: false,
    take_profit: false,
    harga_exit: false,
    harga_likuidasi: false,
    funding_fee: false,
    fee_entry_override: false,
    fee_exit_override: false,
    jumlah_koin_override: false,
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

function cariConfigKripto(namaBroker, tipeProduk, mataUang, sertakanNonAktif = false) {
  return configFeeStore.cariKonfigurasiFee({
    namaBroker,
    instrumen: 'Kripto',
    tipeProduk,
    mataUang,
    sertakanNonAktif,
  })
}

function terapkanTarifDariConfig(namaBroker, opsi = {}) {
  const config = cariConfigKripto(
    namaBroker,
    form.value.tipe_produk,
    form.value.mata_uang,
    opsi.sertakanNonAktif === true
  )
  if (config) {
    tarifAktif.value = {
      fee_entry_rate: keStringAngkaPresisi(config.fee_entry_rate, '0'),
      fee_exit_rate: keStringAngkaPresisi(config.fee_exit_rate, '0'),
      fee_min: keStringAngkaPresisi(config.fee_min, '0'),
      pajak_jual_persen: keStringAngkaPresisi(config.pajak_jual_persen, '0'),
    }
    sumberTarif.value = 'config'
    return true
  }

  tarifAktif.value = buatTarifKosong()
  sumberTarif.value = 'manual'
  return false
}

const isModeEdit = computed(() => idSedangDiedit.value !== null)
const isSpot = computed(() => form.value.tipe_produk === 'Spot')
const isStatusClosed = computed(() => form.value.status === 'Closed')
const desimalNominal = computed(() =>
  form.value.mata_uang === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd
)
const labelMataUang = computed(() =>
  form.value.mata_uang === 'IDR' ? 'IDR' : 'USD / USDT'
)
const adaQueryEdit = computed(() => normalisasiQueryParam(route.query.edit).length > 0)

const configAktifBrokerSaatIni = computed(() =>
  cariConfigKripto(
    form.value.broker,
    form.value.tipe_produk,
    form.value.mata_uang,
    false
  )
)

const opsiBrokerTersedia = computed(() => {
  const petaNama = new Map()
  const dariConfig = configFeeStore.ambilDaftarBroker('Kripto', {
    tipeProduk: form.value.tipe_produk,
    mataUang: form.value.mata_uang,
  })

  for (const nama of dariConfig) {
    const kunci = normalisasiNamaBroker(nama)
    if (kunci && !petaNama.has(kunci)) {
      petaNama.set(kunci, nama)
    }
  }

  for (const tx of kriptoStore.daftarTransaksi) {
    if (
      tx.tipe_produk !== form.value.tipe_produk ||
      tx.mata_uang !== form.value.mata_uang
    ) {
      continue
    }
    const nama = String(tx.broker ?? '').trim()
    const kunci = normalisasiNamaBroker(nama)
    if (kunci && !petaNama.has(kunci)) {
      petaNama.set(kunci, nama)
    }
  }

  const brokerSaatIni = String(form.value.broker ?? '').trim()
  const kunciSaatIni = normalisasiNamaBroker(brokerSaatIni)
  if (isModeEdit.value && kunciSaatIni && !petaNama.has(kunciSaatIni)) {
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
  jumlahKoinOverrideDariLama.value = false
  acuanEditLama.value = {
    modal_margin: '',
    leverage: '',
    harga_entry: '',
    harga_exit: '',
    fee_entry: '',
    jumlah_koin: '',
  }
  pernahSubmit.value = false
  touched.value = buatTouchedKosong()
  kriptoStore.bersihkanError()
}

function terapkanTransaksiKeForm(tx, aksiQuery) {
  if (tx.tipe_produk !== 'Spot' && tx.tipe_produk !== 'Futures') {
    idSedangDiedit.value = null
    errorTransaksiTidakDitemukan.value =
      `Transaksi "${tx.id_transaksi}" memiliki tipe_produk "${tx.tipe_produk}" yang tidak dikenali sehingga tidak aman diedit lewat form.`
    return
  }

  if (tx.mata_uang !== 'IDR' && tx.mata_uang !== 'USD') {
    idSedangDiedit.value = null
    errorTransaksiTidakDitemukan.value =
      `Transaksi "${tx.id_transaksi}" memiliki mata_uang "${tx.mata_uang}" yang tidak dikenali sehingga tidak aman diedit lewat form.`
    return
  }

  if (tx.tipe_produk === 'Futures' && tx.mata_uang !== 'USD') {
    idSedangDiedit.value = null
    errorTransaksiTidakDitemukan.value =
      `Transaksi Futures "${tx.id_transaksi}" memiliki mata_uang "${tx.mata_uang}" yang tidak valid.`
    return
  }

  const produkSpot = tx.tipe_produk === 'Spot'
  const statusAwal = aksiQuery === 'tutup'
    ? 'Closed'
    : tx.status === 'Open'
      ? 'Open'
      : 'Closed'

  const modalStr = keStringAngkaPresisi(tx.modal_margin)
  const leverageStr = produkSpot ? '1' : keStringAngkaPresisi(tx.leverage)
  const entryStr = keStringAngkaPresisi(tx.harga_entry)
  const exitStr = keStringAngkaPresisi(tx.harga_exit)
  const feeEntryStr = keStringAngkaPresisi(tx.fee_entry)
  const feeExitStr = tx.status === 'Closed' ? keStringAngkaPresisi(tx.fee_exit) : ''
  const koinStr = keStringAngkaPresisi(tx.jumlah_koin)

  idSedangDiedit.value = tx.id_transaksi
  brokerLamaEdit.value = String(tx.broker ?? '').trim()
  errorTransaksiTidakDitemukan.value = ''
  pernahSubmit.value = false
  touched.value = buatTouchedKosong()

  form.value = {
    tanggal: tx.tanggal || ambilTanggalHariIniLokal(),
    koin: String(tx.koin ?? '').trim().toUpperCase(),
    broker: brokerLamaEdit.value,
    tipe_produk: tx.tipe_produk,
    mata_uang: tx.mata_uang,
    arah: produkSpot ? 'Long' : (tx.arah === 'Short' ? 'Short' : 'Long'),
    status: statusAwal,
    modal_margin: modalStr,
    leverage: leverageStr,
    mode_margin: produkSpot ? '' : (tx.mode_margin || ''),
    harga_entry: entryStr,
    stop_loss: keStringAngkaPresisi(tx.stop_loss),
    take_profit: keStringAngkaPresisi(tx.take_profit),
    harga_exit: exitStr,
    harga_likuidasi: produkSpot ? '' : keStringAngkaPresisi(tx.harga_likuidasi),
    funding_fee: produkSpot ? '' : keStringAngkaPresisi(tx.funding_fee),
    fee_entry_override: feeEntryStr,
    fee_exit_override: feeExitStr,
    jumlah_koin_override: koinStr,
    catatan: String(tx.catatan ?? ''),
  }

  feeEntryOverrideDariLama.value = !isKosong(feeEntryStr)
  feeExitOverrideDariLama.value = !isKosong(feeExitStr)
  jumlahKoinOverrideDariLama.value = !isKosong(koinStr)
  acuanEditLama.value = {
    modal_margin: modalStr,
    leverage: leverageStr,
    harga_entry: entryStr,
    harga_exit: exitStr,
    fee_entry: feeEntryStr,
    jumlah_koin: koinStr,
  }

  const punyaSnapshot =
    !isKosong(tx.fee_entry_rate_snapshot) ||
    !isKosong(tx.fee_exit_rate_snapshot)

  if (punyaSnapshot) {
    // Transaksi_Kripto tidak menyimpan fee_min dan pajak_jual_persen historis
    tarifAktif.value = {
      fee_entry_rate: keStringAngkaPresisi(tx.fee_entry_rate_snapshot, '0'),
      fee_exit_rate: keStringAngkaPresisi(tx.fee_exit_rate_snapshot, '0'),
      fee_min: '0',
      pajak_jual_persen: '0',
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

  if (!berhasilMuatTransaksi.value) {
    return
  }

  if (idQuery !== idSedangDiedit.value) {
    bersihkanTimerSukses()
    pesanSukses.value = ''
    pesanErrorForm.value = ''
    pesanPeringatanReload.value = ''
  }

  const tx = kriptoStore.ambilTransaksiById(idQuery)
  if (!tx) {
    idSedangDiedit.value = null
    errorTransaksiTidakDitemukan.value =
      `Transaksi kripto dengan ID "${idQuery}" tidak ditemukan di tab Transaksi_Kripto.`
    return
  }

  terapkanTransaksiKeForm(tx, aksiQuery)
}

async function muatDataAwal() {
  sedangMemuatAwal.value = true
  errorMuatTransaksi.value = ''
  errorMuatConfig.value = ''

  const [hasilTransaksi, hasilConfig] = await Promise.allSettled([
    kriptoStore.ambilDaftarTransaksi(),
    configFeeStore.ambilDaftarConfig(),
  ])

  if (hasilTransaksi.status === 'fulfilled') {
    berhasilMuatTransaksi.value = true
    pesanPeringatanReload.value = ''
  } else {
    errorMuatTransaksi.value =
      hasilTransaksi.reason?.message || 'Gagal memuat data Transaksi_Kripto.'
  }

  if (hasilConfig.status === 'fulfilled') {
    berhasilMuatConfig.value = true
  } else {
    errorMuatConfig.value =
      hasilConfig.reason?.message || 'Gagal memuat data Konfigurasi_Fee.'
  }

  if (
    hasilConfig.status === 'fulfilled' &&
    !isModeEdit.value &&
    String(form.value.broker ?? '').trim() &&
    sumberTarif.value !== 'config'
  ) {
    terapkanTarifDariConfig(form.value.broker, { sertakanNonAktif: false })
  }

  sedangMemuatAwal.value = false
  sinkronkanModeDariRoute()
}

watch(
  [() => route.query.edit, () => route.query.aksi, berhasilMuatTransaksi],
  () => {
    sinkronkanModeDariRoute()
  }
)

onMounted(() => {
  muatDataAwal()
})

onBeforeUnmount(() => {
  bersihkanTimerSukses()
})

function selaraskanBrokerSetelahKonteksBerubah() {
  const brokerSaatIni = String(form.value.broker ?? '').trim()
  if (!brokerSaatIni) {
    tarifAktif.value = buatTarifKosong()
    sumberTarif.value = 'manual'
    return
  }

  if (brokerManualDipilihUser.value) {
    terapkanTarifDariConfig(brokerSaatIni, { sertakanNonAktif: false })
    return
  }

  const target = normalisasiNamaBroker(brokerSaatIni)
  const masihAda = opsiBrokerTersedia.value.some(
    (nama) => normalisasiNamaBroker(nama) === target
  )

  if (masihAda) {
    terapkanTarifDariConfig(brokerSaatIni, { sertakanNonAktif: false })
  } else {
    form.value.broker = ''
    tarifAktif.value = buatTarifKosong()
    sumberTarif.value = 'manual'
  }
}

function gantiTipeProduk(tipeBaru) {
  if (isModeEdit.value || form.value.tipe_produk === tipeBaru) {
    return
  }

  form.value.tipe_produk = tipeBaru
  touched.value.leverage = false
  touched.value.harga_likuidasi = false
  touched.value.funding_fee = false

  if (tipeBaru === 'Spot') {
    form.value.arah = 'Long'
    form.value.leverage = '1'
    form.value.mode_margin = ''
    form.value.harga_likuidasi = ''
    form.value.funding_fee = ''
  } else {
    form.value.mata_uang = 'USD'
    if (isKosong(form.value.leverage) || String(form.value.leverage) === '1') {
      form.value.leverage = ''
    }
  }

  selaraskanBrokerSetelahKonteksBerubah()
}

function gantiMataUang(mataUangBaru) {
  if (isModeEdit.value || !isSpot.value || form.value.mata_uang === mataUangBaru) {
    return
  }
  form.value.mata_uang = mataUangBaru
  selaraskanBrokerSetelahKonteksBerubah()
}

function gantiArah(arahBaru) {
  if (isSpot.value) {
    return
  }
  form.value.arah = arahBaru
}

function gantiStatusTransaksi(statusBaru) {
  form.value.status = statusBaru
  if (statusBaru === 'Open') {
    touched.value.harga_exit = false
    touched.value.fee_exit_override = false
  }
}

function handlePilihBroker(event) {
  const nilai = event.target.value
  touched.value.broker = true

  if (nilai === OPSI_EXCHANGE_MANUAL) {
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
    terapkanTarifDariConfig(nilai, {
      sertakanNonAktif: isModeEdit.value && !brokerBerubahSaatEdit,
    })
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

function resetOverrideJumlahKoin() {
  form.value.jumlah_koin_override = ''
  jumlahKoinOverrideDariLama.value = false
  touched.value.jumlah_koin_override = false
}

function formatHargaKripto(nilai, mataUang) {
  if (isKosong(nilai)) {
    return '-'
  }
  const kode = mataUang === 'IDR' ? 'IDR' : 'USD'
  let angka
  try {
    angka = formatKeAngka(nilai, DECIMAL_PLACES.kripto)
  } catch {
    return '-'
  }
  return new Intl.NumberFormat(kode === 'IDR' ? 'id-ID' : 'en-US', {
    style: 'currency',
    currency: kode,
    minimumFractionDigits: kode === 'IDR' ? 0 : 2,
    maximumFractionDigits: DECIMAL_PLACES.kripto,
  }).format(angka)
}

function formatJumlahKoin(nilai) {
  if (isKosong(nilai)) {
    return '-'
  }
  try {
    const dec = keDecimal(nilai, 'Jumlah koin').toDecimalPlaces(
      DECIMAL_PLACES.kripto,
      Decimal.ROUND_HALF_UP
    )
    return dec.isZero() ? '0' : dec.toFixed()
  } catch {
    return '-'
  }
}

function validasiPositifSetelahBulat(nilai, desimal, label) {
  if (isKosong(nilai)) {
    return `${label} wajib diisi.`
  }
  try {
    const angka = keDecimal(nilai, label)
    if (angka.lte(0)) {
      return `${label} harus lebih dari 0.`
    }
    const bulat = formatKeAngka(angka, desimal)
    if (new Decimal(bulat).lte(0)) {
      return `${label} terlalu kecil setelah pembulatan ${desimal} desimal.`
    }
    return ''
  } catch {
    return `${label} harus berupa angka yang valid.`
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
  if (
    !isModeEdit.value ||
    !feeEntryOverrideDariLama.value ||
    isKosong(form.value.fee_entry_override)
  ) {
    return ''
  }
  const berubah =
    nilaiBerbedaDariAcuan(form.value.modal_margin, acuanEditLama.value.modal_margin) ||
    (!isSpot.value && nilaiBerbedaDariAcuan(form.value.leverage, acuanEditLama.value.leverage)) ||
    nilaiBerbedaDariAcuan(form.value.harga_entry, acuanEditLama.value.harga_entry)
  return berubah
    ? 'Modal, leverage, atau harga entry berubah. Periksa kembali override fee entry atau klik Reset ke otomatis.'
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
    nilaiBerbedaDariAcuan(form.value.modal_margin, acuanEditLama.value.modal_margin) ||
    (!isSpot.value && nilaiBerbedaDariAcuan(form.value.leverage, acuanEditLama.value.leverage)) ||
    nilaiBerbedaDariAcuan(form.value.harga_entry, acuanEditLama.value.harga_entry) ||
    nilaiBerbedaDariAcuan(form.value.harga_exit, acuanEditLama.value.harga_exit) ||
    nilaiBerbedaDariAcuan(form.value.jumlah_koin_override, acuanEditLama.value.jumlah_koin)
  return berubah
    ? 'Ukuran posisi atau harga exit berubah. Periksa kembali override fee exit atau klik Reset ke otomatis.'
    : ''
})

const peringatanOverrideKoin = computed(() => {
  if (
    !isModeEdit.value ||
    !jumlahKoinOverrideDariLama.value ||
    isKosong(form.value.jumlah_koin_override)
  ) {
    return ''
  }
  const berubah =
    nilaiBerbedaDariAcuan(form.value.modal_margin, acuanEditLama.value.modal_margin) ||
    (!isSpot.value && nilaiBerbedaDariAcuan(form.value.leverage, acuanEditLama.value.leverage)) ||
    nilaiBerbedaDariAcuan(form.value.harga_entry, acuanEditLama.value.harga_entry) ||
    nilaiBerbedaDariAcuan(form.value.fee_entry_override, acuanEditLama.value.fee_entry)
  return berubah
    ? 'Modal, leverage, harga entry, atau fee entry berubah. Periksa kembali override jumlah koin atau klik Reset ke otomatis.'
    : ''
})

const errorPerField = computed(() => {
  const hasil = {
    tanggal: '',
    koin: '',
    broker: '',
    modal_margin: '',
    leverage: '',
    harga_entry: '',
    stop_loss: '',
    take_profit: '',
    harga_exit: '',
    harga_likuidasi: '',
    funding_fee: '',
    fee_entry_override: '',
    fee_exit_override: '',
    jumlah_koin_override: '',
  }

  if (!isTanggalValid(form.value.tanggal)) {
    hasil.tanggal = 'Tanggal wajib berformat YYYY-MM-DD yang valid.'
  }

  if (!String(form.value.koin ?? '').trim()) {
    hasil.koin = 'Simbol koin wajib diisi.'
  }

  if (!String(form.value.broker ?? '').trim()) {
    hasil.broker = 'Exchange atau broker wajib dipilih atau diisi.'
  }

  hasil.modal_margin = validasiPositifSetelahBulat(
    form.value.modal_margin,
    desimalNominal.value,
    isSpot.value ? 'Modal transaksi' : 'Margin awal'
  )

  if (!isSpot.value) {
    hasil.leverage = validasiPositifSetelahBulat(
      form.value.leverage,
      2,
      'Leverage'
    )
  }

  hasil.harga_entry = validasiPositifSetelahBulat(
    form.value.harga_entry,
    DECIMAL_PLACES.kripto,
    'Harga entry'
  )
  hasil.stop_loss = validasiPositifSetelahBulat(
    form.value.stop_loss,
    DECIMAL_PLACES.kripto,
    'Stop loss'
  )
  hasil.take_profit = validasiPositifSetelahBulat(
    form.value.take_profit,
    DECIMAL_PLACES.kripto,
    'Take profit'
  )

  if (isStatusClosed.value) {
    hasil.harga_exit = validasiPositifSetelahBulat(
      form.value.harga_exit,
      DECIMAL_PLACES.kripto,
      'Harga exit'
    )
  }

  if (!isSpot.value && !isKosong(form.value.harga_likuidasi)) {
    hasil.harga_likuidasi = validasiPositifSetelahBulat(
      form.value.harga_likuidasi,
      DECIMAL_PLACES.kripto,
      'Harga likuidasi'
    )
  }

  if (!isSpot.value && !isKosong(form.value.funding_fee)) {
    try {
      keDecimal(form.value.funding_fee, 'Funding fee')
    } catch {
      hasil.funding_fee = 'Funding fee harus berupa angka yang valid (boleh negatif atau positif).'
    }
  }

  hasil.fee_entry_override = validasiOverrideFee(
    form.value.fee_entry_override,
    'Override fee entry'
  )

  if (
    isSpot.value &&
    !hasil.fee_entry_override &&
    !hasil.modal_margin &&
    !isKosong(form.value.fee_entry_override)
  ) {
    const feeBulat = formatKeAngka(
      keDecimal(form.value.fee_entry_override, 'Fee entry'),
      desimalNominal.value
    )
    const modalBulat = formatKeAngka(
      keDecimal(form.value.modal_margin, 'Modal'),
      desimalNominal.value
    )
    if (new Decimal(feeBulat).gte(new Decimal(modalBulat))) {
      hasil.fee_entry_override = 'Fee entry tidak boleh sama dengan atau melebihi modal.'
    }
  }

  if (isStatusClosed.value) {
    hasil.fee_exit_override = validasiOverrideFee(
      form.value.fee_exit_override,
      'Override fee exit'
    )
  }

  if (!isKosong(form.value.jumlah_koin_override)) {
    hasil.jumlah_koin_override = validasiPositifSetelahBulat(
      form.value.jumlah_koin_override,
      DECIMAL_PLACES.kripto,
      'Override jumlah koin'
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
    return { hasil: null, peringatan: [], error: '' }
  }

  try {
    // Pra-pembulatan disamakan dengan bangunPayloadKripto agar preview identik dengan nilai tersimpan
    const modalBulat = formatKeAngka(
      keDecimal(form.value.modal_margin, 'Modal atau margin'),
      desimalNominal.value
    )
    const leverageBulat = isSpot.value
      ? 1
      : formatKeAngka(keDecimal(form.value.leverage, 'Leverage'), 2)
    const entryBulat = formatKeAngka(
      keDecimal(form.value.harga_entry, 'Harga entry'),
      DECIMAL_PLACES.kripto
    )
    const slBulat = formatKeAngka(
      keDecimal(form.value.stop_loss, 'Stop loss'),
      DECIMAL_PLACES.kripto
    )
    const tpBulat = formatKeAngka(
      keDecimal(form.value.take_profit, 'Take profit'),
      DECIMAL_PLACES.kripto
    )
    const exitBulat = isStatusClosed.value
      ? formatKeAngka(keDecimal(form.value.harga_exit, 'Harga exit'), DECIMAL_PLACES.kripto)
      : null
    const liqBulat = !isSpot.value && !isKosong(form.value.harga_likuidasi)
      ? formatKeAngka(
          keDecimal(form.value.harga_likuidasi, 'Harga likuidasi'),
          DECIMAL_PLACES.kripto
        )
      : null
    const fundingBulat = !isSpot.value && !isKosong(form.value.funding_fee)
      ? formatKeAngka(keDecimal(form.value.funding_fee, 'Funding fee'), DECIMAL_PLACES.usd)
      : 0

    const hasil = hitungTransaksiKripto({
      tipe_produk: form.value.tipe_produk,
      mata_uang: form.value.mata_uang,
      arah: form.value.arah,
      status: form.value.status,
      modal_margin: modalBulat,
      leverage: leverageBulat,
      mode_margin: isSpot.value ? '' : form.value.mode_margin,
      harga_entry: entryBulat,
      stop_loss: slBulat,
      take_profit: tpBulat,
      harga_exit: exitBulat,
      harga_likuidasi: liqBulat,
      funding_fee: fundingBulat,
      fee_entry_rate: tarifAktif.value.fee_entry_rate,
      fee_exit_rate: tarifAktif.value.fee_exit_rate,
      fee_min: tarifAktif.value.fee_min,
      pajak_jual_persen: tarifAktif.value.pajak_jual_persen,
      fee_entry_override: form.value.fee_entry_override,
      fee_exit_override: isStatusClosed.value ? form.value.fee_exit_override : '',
      jumlah_koin_override: form.value.jumlah_koin_override,
    })

    return {
      hasil,
      peringatan: hasil.peringatan ?? [],
      error: '',
    }
  } catch (error) {
    return {
      hasil: null,
      peringatan: [],
      error: error?.message || 'Input belum dapat dihitung.',
    }
  }
})

const labelSumberTarif = computed(() => {
  if (sumberTarif.value === 'snapshot') return 'Snapshot Tersimpan'
  if (sumberTarif.value === 'config') return 'Konfigurasi Aktif'
  return 'Manual / 0%'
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
  if (adaQueryEdit.value) {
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

  if (previewKalkulasi.value.error) {
    pesanErrorForm.value = previewKalkulasi.value.error
    return
  }

  const dataKirim = {
    tanggal: form.value.tanggal,
    koin: form.value.koin,
    broker: form.value.broker,
    tipe_produk: form.value.tipe_produk,
    mata_uang: form.value.mata_uang,
    arah: isSpot.value ? 'Long' : form.value.arah,
    status: form.value.status,
    modal_margin: form.value.modal_margin,
    leverage: isSpot.value ? 1 : form.value.leverage,
    mode_margin: isSpot.value ? '' : form.value.mode_margin,
    harga_entry: form.value.harga_entry,
    stop_loss: form.value.stop_loss,
    take_profit: form.value.take_profit,
    harga_exit: isStatusClosed.value ? form.value.harga_exit : null,
    harga_likuidasi: isSpot.value || isKosong(form.value.harga_likuidasi)
      ? null
      : form.value.harga_likuidasi,
    funding_fee: isSpot.value || isKosong(form.value.funding_fee)
      ? 0
      : form.value.funding_fee,
    fee_entry_rate: tarifAktif.value.fee_entry_rate,
    fee_exit_rate: tarifAktif.value.fee_exit_rate,
    fee_min: tarifAktif.value.fee_min,
    pajak_jual_persen: tarifAktif.value.pajak_jual_persen,
    fee_entry_override: form.value.fee_entry_override,
    fee_exit_override: isStatusClosed.value ? form.value.fee_exit_override : '',
    jumlah_koin_override: form.value.jumlah_koin_override,
    catatan: form.value.catatan,
  }

  const sedangEdit = isModeEdit.value
  const idTarget = idSedangDiedit.value
  const hasil = sedangEdit
    ? await kriptoStore.updateTransaksiKripto(idTarget, dataKirim)
    : await kriptoStore.simpanTransaksiBaru(dataKirim)

  if (!hasil.simpanBerhasil) {
    pesanErrorForm.value = hasil.error || 'Gagal menyimpan transaksi kripto.'
    return
  }

  if (sedangEdit && adaQueryEdit.value) {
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
    ? 'Perubahan transaksi kripto berhasil disimpan.'
    : 'Transaksi kripto baru berhasil disimpan ke jurnal.'
  jadwalkanSembunyikanSukses()
}
</script>

<template>
  <div class="max-w-4xl mx-auto p-4 sm:p-6 space-y-5 text-[#F8FAFC]">
    <!-- Error Pemuatan Transaksi_Kripto -->
    <div
      v-if="errorMuatTransaksi"
      class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="text-xs font-semibold text-[#EF4444]">Gagal memuat Transaksi_Kripto</p>
        <p class="text-xs text-[#EF4444]/85">{{ errorMuatTransaksi }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatAwal"
        @click="muatDataAwal"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-[#F8FAFC] border border-[#EF4444]/30 transition shrink-0"
      >
        Coba Lagi
      </button>
    </div>

    <!-- Error Pemuatan Konfigurasi_Fee (Non-Pemblokir) -->
    <div
      v-if="errorMuatConfig"
      class="p-4 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="text-xs font-semibold text-[#F59E0B]">Konfigurasi_Fee belum dapat dimuat</p>
        <p class="text-xs text-[#F59E0B]/90">
          Daftar exchange aktif dan tarif otomatis sementara tidak tersedia ({{ errorMuatConfig }}). Anda tetap dapat mengisi exchange secara manual dan memakai override fee.
        </p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatAwal"
        @click="muatDataAwal"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30 text-[#F8FAFC] border border-[#F59E0B]/30 transition shrink-0"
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
        :disabled="sedangMemuatAwal"
        @click="muatDataAwal"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30 text-[#F8FAFC] border border-[#F59E0B]/30 transition shrink-0"
      >
        Muat Ulang Data
      </button>
    </div>

    <!-- Skeleton saat memuat ID Edit dari URL -->
    <div
      v-if="sedangMemuatAwal && adaQueryEdit && !berhasilMuatTransaksi"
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

    <!-- Panel Error Edit Tidak Ditemukan atau Data Korup -->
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

    <div
      v-else-if="adaQueryEdit && !berhasilMuatTransaksi && !sedangMemuatAwal"
      class="p-6 bg-[#172033] border border-[#1E293B] rounded-xl space-y-3 text-center"
    >
      <p class="text-sm font-semibold text-[#F8FAFC]">
        Transaksi belum dapat dibuka karena data server gagal dimuat.
      </p>
      <div class="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          @click="muatDataAwal"
          class="px-4 py-2 rounded-lg text-xs font-semibold bg-[#6366F1] hover:bg-[#6366F1]/90 text-white transition"
        >
          Coba Muat Ulang
        </button>
        <button
          type="button"
          @click="batalEdit"
          class="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0B1120] border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] transition"
        >
          Input Transaksi Baru
        </button>
      </div>
    </div>

    <form
      v-else
      novalidate
      @submit.prevent="handleSubmit"
      class="p-5 sm:p-6 bg-[#172033] border border-[#1E293B] rounded-xl shadow-2xl space-y-6"
    >
      <!-- Header Form -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1E293B] pb-4">
        <div>
          <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">
            {{ isModeEdit ? 'Edit / Tutup Transaksi Kripto' : 'Input Transaksi Kripto' }}
          </h2>
          <p class="text-xs text-[#94A3B8] mt-0.5">
            Spot Net-from-Modal (IDR atau USD/USDT) dan Futures USD berbasis nilai nosional serta ROE
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="px-2.5 py-1 text-[11px] font-mono font-semibold rounded border"
            :class="
              isSpot
                ? 'bg-[#06B6D4]/10 text-[#06B6D4] border-[#06B6D4]/25'
                : 'bg-[#6366F1]/10 text-[#6366F1] border-[#6366F1]/25'
            "
          >
            {{ isSpot ? `SPOT ${form.mata_uang}` : 'FUTURES USD' }}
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

      <!-- Peringatan Konfigurasi Fee -->
      <div
        v-if="configFeeStore.peringatanConfig.length > 0"
        class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-lg text-[11px] text-[#F59E0B]/90 space-y-0.5"
      >
        <p class="font-semibold text-[#F59E0B]">Catatan Konfigurasi Fee:</p>
        <ul class="list-disc list-inside space-y-0.5">
          <li v-for="(pesan, idx) in configFeeStore.peringatanConfig" :key="idx">{{ pesan }}</li>
        </ul>
      </div>

      <!-- Seksi 1: Jenis Produk, Mata Uang, dan Identitas Transaksi -->
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Produk & Identitas Transaksi
          </h3>
          <span v-if="isModeEdit" class="text-[11px] text-[#F59E0B]">
            Tipe produk dan mata uang dikunci selama mode Edit agar kelompok saldo tetap konsisten.
          </span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <FieldLabel
              label="Tipe Produk"
              keterangan="Spot memakai model Net-from-Modal (khusus Long, leverage 1x). Futures memakai margin USD dengan leverage serta dukungan Long atau Short."
            />
            <div class="mt-1 grid grid-cols-2 gap-1.5 bg-[#0B1120] p-1 rounded-lg border border-[#1E293B]">
              <button
                type="button"
                :disabled="isModeEdit"
                @click="gantiTipeProduk('Spot')"
                class="py-1.5 rounded text-xs font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed"
                :class="
                  isSpot
                    ? 'bg-[#6366F1] text-white border border-[#6366F1]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                Spot
              </button>
              <button
                type="button"
                :disabled="isModeEdit"
                @click="gantiTipeProduk('Futures')"
                class="py-1.5 rounded text-xs font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed"
                :class="
                  !isSpot
                    ? 'bg-[#6366F1] text-white border border-[#6366F1]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                Futures
              </button>
            </div>
          </div>

          <div>
            <FieldLabel
              label="Mata Uang Akun"
              keterangan="Pair USDT otomatis dinormalisasi ke USD agar selaras dengan backend Code.gs dan rekap Modal_Broker. Kripto Futures hanya mendukung USD."
            />
            <div
              v-if="isSpot"
              class="mt-1 grid grid-cols-2 gap-1.5 bg-[#0B1120] p-1 rounded-lg border border-[#1E293B]"
            >
              <button
                type="button"
                :disabled="isModeEdit"
                @click="gantiMataUang('IDR')"
                class="py-1.5 rounded text-xs font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed"
                :class="
                  form.mata_uang === 'IDR'
                    ? 'bg-[#06B6D4]/20 text-[#06B6D4] border border-[#06B6D4]/30'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                IDR
              </button>
              <button
                type="button"
                :disabled="isModeEdit"
                @click="gantiMataUang('USD')"
                class="py-1.5 rounded text-xs font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed"
                :class="
                  form.mata_uang === 'USD'
                    ? 'bg-[#06B6D4]/20 text-[#06B6D4] border border-[#06B6D4]/30'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                USD / USDT
              </button>
            </div>
            <div
              v-else
              class="mt-1 px-3 py-2 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs font-mono text-[#06B6D4] flex items-center justify-between"
            >
              <span>USD / USDT</span>
              <span class="text-[10px] text-[#94A3B8]">Terkunci</span>
            </div>
          </div>

          <div>
            <FieldLabel
              label="Arah Posisi"
              keterangan="Kripto Spot hanya mendukung arah Long. Kripto Futures mendukung posisi Long (beli) maupun Short (jual)."
            />
            <div
              v-if="isSpot"
              class="mt-1 px-3 py-2 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs font-mono text-[#22C55E] flex items-center justify-between"
            >
              <span>LONG ONLY</span>
              <span class="text-[10px] text-[#94A3B8]">Spot</span>
            </div>
            <div
              v-else
              class="mt-1 grid grid-cols-2 gap-1.5 bg-[#0B1120] p-1 rounded-lg border border-[#1E293B]"
            >
              <button
                type="button"
                @click="gantiArah('Long')"
                class="py-1.5 rounded text-xs font-semibold transition"
                :class="
                  form.arah === 'Long'
                    ? 'bg-[#22C55E]/20 text-[#22C55E] border border-[#22C55E]/30'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                Long
              </button>
              <button
                type="button"
                @click="gantiArah('Short')"
                class="py-1.5 rounded text-xs font-semibold transition"
                :class="
                  form.arah === 'Short'
                    ? 'bg-[#EF4444]/20 text-[#EF4444] border border-[#EF4444]/30'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                "
              >
                Short
              </button>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <FieldLabel
              label="Tanggal"
              for-id="kripto-tanggal"
              keterangan="Tanggal saat posisi dibuka dalam format YYYY-MM-DD (zona waktu WIB)."
            />
            <input
              id="kripto-tanggal"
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
              label="Koin"
              for-id="kripto-koin"
              keterangan="Simbol aset kripto seperti BTC, ETH, SOL, atau pasangan koin yang ditransaksikan."
            />
            <input
              id="kripto-koin"
              v-model="form.koin"
              type="text"
              placeholder="BTC"
              @blur="touched.koin = true"
              :class="kelasInput('koin')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono uppercase font-bold tracking-wide focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('koin')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.koin }}
            </p>
          </div>

          <div>
            <FieldLabel
              label="Exchange / Broker"
              for-id="kripto-broker"
              keterangan="Daftar exchange disaring sesuai tipe produk dan mata uang aktif dari Konfigurasi_Fee serta riwayat transaksi."
            />
            <select
              v-if="tampilkanDropdownBroker"
              id="kripto-broker"
              :value="nilaiSelectBroker"
              @change="handlePilihBroker"
              @blur="touched.broker = true"
              :class="kelasInput('broker')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-1 transition"
            >
              <option value="">Pilih exchange...</option>
              <option v-for="nama in opsiBrokerTersedia" :key="nama" :value="nama">
                {{ nama }}
              </option>
              <option :value="OPSI_EXCHANGE_MANUAL">+ Exchange lainnya (input manual)</option>
            </select>
            <div v-else class="mt-1 space-y-1">
              <input
                id="kripto-broker"
                v-model="form.broker"
                type="text"
                placeholder="Contoh: Triv / Indodax"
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
                Pilih dari daftar exchange
              </button>
            </div>
            <p v-if="harusTampilError('broker')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.broker }}
            </p>
          </div>

          <div>
            <FieldLabel
              label="Status Posisi"
              keterangan="Pilih Open bila posisi masih berjalan (harga exit belum diisi). Pilih Closed bila sudah direalisasikan."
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
      </div>

      <!-- Seksi 2: Modal, Leverage, dan Harga Eksekusi -->
      <div class="space-y-4">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Modal & Harga Eksekusi ({{ labelMataUang }})
        </h3>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <FieldLabel
              :label="isSpot ? `Modal Transaksi (${labelMataUang})` : `Margin Awal (${labelMataUang})`"
              for-id="kripto-modal"
              :keterangan="
                isSpot
                  ? 'Total uang yang dikeluarkan termasuk fee beli (Net-from-Modal). Nilai aset bersih ditambah fee entry sama dengan angka ini.'
                  : 'Margin jaminan yang dikunci untuk membuka posisi Futures sebelum fee entry dan fee exit.'
              "
            />
            <input
              id="kripto-modal"
              v-model="form.modal_margin"
              type="number"
              step="any"
              inputmode="decimal"
              :placeholder="form.mata_uang === 'IDR' ? '1000000' : '100'"
              @blur="touched.modal_margin = true"
              :class="kelasInput('modal_margin')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('modal_margin')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.modal_margin }}
            </p>
            <p v-else class="text-[11px] text-[#94A3B8] mt-1 font-mono">
              {{ form.mata_uang === 'IDR' ? 'Dibulatkan ke Rupiah penuh (0 desimal)' : 'Dibulatkan 2 desimal USD' }}
            </p>
          </div>

          <div>
            <FieldLabel
              :label="`Harga Entry (${labelMataUang})`"
              for-id="kripto-entry"
              keterangan="Harga eksekusi masuk per 1 koin. Mendukung presisi hingga 8 desimal."
            />
            <input
              id="kripto-entry"
              v-model="form.harga_entry"
              type="number"
              step="any"
              inputmode="decimal"
              :placeholder="form.mata_uang === 'IDR' ? '1000000000' : '50000'"
              @blur="touched.harga_entry = true"
              :class="kelasInput('harga_entry')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('harga_entry')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.harga_entry }}
            </p>
          </div>

          <div>
            <FieldLabel
              :label="`Harga Exit (${labelMataUang})`"
              for-id="kripto-exit"
              keterangan="Harga eksekusi penutupan posisi per 1 koin. Wajib diisi saat status Closed."
            />
            <input
              id="kripto-exit"
              v-model="form.harga_exit"
              type="number"
              step="any"
              inputmode="decimal"
              :disabled="!isStatusClosed"
              :placeholder="isStatusClosed ? (form.mata_uang === 'IDR' ? '1100000000' : '52000') : 'Diisi saat ditutup'"
              @blur="touched.harga_exit = true"
              :class="kelasInput('harga_exit')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed"
            />
            <p v-if="harusTampilError('harga_exit')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.harga_exit }}
            </p>
          </div>
        </div>

        <!-- Parameter Khusus Futures -->
        <div
          v-if="!isSpot"
          class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-4 space-y-3"
        >
          <p class="text-[11px] font-semibold uppercase tracking-wider text-[#6366F1]">
            Parameter Futures (USD)
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <FieldLabel
                label="Leverage (x)"
                for-id="kripto-leverage"
                keterangan="Faktor pengali margin untuk membentuk nilai nosional posisi (contoh: 10 berarti 10x). Dibulatkan hingga 2 desimal."
              />
              <input
                id="kripto-leverage"
                v-model="form.leverage"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="10"
                @blur="touched.leverage = true"
                :class="kelasInput('leverage')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
              />
              <p v-if="harusTampilError('leverage')" class="text-[11px] text-[#EF4444] mt-1">
                {{ errorPerField.leverage }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Mode Margin (Opsional)"
                for-id="kripto-mode-margin"
                keterangan="Pilih Isolated bila risiko dibatasi pada margin posisi, atau Cross bila memakai seluruh saldo akun Futures."
              />
              <select
                id="kripto-mode-margin"
                v-model="form.mode_margin"
                class="w-full mt-1 bg-[#172033] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
              >
                <option v-for="opsi in OPSI_MODE_MARGIN" :key="opsi.nilai || 'kosong'" :value="opsi.nilai">
                  {{ opsi.label }}
                </option>
              </select>
            </div>

            <div>
              <FieldLabel
                label="Harga Likuidasi (Opsional)"
                for-id="kripto-likuidasi"
                keterangan="Estimasi harga likuidasi dari exchange. Tetap boleh diisi dan diedit sebagai catatan saat posisi masih Open."
              />
              <input
                id="kripto-likuidasi"
                v-model="form.harga_likuidasi"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="45500"
                @blur="touched.harga_likuidasi = true"
                :class="kelasInput('harga_likuidasi')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
              />
              <p v-if="harusTampilError('harga_likuidasi')" class="text-[11px] text-[#EF4444] mt-1">
                {{ errorPerField.harga_likuidasi }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Funding Fee (Opsional, USD)"
                for-id="kripto-funding"
                keterangan="Isi negatif bila membayar funding (mengurangi PnL) dan positif bila menerima funding (menambah PnL). Dapat dicatat saat Open dan baru memengaruhi PnL bersih ketika status Closed."
              />
              <input
                id="kripto-funding"
                v-model="form.funding_fee"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="0"
                @blur="touched.funding_fee = true"
                :class="kelasInput('funding_fee')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
              />
              <p v-if="harusTampilError('funding_fee')" class="text-[11px] text-[#EF4444] mt-1">
                {{ errorPerField.funding_fee }}
              </p>
              <p v-else-if="!isStatusClosed" class="text-[10px] text-[#94A3B8] mt-1">
                Dicatat sebagai posisi berjalan
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- Seksi 3: Manajemen Risiko, Tarif Exchange, dan Override -->
      <div class="space-y-4">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Manajemen Risiko & Biaya Exchange
        </h3>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <FieldLabel
              :label="`Stop Loss (${labelMataUang})`"
              for-id="kripto-sl"
              keterangan="Batas harga keluar untuk membatasi rugi. Trailing stop atau breakeven hanya menampilkan peringatan tanpa memblokir penyimpanan."
            />
            <input
              id="kripto-sl"
              v-model="form.stop_loss"
              type="number"
              step="any"
              inputmode="decimal"
              :placeholder="form.mata_uang === 'IDR' ? '950000000' : '49000'"
              @blur="touched.stop_loss = true"
              :class="kelasInput('stop_loss', 'red')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#EF4444] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('stop_loss')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.stop_loss }}
            </p>
          </div>

          <div>
            <FieldLabel
              :label="`Take Profit (${labelMataUang})`"
              for-id="kripto-tp"
              keterangan="Target harga keluar untuk merealisasikan keuntungan."
            />
            <input
              id="kripto-tp"
              v-model="form.take_profit"
              type="number"
              step="any"
              inputmode="decimal"
              :placeholder="form.mata_uang === 'IDR' ? '1100000000' : '52000'"
              @blur="touched.take_profit = true"
              :class="kelasInput('take_profit', 'green')"
              class="w-full mt-1 bg-[#0B1120] border rounded-lg px-3 py-2 text-sm text-[#22C55E] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
            />
            <p v-if="harusTampilError('take_profit')" class="text-[11px] text-[#EF4444] mt-1">
              {{ errorPerField.take_profit }}
            </p>
          </div>
        </div>

        <div class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-4 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-xs font-semibold text-[#F8FAFC]">Tarif Exchange Diterapkan</span>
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
              Terapkan Tarif Exchange Saat Ini
            </button>
          </div>

          <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
            <div>
              <dt class="text-[#94A3B8]">Fee Entry Rate</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">{{ tarifAktif.fee_entry_rate }}%</dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Fee Exit Rate</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">{{ tarifAktif.fee_exit_rate }}%</dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Pajak Jual</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">{{ tarifAktif.pajak_jual_persen }}%</dd>
            </div>
            <div>
              <dt class="text-[#94A3B8]">Fee Minimum</dt>
              <dd class="font-mono text-[#F8FAFC] mt-0.5">
                {{ formatMataUang(tarifAktif.fee_min, form.mata_uang) }}
              </dd>
            </div>
          </dl>

          <p class="text-[11px] text-[#94A3B8] leading-relaxed">
            Catat hanya biaya yang benar-benar memotong dompet exchange: untuk exchange lokal all-in isi tarif gabungan dengan pajak jual 0%; untuk exchange global (maker/taker) isi tarif eksekusi saja dengan pajak jual 0% lalu gunakan override bila ada diskon token atau perbedaan pembulatan, sementara estimasi pajak pribadi dicatat terpisah agar saldo Kas Tersedia tetap akurat.
          </p>

          <p v-if="sumberTarif === 'snapshot'" class="text-[11px] text-[#F59E0B]/90">
            Menggunakan snapshot tarif historis tersimpan. Kolom fee_min dan pajak_jual_persen tidak tersimpan di Transaksi_Kripto sehingga dianggap 0 apabila dihitung ulang.
          </p>
          <p v-else-if="sumberTarif === 'manual' && form.broker.trim()" class="text-[11px] text-[#94A3B8]">
            Exchange ini belum memiliki konfigurasi aktif untuk {{ form.tipe_produk }} {{ form.mata_uang }}. Tarif otomatis dianggap 0%; isi override manual di bawah bila diperlukan.
          </p>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#1E293B]">
            <div>
              <FieldLabel
                :label="`Override Fee Entry (${form.mata_uang})`"
                for-id="kripto-fee-entry-override"
                keterangan="Opsional. Kosongkan untuk hitung otomatis. Isi 0 untuk transaksi bebas fee. Pada Spot, fee entry tetap bersifat Net-from-Modal."
              />
              <input
                id="kripto-fee-entry-override"
                v-model="form.fee_entry_override"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="Otomatis dari tarif"
                @blur="touched.fee_entry_override = true"
                :class="kelasInput('fee_entry_override')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
              />
              <div class="flex flex-wrap items-center justify-between gap-1 mt-1">
                <span v-if="harusTampilError('fee_entry_override')" class="text-[11px] text-[#EF4444]">
                  {{ errorPerField.fee_entry_override }}
                </span>
                <span
                  v-else-if="feeEntryOverrideDariLama && !isKosong(form.fee_entry_override)"
                  class="text-[11px] text-[#F59E0B]"
                >
                  Fee tersimpan dipertahankan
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
                  Reset
                </button>
              </div>
              <p v-if="peringatanOverrideEntry" class="text-[11px] text-[#F59E0B] mt-1">
                {{ peringatanOverrideEntry }}
              </p>
            </div>

            <div>
              <FieldLabel
                :label="`Override Fee Exit (${form.mata_uang})`"
                for-id="kripto-fee-exit-override"
                keterangan="Opsional untuk status Closed. Kosongkan untuk menghitung otomatis dari tarif exit (ditambah pajak jual bila ada)."
              />
              <input
                id="kripto-fee-exit-override"
                v-model="form.fee_exit_override"
                type="number"
                step="any"
                inputmode="decimal"
                :disabled="!isStatusClosed"
                :placeholder="isStatusClosed ? 'Otomatis dari tarif' : 'Non-aktif (Open)'"
                @blur="touched.fee_exit_override = true"
                :class="kelasInput('fee_exit_override')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <div class="flex flex-wrap items-center justify-between gap-1 mt-1">
                <span v-if="harusTampilError('fee_exit_override')" class="text-[11px] text-[#EF4444]">
                  {{ errorPerField.fee_exit_override }}
                </span>
                <span
                  v-else-if="isStatusClosed && feeExitOverrideDariLama && !isKosong(form.fee_exit_override)"
                  class="text-[11px] text-[#F59E0B]"
                >
                  Fee tersimpan dipertahankan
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
                  Reset
                </button>
              </div>
              <p v-if="peringatanOverrideExit" class="text-[11px] text-[#F59E0B] mt-1">
                {{ peringatanOverrideExit }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Override Jumlah Koin"
                for-id="kripto-koin-override"
                keterangan="Opsional bila jumlah koin aktual di bukti transaksi exchange berbeda tipis dari hasil bagi otomatis. Maksimal 8 desimal."
              />
              <input
                id="kripto-koin-override"
                v-model="form.jumlah_koin_override"
                type="number"
                step="any"
                inputmode="decimal"
                placeholder="Otomatis dari modal"
                @blur="touched.jumlah_koin_override = true"
                :class="kelasInput('jumlah_koin_override')"
                class="w-full mt-1 bg-[#172033] border rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 font-mono tabular-nums focus:outline-none focus:ring-1 transition"
              />
              <div class="flex flex-wrap items-center justify-between gap-1 mt-1">
                <span v-if="harusTampilError('jumlah_koin_override')" class="text-[11px] text-[#EF4444]">
                  {{ errorPerField.jumlah_koin_override }}
                </span>
                <span
                  v-else-if="jumlahKoinOverrideDariLama && !isKosong(form.jumlah_koin_override)"
                  class="text-[11px] text-[#F59E0B]"
                >
                  Koin tersimpan dipertahankan
                </span>
                <span v-else class="text-[11px] text-[#94A3B8]">
                  {{ isKosong(form.jumlah_koin_override) ? 'Mode otomatis' : 'Override aktif' }}
                </span>
                <button
                  v-if="!isKosong(form.jumlah_koin_override)"
                  type="button"
                  @click="resetOverrideJumlahKoin"
                  class="text-[11px] text-[#06B6D4] hover:underline"
                >
                  Reset
                </button>
              </div>
              <p v-if="peringatanOverrideKoin" class="text-[11px] text-[#F59E0B] mt-1">
                {{ peringatanOverrideKoin }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- Seksi 4: Preview Kalkulasi Real-Time -->
      <div class="bg-[#0B1120] p-4 rounded-lg border border-[#1E293B] space-y-4">
        <div
          v-if="previewKalkulasi.error"
          class="p-3 bg-[#EF4444]/10 border border-[#EF4444]/25 rounded-lg text-xs text-[#EF4444]"
        >
          {{ previewKalkulasi.error }}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Jumlah Koin"
              keterangan="Kuantitas koin aktual setelah pembulatan 8 desimal yang dipakai untuk menghitung PnL dan disimpan ke Sheet."
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#F8FAFC] mt-1 break-all">
              {{ previewKalkulasi.hasil ? formatJumlahKoin(previewKalkulasi.hasil.jumlah_koin) : '-' }}
            </p>
          </div>

          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              :label="isSpot ? 'Nilai Aset Bersih' : 'Nilai Nosional'"
              :keterangan="
                isSpot
                  ? 'Modal dikurangi fee entry inklusif (Net-from-Modal).'
                  : 'Ukuran posisi aktual (jumlah koin dikali harga entry) yang menjadi dasar perhitungan fee Futures.'
              "
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#F8FAFC] mt-1">
              {{
                previewKalkulasi.hasil
                  ? formatMataUang(previewKalkulasi.hasil.nilai_aset_bersih_entry, form.mata_uang)
                  : '-'
              }}
            </p>
          </div>

          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Fee Entry"
              :keterangan="
                isSpot
                  ? 'Biaya beli inklusif yang sudah termasuk dalam angka Modal Transaksi.'
                  : 'Biaya pembukaan posisi Futures dari nilai nosional.'
              "
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#F59E0B] mt-1">
              {{
                previewKalkulasi.hasil
                  ? formatMataUang(previewKalkulasi.hasil.fee_entry, form.mata_uang)
                  : '-'
              }}
            </p>
          </div>

          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Fee Exit"
              keterangan="Biaya penutupan posisi (termasuk pajak jual bila disetel terpisah). Hanya dihitung saat status Closed."
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#F59E0B] mt-1">
              {{
                previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'
                  ? formatMataUang(previewKalkulasi.hasil.fee_exit, form.mata_uang)
                  : '-'
              }}
            </p>
          </div>

          <div class="bg-[#172033] border border-[#1E293B] rounded-lg p-3">
            <FieldLabel
              label="Risk to Reward Ratio"
              keterangan="Perbandingan potensi imbal hasil terhadap risiko. Bernilai 0 untuk skenario trailing stop, breakeven, atau target terbalik."
            />
            <p class="font-mono font-bold text-sm tabular-nums text-[#06B6D4] mt-1">
              {{ previewKalkulasi.hasil ? `1 : ${previewKalkulasi.hasil.risk_reward_ratio}` : '-' }}
            </p>
          </div>
        </div>

        <!-- Ringkasan Estimasi Profit / Loss Bersih, Persen Harga, dan ROE -->
        <div
          class="px-4 py-3 bg-[#172033] border rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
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
              <template v-if="!isStatusClosed">
                Posisi Open belum merealisasikan Profit/Loss hingga ditutup
              </template>
              <template v-else-if="isSpot">
                (Jumlah koin x harga exit) dikurangi fee exit dan modal transaksi
              </template>
              <template v-else>
                Selisih harga dikali jumlah koin dikurangi fee entry dan exit ditambah funding fee
                ({{ formatMataUang(previewKalkulasi.hasil ? previewKalkulasi.hasil.funding_fee : 0, 'USD') }})
              </template>
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2 font-mono tabular-nums">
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
                  ? formatMataUang(previewKalkulasi.hasil.profit_loss_nominal, form.mata_uang)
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
              {{ isSpot ? '' : 'Harga ' }}{{ previewKalkulasi.hasil.profit_loss_persen > 0 ? '+' : '' }}{{ previewKalkulasi.hasil.profit_loss_persen.toFixed(2) }}%
            </span>

            <span
              v-if="
                !isSpot &&
                previewKalkulasi.hasil &&
                previewKalkulasi.hasil.status === 'Closed' &&
                previewKalkulasi.hasil.roe_persen !== null
              "
              class="px-2 py-0.5 rounded text-xs font-semibold border"
              :class="
                previewKalkulasi.hasil.roe_persen >= 0
                  ? 'bg-[#06B6D4]/15 text-[#06B6D4] border-[#06B6D4]/30'
                  : 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/30'
              "
            >
              ROE {{ previewKalkulasi.hasil.roe_persen > 0 ? '+' : '' }}{{ previewKalkulasi.hasil.roe_persen.toFixed(2) }}%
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
          for-id="kripto-catatan"
          keterangan="Dokumentasikan alasan masuk posisi, konteks sentimen atau likuiditas pasar, serta evaluasi eksekusi."
        />
        <textarea
          id="kripto-catatan"
          v-model="form.catatan"
          rows="3"
          placeholder="Setup entry, kondisi market, alasan penutupan, atau catatan evaluasi..."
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
          :disabled="kriptoStore.sedangMenyimpan"
          class="px-6 py-2.5 bg-[#6366F1] hover:bg-[#6366F1]/90 text-white font-semibold rounded-lg text-sm transition shadow-lg shadow-[#6366F1]/20 disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none flex items-center justify-center gap-2"
        >
          <span
            v-if="kriptoStore.sedangMenyimpan"
            class="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"
          ></span>
          <span>
            {{
              kriptoStore.sedangMenyimpan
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