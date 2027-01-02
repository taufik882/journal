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

// State visual lokal untuk melipat bagian override fee dan jumlah koin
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

/**
 * Memformat angka input mentah ke format lokal Indonesia (titik ribuan,
 * koma desimal) khusus untuk baris pratinjau tanpa mengubah nilai v-model.
 * Memakai string Decimal agar presisi hingga 8 desimal tidak terdistorsi.
 */
function formatPratinjauInputId(nilai, maxDesimal, minDesimal = 0, satuan = '', opsi = {}) {
  if (isKosong(nilai)) {
    return ''
  }

  let dec
  try {
    dec = keDecimal(nilai, 'Angka')
  } catch {
    return ''
  }

  const desimalMentah = String(nilai).trim().match(/\.(\d+)/)?.[1]?.length ?? 0
  const desimalPresisi = Math.max(dec.decimalPlaces(), desimalMentah)
  const terbulatkan = dec.toDecimalPlaces(maxDesimal, Decimal.ROUND_HALF_UP)
  const dibulatkan = dec.decimalPlaces() > maxDesimal
  const desimalTampil = Math.min(maxDesimal, Math.max(minDesimal, desimalPresisi))

  const bagianTeks = terbulatkan.abs().toFixed(desimalTampil)
  const [bagianBulat, bagianPecahan = ''] = bagianTeks.split('.')
  const bulatFormat = bagianBulat.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

  let tanda = ''
  if (terbulatkan.isNegative() && !terbulatkan.isZero()) {
    tanda = '-'
  } else if (opsi.tampilkanPlus && terbulatkan.gt(0)) {
    tanda = '+'
  }

  const angkaFormat = bagianPecahan.length > 0 ? `${bulatFormat},${bagianPecahan}` : bulatFormat
  const teksSatuan = satuan ? (satuan === 'x' ? 'x' : ` ${satuan}`) : ''
  const catatanBulat = dibulatkan ? ` (dibulatkan ${maxDesimal} desimal)` : ''

  return `${tanda}${angkaFormat}${teksSatuan}${catatanBulat}`
}

function formatMataUangBertanda(nilai, mataUang) {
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
const minDesimalHarga = computed(() => (form.value.mata_uang === 'IDR' ? 0 : DECIMAL_PLACES.usd))
const labelMataUang = computed(() => (form.value.mata_uang === 'IDR' ? 'IDR' : 'USD / USDT'))
const kodeSatuanPendek = computed(() => (form.value.mata_uang === 'IDR' ? 'IDR' : 'USD'))
const adaQueryEdit = computed(() => normalisasiQueryParam(route.query.edit).length > 0)

const configAktifBrokerSaatIni = computed(() =>
  cariConfigKripto(form.value.broker, form.value.tipe_produk, form.value.mata_uang, false)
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
    if (tx.tipe_produk !== form.value.tipe_produk || tx.mata_uang !== form.value.mata_uang) {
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
  overrideTerbuka.value = false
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
  // Otomatis membuka panel lanjutan saat transaksi lama menyimpan nilai override
  overrideTerbuka.value =
    feeEntryOverrideDariLama.value ||
    feeExitOverrideDariLama.value ||
    jumlahKoinOverrideDariLama.value

  acuanEditLama.value = {
    modal_margin: modalStr,
    leverage: leverageStr,
    harga_entry: entryStr,
    harga_exit: exitStr,
    fee_entry: feeEntryStr,
    jumlah_koin: koinStr,
  }

  const punyaSnapshot =
    !isKosong(tx.fee_entry_rate_snapshot) || !isKosong(tx.fee_exit_rate_snapshot)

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
  if (isKosong(nilai)) return '-'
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
  if (isKosong(nilai)) return '-'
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
  if (!isModeEdit.value || !feeEntryOverrideDariLama.value || isKosong(form.value.fee_entry_override)) {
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
  if (!isModeEdit.value || !jumlahKoinOverrideDariLama.value || isKosong(form.value.jumlah_koin_override)) {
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
    hasil.leverage = validasiPositifSetelahBulat(form.value.leverage, 2, 'Leverage')
  }

  hasil.harga_entry = validasiPositifSetelahBulat(form.value.harga_entry, DECIMAL_PLACES.kripto, 'Harga entry')
  hasil.stop_loss = validasiPositifSetelahBulat(form.value.stop_loss, DECIMAL_PLACES.kripto, 'Stop loss')
  hasil.take_profit = validasiPositifSetelahBulat(form.value.take_profit, DECIMAL_PLACES.kripto, 'Take profit')

  if (isStatusClosed.value) {
    hasil.harga_exit = validasiPositifSetelahBulat(form.value.harga_exit, DECIMAL_PLACES.kripto, 'Harga exit')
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

  hasil.fee_entry_override = validasiOverrideFee(form.value.fee_entry_override, 'Override fee entry')

  if (
    isSpot.value &&
    !hasil.fee_entry_override &&
    !hasil.modal_margin &&
    !isKosong(form.value.fee_entry_override)
  ) {
    const feeBulat = formatKeAngka(keDecimal(form.value.fee_entry_override, 'Fee entry'), desimalNominal.value)
    const modalBulat = formatKeAngka(keDecimal(form.value.modal_margin, 'Modal'), desimalNominal.value)
    if (new Decimal(feeBulat).gte(new Decimal(modalBulat))) {
      hasil.fee_entry_override = 'Fee entry tidak boleh sama dengan atau melebihi modal.'
    }
  }

  if (isStatusClosed.value) {
    hasil.fee_exit_override = validasiOverrideFee(form.value.fee_exit_override, 'Override fee exit')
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

const jumlahOverrideAktif = computed(() => {
  let hitung = 0
  if (!isKosong(form.value.fee_entry_override)) hitung += 1
  if (isStatusClosed.value && !isKosong(form.value.fee_exit_override)) hitung += 1
  if (!isKosong(form.value.jumlah_koin_override)) hitung += 1
  return hitung
})

const adaPeringatanOverride = computed(() =>
  Boolean(
    peringatanOverrideEntry.value ||
    peringatanOverrideExit.value ||
    peringatanOverrideKoin.value
  )
)

const adaErrorOverride = computed(() =>
  Boolean(
    errorPerField.value.fee_entry_override ||
    errorPerField.value.fee_exit_override ||
    errorPerField.value.jumlah_koin_override
  )
)

function harusTampilError(namaField) {
  return Boolean((touched.value[namaField] || pernahSubmit.value) && errorPerField.value[namaField])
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
    return { hasil: null, peringatan: [], error: '' }
  }

  try {
    // Pra-pembulatan disamakan dengan bangunPayloadKripto agar pratinjau identik dengan nilai tersimpan
    const modalBulat = formatKeAngka(keDecimal(form.value.modal_margin, 'Modal atau margin'), desimalNominal.value)
    const leverageBulat = isSpot.value ? 1 : formatKeAngka(keDecimal(form.value.leverage, 'Leverage'), 2)
    const entryBulat = formatKeAngka(keDecimal(form.value.harga_entry, 'Harga entry'), DECIMAL_PLACES.kripto)
    const slBulat = formatKeAngka(keDecimal(form.value.stop_loss, 'Stop loss'), DECIMAL_PLACES.kripto)
    const tpBulat = formatKeAngka(keDecimal(form.value.take_profit, 'Take profit'), DECIMAL_PLACES.kripto)
    const exitBulat = isStatusClosed.value
      ? formatKeAngka(keDecimal(form.value.harga_exit, 'Harga exit'), DECIMAL_PLACES.kripto)
      : null
    const liqBulat = !isSpot.value && !isKosong(form.value.harga_likuidasi)
      ? formatKeAngka(keDecimal(form.value.harga_likuidasi, 'Harga likuidasi'), DECIMAL_PLACES.kripto)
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
  if (sumberTarif.value === 'snapshot') return 'Snapshot tersimpan'
  if (sumberTarif.value === 'config') return 'Konfigurasi aktif'
  return 'Manual / 0%'
})

const kelasBadgeSumberTarif = computed(() => {
  if (sumberTarif.value === 'snapshot') return 'bg-warning-soft text-warning border-warning/30'
  if (sumberTarif.value === 'config') return 'bg-profit-soft text-profit border-profit/30'
  return 'bg-surface-subtle text-text-muted border-border'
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
    if (adaErrorOverride.value) {
      overrideTerbuka.value = true
    }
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
    harga_likuidasi: isSpot.value || isKosong(form.value.harga_likuidasi) ? null : form.value.harga_likuidasi,
    funding_fee: isSpot.value || isKosong(form.value.funding_fee) ? 0 : form.value.funding_fee,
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
  <main class="max-w-[1360px] mx-auto px-4 lg:px-6 py-6 space-y-6 text-text">
    <!-- Header halaman -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-4">
      <div class="space-y-1 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
            {{ isModeEdit ? 'Edit / Tutup Transaksi Kripto' : 'Input Transaksi Kripto' }}
          </h1>
          <span
            v-if="isModeEdit"
            class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-warning-soft text-warning border border-warning/30"
          >
            Mode Edit
          </span>
        </div>
        <p class="text-[0.8125rem] text-text-muted">
          Spot Net-from-Modal (IDR atau USD/USDT) dan Futures USD berbasis margin serta ROE.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <span class="px-2 py-1 text-[11px] font-mono font-semibold rounded-badge bg-surface-subtle text-text-muted border border-border">
          {{ isSpot ? `Spot ${form.mata_uang}` : 'Futures USD' }}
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

    <!-- Error pemuatan Transaksi_Kripto -->
    <div
      v-if="errorMuatTransaksi"
      role="alert"
      class="ledger-banner ledger-banner-error flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5 min-w-0">
        <p class="font-semibold">Gagal memuat Transaksi_Kripto</p>
        <p>{{ errorMuatTransaksi }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatAwal"
        @click="muatDataAwal"
        class="ledger-btn ledger-btn-secondary shrink-0"
      >
        Coba Lagi
      </button>
    </div>

    <!-- Peringatan pemuatan Konfigurasi_Fee (non-pemblokir) -->
    <div
      v-if="errorMuatConfig"
      role="status"
      class="ledger-banner ledger-banner-warning flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5 min-w-0">
        <p class="font-semibold">Konfigurasi_Fee belum dapat dimuat</p>
        <p>
          Daftar exchange aktif dan tarif otomatis sementara tidak tersedia ({{ errorMuatConfig }}). Anda tetap dapat mengisi exchange secara manual dan memakai override fee.
        </p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuatAwal"
        @click="muatDataAwal"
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
        <RouterLink :to="{ name: 'kripto-dashboard' }" class="ledger-btn ledger-btn-ghost">
          Lihat Dashboard
        </RouterLink>
        <button
          type="button"
          :disabled="sedangMemuatAwal"
          @click="muatDataAwal"
          class="ledger-btn ledger-btn-secondary"
        >
          Muat Ulang Data
        </button>
      </div>
    </div>

    <!-- Kerangka muat awal statis saat membuka ID edit dari URL -->
    <div
      v-if="sedangMemuatAwal && adaQueryEdit && !berhasilMuatTransaksi"
      role="status"
      aria-label="Memuat form transaksi Kripto"
      class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] gap-6"
    >
      <div class="ledger-panel p-5 space-y-5">
        <div class="h-4 w-48 rounded-badge bg-surface-subtle"></div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div v-for="n in 3" :key="`sk-t-${n}`" class="h-9 rounded-control bg-surface-subtle"></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div v-for="n in 4" :key="`sk-f-${n}`" class="h-9 rounded-control bg-row-zebra"></div>
        </div>
      </div>
      <div class="ledger-panel p-5 space-y-3">
        <div class="h-3 w-36 rounded-badge bg-surface-subtle"></div>
        <div class="h-7 w-44 rounded-badge bg-surface-subtle"></div>
        <div v-for="n in 4" :key="`sk-s-${n}`" class="h-6 rounded-badge bg-row-zebra"></div>
      </div>
    </div>

    <!-- Error edit tidak ditemukan atau data korup -->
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

    <div
      v-else-if="adaQueryEdit && !berhasilMuatTransaksi && !sedangMemuatAwal"
      role="alert"
      class="ledger-panel p-6 space-y-4 max-w-xl"
    >
      <p class="text-[0.8125rem] font-semibold text-text">
        Transaksi belum dapat dibuka karena data server gagal dimuat.
      </p>
      <div class="flex flex-wrap gap-2">
        <button type="button" @click="muatDataAwal" class="ledger-btn ledger-btn-primary">
          Coba Muat Ulang
        </button>
        <button type="button" @click="batalEdit" class="ledger-btn ledger-btn-secondary">
          Input Transaksi Baru
        </button>
      </div>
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
        <div
          v-if="configFeeStore.peringatanConfig.length > 0"
          class="p-5"
        >
          <div role="status" class="ledger-banner ledger-banner-warning space-y-1">
            <p class="font-semibold">Catatan Konfigurasi Fee</p>
            <ul class="list-disc list-inside space-y-0.5 text-xs">
              <li v-for="(pesan, idx) in configFeeStore.peringatanConfig" :key="idx">{{ pesan }}</li>
            </ul>
          </div>
        </div>

        <!-- Seksi 1: Produk & Identitas Transaksi -->
        <section class="p-5 space-y-4" aria-labelledby="kripto-seksi-identitas">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="kripto-seksi-identitas" class="text-[0.9375rem] font-semibold text-text">
              Produk &amp; Identitas Transaksi
            </h2>
            <span v-if="isModeEdit" class="text-xs text-warning">
              Tipe produk dan mata uang dikunci selama mode Edit.
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel
                label="Tipe Produk"
                keterangan="Spot memakai model Net-from-Modal (khusus Long, leverage 1x). Futures memakai margin USD dengan leverage serta dukungan Long atau Short."
              />
              <div
                role="group"
                aria-label="Pilih tipe produk"
                class="grid grid-cols-2 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  type="button"
                  :disabled="isModeEdit"
                  :aria-pressed="isSpot ? 'true' : 'false'"
                  @click="gantiTipeProduk('Spot')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  :class="isSpot ? 'bg-accent text-surface font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Spot
                </button>
                <button
                  type="button"
                  :disabled="isModeEdit"
                  :aria-pressed="!isSpot ? 'true' : 'false'"
                  @click="gantiTipeProduk('Futures')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  :class="!isSpot ? 'bg-accent text-surface font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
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
                role="group"
                aria-label="Pilih mata uang akun"
                class="grid grid-cols-2 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  type="button"
                  :disabled="isModeEdit"
                  :aria-pressed="form.mata_uang === 'IDR' ? 'true' : 'false'"
                  @click="gantiMataUang('IDR')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  :class="form.mata_uang === 'IDR' ? 'bg-accent text-surface font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  IDR
                </button>
                <button
                  type="button"
                  :disabled="isModeEdit"
                  :aria-pressed="form.mata_uang === 'USD' ? 'true' : 'false'"
                  @click="gantiMataUang('USD')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  :class="form.mata_uang === 'USD' ? 'bg-accent text-surface font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  USD / USDT
                </button>
              </div>
              <div
                v-else
                class="min-h-[2.25rem] px-3 rounded-control bg-surface-subtle border border-border text-xs ledger-num text-text flex items-center justify-between"
              >
                <span>USD / USDT</span>
                <span class="text-[11px] font-sans text-text-muted">Terkunci</span>
              </div>
            </div>

            <div>
              <FieldLabel
                label="Arah Posisi"
                keterangan="Kripto Spot hanya mendukung arah Long. Kripto Futures mendukung posisi Long (beli) maupun Short (jual)."
              />
              <div
                v-if="isSpot"
                class="min-h-[2.25rem] px-3 rounded-control bg-surface-subtle border border-border text-xs text-text flex items-center justify-between"
              >
                <span class="font-semibold text-profit">Long</span>
                <span class="text-[11px] text-text-muted">Khusus Spot</span>
              </div>
              <div
                v-else
                role="group"
                aria-label="Pilih arah posisi"
                class="grid grid-cols-2 rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
              >
                <button
                  type="button"
                  :aria-pressed="form.arah === 'Long' ? 'true' : 'false'"
                  @click="gantiArah('Long')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.arah === 'Long' ? 'bg-profit-soft text-profit font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Long
                </button>
                <button
                  type="button"
                  :aria-pressed="form.arah === 'Short' ? 'true' : 'false'"
                  @click="gantiArah('Short')"
                  class="min-h-[2.25rem] text-xs transition-colors duration-150 cursor-pointer"
                  :class="form.arah === 'Short' ? 'bg-loss-soft text-loss font-semibold' : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'"
                >
                  Short
                </button>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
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
                label="Koin"
                for-id="kripto-koin"
                keterangan="Simbol aset kripto seperti BTC, ETH, SOL, atau pasangan koin yang ditransaksikan."
              />
              <input
                id="kripto-koin"
                v-model="form.koin"
                type="text"
                placeholder="BTC"
                :aria-invalid="harusTampilError('koin') ? 'true' : undefined"
                @blur="touched.koin = true"
                :class="['ledger-input font-mono uppercase font-semibold tracking-wide', kelasInput('koin')]"
              />
              <p v-if="harusTampilError('koin')" class="text-xs text-loss mt-1">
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
                :aria-invalid="harusTampilError('broker') ? 'true' : undefined"
                @change="handlePilihBroker"
                @blur="touched.broker = true"
                :class="['ledger-input', kelasInput('broker')]"
              >
                <option value="">Pilih exchange...</option>
                <option v-for="nama in opsiBrokerTersedia" :key="nama" :value="nama">
                  {{ nama }}
                </option>
                <option :value="OPSI_EXCHANGE_MANUAL">+ Exchange lainnya (input manual)</option>
              </select>
              <div v-else class="space-y-1">
                <input
                  id="kripto-broker"
                  v-model="form.broker"
                  type="text"
                  placeholder="Contoh: Triv / Indodax"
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
                  Pilih dari daftar exchange
                </button>
              </div>
              <p v-if="harusTampilError('broker')" class="text-xs text-loss mt-1">
                {{ errorPerField.broker }}
              </p>
            </div>

            <div>
              <FieldLabel
                label="Status Posisi"
                keterangan="Pilih Open bila posisi masih berjalan (harga exit belum diisi). Pilih Closed bila sudah direalisasikan."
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
        </section>

        <!-- Seksi 2: Modal, Harga Eksekusi, dan Parameter Futures -->
        <section class="p-5 space-y-4" aria-labelledby="kripto-seksi-harga">
          <h2 id="kripto-seksi-harga" class="text-[0.9375rem] font-semibold text-text">
            Modal &amp; Harga Eksekusi ({{ labelMataUang }})
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
              <div class="flex">
                <input
                  id="kripto-modal"
                  v-model="form.modal_margin"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  :placeholder="form.mata_uang === 'IDR' ? '1000000' : '100'"
                  :aria-invalid="harusTampilError('modal_margin') ? 'true' : undefined"
                  @blur="touched.modal_margin = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('modal_margin')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'modal_margin')"
                >
                  {{ kodeSatuanPendek }}
                </span>
              </div>
              <p v-if="harusTampilError('modal_margin')" class="text-xs text-loss mt-1">
                {{ errorPerField.modal_margin }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.modal_margin, desimalNominal, desimalNominal, kodeSatuanPendek)"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.modal_margin, desimalNominal, desimalNominal, kodeSatuanPendek) }}
              </p>
              <p v-else class="text-xs text-text-muted mt-1">
                {{ form.mata_uang === 'IDR' ? 'Dibulatkan 0 desimal (Rupiah penuh).' : 'Dibulatkan 2 desimal USD.' }}
              </p>
            </div>

            <div>
              <FieldLabel
                :label="`Harga Entry (${labelMataUang})`"
                for-id="kripto-entry"
                keterangan="Harga eksekusi masuk per 1 koin. Mendukung presisi hingga 8 desimal."
              />
              <div class="flex">
                <input
                  id="kripto-entry"
                  v-model="form.harga_entry"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  :placeholder="form.mata_uang === 'IDR' ? '1000000000' : '50000'"
                  :aria-invalid="harusTampilError('harga_entry') ? 'true' : undefined"
                  @blur="touched.harga_entry = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('harga_entry')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'harga_entry')"
                >
                  {{ kodeSatuanPendek }}
                </span>
              </div>
              <p v-if="harusTampilError('harga_entry')" class="text-xs text-loss mt-1">
                {{ errorPerField.harga_entry }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.harga_entry, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek)"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.harga_entry, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek) }}
              </p>
            </div>

            <div>
              <FieldLabel
                :label="`Harga Exit (${labelMataUang})`"
                for-id="kripto-exit"
                keterangan="Harga eksekusi penutupan posisi per 1 koin. Wajib diisi saat status Closed."
              />
              <div class="flex">
                <input
                  id="kripto-exit"
                  v-model="form.harga_exit"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  :disabled="!isStatusClosed"
                  :placeholder="isStatusClosed ? (form.mata_uang === 'IDR' ? '1100000000' : '52000') : 'Diisi saat ditutup'"
                  :aria-invalid="harusTampilError('harga_exit') ? 'true' : undefined"
                  @blur="touched.harga_exit = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('harga_exit')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(!isStatusClosed, 'harga_exit')"
                >
                  {{ kodeSatuanPendek }}
                </span>
              </div>
              <p v-if="harusTampilError('harga_exit')" class="text-xs text-loss mt-1">
                {{ errorPerField.harga_exit }}
              </p>
              <p
                v-else-if="isStatusClosed && formatPratinjauInputId(form.harga_exit, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek)"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.harga_exit, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek) }}
              </p>
            </div>
          </div>

          <!-- Parameter khusus Futures -->
          <div v-if="!isSpot" class="pt-4 border-t border-border/70 space-y-3">
            <p class="ledger-label">Parameter Futures (USD)</p>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel
                  label="Leverage"
                  for-id="kripto-leverage"
                  keterangan="Faktor pengali margin untuk membentuk nilai nosional posisi (contoh: 10 berarti 10x). Dibulatkan hingga 2 desimal."
                />
                <div class="flex">
                  <input
                    id="kripto-leverage"
                    v-model="form.leverage"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    placeholder="10"
                    :aria-invalid="harusTampilError('leverage') ? 'true' : undefined"
                    @blur="touched.leverage = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('leverage')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(false, 'leverage')"
                  >
                    x
                  </span>
                </div>
                <p v-if="harusTampilError('leverage')" class="text-xs text-loss mt-1">
                  {{ errorPerField.leverage }}
                </p>
                <p
                  v-else-if="formatPratinjauInputId(form.leverage, 2, 0, 'x')"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.leverage, 2, 0, 'x') }}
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
                  class="ledger-input"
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
                <div class="flex">
                  <input
                    id="kripto-likuidasi"
                    v-model="form.harga_likuidasi"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    placeholder="45500"
                    :aria-invalid="harusTampilError('harga_likuidasi') ? 'true' : undefined"
                    @blur="touched.harga_likuidasi = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('harga_likuidasi')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(false, 'harga_likuidasi')"
                  >
                    USD
                  </span>
                </div>
                <p v-if="harusTampilError('harga_likuidasi')" class="text-xs text-loss mt-1">
                  {{ errorPerField.harga_likuidasi }}
                </p>
                <p
                  v-else-if="formatPratinjauInputId(form.harga_likuidasi, DECIMAL_PLACES.kripto, DECIMAL_PLACES.usd, 'USD')"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.harga_likuidasi, DECIMAL_PLACES.kripto, DECIMAL_PLACES.usd, 'USD') }}
                </p>
              </div>

              <div>
                <FieldLabel
                  label="Funding Fee (Opsional)"
                  for-id="kripto-funding"
                  keterangan="Isi negatif bila membayar funding (mengurangi PnL) dan positif bila menerima funding (menambah PnL). Dapat dicatat saat Open dan baru memengaruhi PnL bersih ketika status Closed."
                />
                <div class="flex">
                  <input
                    id="kripto-funding"
                    v-model="form.funding_fee"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    placeholder="0"
                    :aria-invalid="harusTampilError('funding_fee') ? 'true' : undefined"
                    @blur="touched.funding_fee = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('funding_fee')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(false, 'funding_fee')"
                  >
                    USD
                  </span>
                </div>
                <p v-if="harusTampilError('funding_fee')" class="text-xs text-loss mt-1">
                  {{ errorPerField.funding_fee }}
                </p>
                <p
                  v-else-if="formatPratinjauInputId(form.funding_fee, DECIMAL_PLACES.usd, DECIMAL_PLACES.usd, 'USD', { tampilkanPlus: true })"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.funding_fee, DECIMAL_PLACES.usd, DECIMAL_PLACES.usd, 'USD', { tampilkanPlus: true }) }}
                </p>
                <p v-else-if="!isStatusClosed" class="text-xs text-text-muted mt-1">
                  Dicatat sebagai posisi berjalan (belum memengaruhi PnL).
                </p>
              </div>
            </div>
          </div>
        </section>

        <!-- Seksi 3: Manajemen Risiko, Tarif Exchange, dan Override Lipat -->
        <section class="p-5 space-y-4" aria-labelledby="kripto-seksi-risiko">
          <h2 id="kripto-seksi-risiko" class="text-[0.9375rem] font-semibold text-text">
            Manajemen Risiko &amp; Biaya Exchange
          </h2>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel
                :label="`Stop Loss (${labelMataUang})`"
                for-id="kripto-sl"
                keterangan="Batas harga keluar untuk membatasi rugi. Trailing stop atau breakeven hanya menampilkan peringatan tanpa memblokir penyimpanan."
              />
              <div class="flex">
                <input
                  id="kripto-sl"
                  v-model="form.stop_loss"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  :placeholder="form.mata_uang === 'IDR' ? '950000000' : '49000'"
                  :aria-invalid="harusTampilError('stop_loss') ? 'true' : undefined"
                  @blur="touched.stop_loss = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('stop_loss')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'stop_loss')"
                >
                  {{ kodeSatuanPendek }}
                </span>
              </div>
              <p v-if="harusTampilError('stop_loss')" class="text-xs text-loss mt-1">
                {{ errorPerField.stop_loss }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.stop_loss, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek)"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.stop_loss, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek) }}
              </p>
            </div>

            <div>
              <FieldLabel
                :label="`Take Profit (${labelMataUang})`"
                for-id="kripto-tp"
                keterangan="Target harga keluar untuk merealisasikan keuntungan."
              />
              <div class="flex">
                <input
                  id="kripto-tp"
                  v-model="form.take_profit"
                  type="number"
                  step="any"
                  inputmode="decimal"
                  :placeholder="form.mata_uang === 'IDR' ? '1100000000' : '52000'"
                  :aria-invalid="harusTampilError('take_profit') ? 'true' : undefined"
                  @blur="touched.take_profit = true"
                  :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('take_profit')]"
                />
                <span
                  class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                  :class="kelasBadgeUnit(false, 'take_profit')"
                >
                  {{ kodeSatuanPendek }}
                </span>
              </div>
              <p v-if="harusTampilError('take_profit')" class="text-xs text-loss mt-1">
                {{ errorPerField.take_profit }}
              </p>
              <p
                v-else-if="formatPratinjauInputId(form.take_profit, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek)"
                class="text-xs ledger-num text-text mt-1"
              >
                <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.take_profit, DECIMAL_PLACES.kripto, minDesimalHarga, kodeSatuanPendek) }}
              </p>
            </div>
          </div>

          <!-- Pita tarif exchange yang diterapkan (datar tanpa kotak bersarang) -->
          <div class="-mx-5 px-5 py-3.5 bg-row-zebra border-y border-border/80 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-semibold text-text">Tarif Exchange Diterapkan</span>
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
                Terapkan Tarif Exchange Saat Ini
              </button>
            </div>

            <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <dt class="ledger-label">Fee Entry</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">{{ tarifAktif.fee_entry_rate }}%</dd>
              </div>
              <div>
                <dt class="ledger-label">Fee Exit</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">{{ tarifAktif.fee_exit_rate }}%</dd>
              </div>
              <div>
                <dt class="ledger-label">Pajak Jual</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">{{ tarifAktif.pajak_jual_persen }}%</dd>
              </div>
              <div>
                <dt class="ledger-label">Fee Minimum</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatMataUang(tarifAktif.fee_min, form.mata_uang) }}
                </dd>
              </div>
            </dl>

            <p class="text-xs text-text-muted leading-relaxed">
              Catat hanya biaya yang memotong dompet exchange: untuk exchange lokal all-in isi tarif gabungan dengan pajak jual 0%; untuk exchange global (maker/taker) isi tarif eksekusi saja dengan pajak jual 0% lalu gunakan override bila ada diskon token atau selisih pembulatan, sementara estimasi pajak pribadi dicatat terpisah agar Kas Tersedia tetap akurat.
            </p>

            <p v-if="sumberTarif === 'snapshot'" class="text-xs text-warning">
              Menggunakan snapshot tarif historis. Kolom fee_min dan pajak_jual_persen tidak tersimpan di Transaksi_Kripto sehingga dianggap 0 bila dihitung ulang.
            </p>
            <p v-else-if="sumberTarif === 'manual' && form.broker.trim()" class="text-xs text-text-muted">
              Exchange ini belum memiliki konfigurasi aktif untuk {{ form.tipe_produk }} {{ form.mata_uang }}. Tarif otomatis dianggap 0%; buka panel override di bawah bila diperlukan.
            </p>
          </div>

          <!-- Tombol lipat untuk override fee dan parameter lanjutan -->
          <div class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                @click="overrideTerbuka = !overrideTerbuka"
                :aria-expanded="overrideTerbuka ? 'true' : 'false'"
                aria-controls="kripto-panel-override"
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
              id="kripto-panel-override"
              class="pt-3 border-t border-border/70 grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <div>
                <FieldLabel
                  :label="`Override Fee Entry (${form.mata_uang})`"
                  for-id="kripto-fee-entry-override"
                  keterangan="Opsional. Kosongkan untuk hitung otomatis. Isi 0 untuk transaksi bebas fee. Pada Spot, fee entry tetap bersifat Net-from-Modal."
                />
                <div class="flex">
                  <input
                    id="kripto-fee-entry-override"
                    v-model="form.fee_entry_override"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    placeholder="Otomatis dari tarif"
                    :aria-invalid="harusTampilError('fee_entry_override') ? 'true' : undefined"
                    @blur="touched.fee_entry_override = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('fee_entry_override')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(false, 'fee_entry_override')"
                  >
                    {{ kodeSatuanPendek }}
                  </span>
                </div>
                <p v-if="harusTampilError('fee_entry_override')" class="text-xs text-loss mt-1">
                  {{ errorPerField.fee_entry_override }}
                </p>
                <p
                  v-else-if="formatPratinjauInputId(form.fee_entry_override, desimalNominal, desimalNominal, kodeSatuanPendek)"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.fee_entry_override, desimalNominal, desimalNominal, kodeSatuanPendek) }}
                </p>
                <div class="flex flex-wrap items-center justify-between gap-1 mt-1 text-xs">
                  <span v-if="feeEntryOverrideDariLama && !isKosong(form.fee_entry_override)" class="text-warning">
                    Fee tersimpan dipertahankan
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
                    Reset
                  </button>
                </div>
                <p v-if="peringatanOverrideEntry" class="text-xs text-warning mt-1">
                  {{ peringatanOverrideEntry }}
                </p>
              </div>

              <div>
                <FieldLabel
                  :label="`Override Fee Exit (${form.mata_uang})`"
                  for-id="kripto-fee-exit-override"
                  keterangan="Opsional untuk status Closed. Kosongkan untuk menghitung otomatis dari tarif exit (ditambah pajak jual bila ada)."
                />
                <div class="flex">
                  <input
                    id="kripto-fee-exit-override"
                    v-model="form.fee_exit_override"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    :disabled="!isStatusClosed"
                    :placeholder="isStatusClosed ? 'Otomatis dari tarif' : 'Non-aktif (Open)'"
                    :aria-invalid="harusTampilError('fee_exit_override') ? 'true' : undefined"
                    @blur="touched.fee_exit_override = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('fee_exit_override')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(!isStatusClosed, 'fee_exit_override')"
                  >
                    {{ kodeSatuanPendek }}
                  </span>
                </div>
                <p v-if="harusTampilError('fee_exit_override')" class="text-xs text-loss mt-1">
                  {{ errorPerField.fee_exit_override }}
                </p>
                <p
                  v-else-if="isStatusClosed && formatPratinjauInputId(form.fee_exit_override, desimalNominal, desimalNominal, kodeSatuanPendek)"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.fee_exit_override, desimalNominal, desimalNominal, kodeSatuanPendek) }}
                </p>
                <div class="flex flex-wrap items-center justify-between gap-1 mt-1 text-xs">
                  <span
                    v-if="isStatusClosed && feeExitOverrideDariLama && !isKosong(form.fee_exit_override)"
                    class="text-warning"
                  >
                    Fee tersimpan dipertahankan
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
                    Reset
                  </button>
                </div>
                <p v-if="peringatanOverrideExit" class="text-xs text-warning mt-1">
                  {{ peringatanOverrideExit }}
                </p>
              </div>

              <div>
                <FieldLabel
                  label="Override Jumlah Koin"
                  for-id="kripto-koin-override"
                  keterangan="Opsional bila jumlah koin aktual di bukti transaksi exchange berbeda tipis dari hasil bagi otomatis. Maksimal 8 desimal."
                />
                <div class="flex">
                  <input
                    id="kripto-koin-override"
                    v-model="form.jumlah_koin_override"
                    type="number"
                    step="any"
                    inputmode="decimal"
                    placeholder="Otomatis dari modal"
                    :aria-invalid="harusTampilError('jumlah_koin_override') ? 'true' : undefined"
                    @blur="touched.jumlah_koin_override = true"
                    :class="['ledger-input ledger-num rounded-r-none flex-1 min-w-0 relative focus:z-10', kelasInput('jumlah_koin_override')]"
                  />
                  <span
                    class="inline-flex items-center px-2.5 border border-l-0 rounded-r-control text-[11px] font-mono font-semibold shrink-0"
                    :class="kelasBadgeUnit(false, 'jumlah_koin_override')"
                  >
                    koin
                  </span>
                </div>
                <p v-if="harusTampilError('jumlah_koin_override')" class="text-xs text-loss mt-1">
                  {{ errorPerField.jumlah_koin_override }}
                </p>
                <p
                  v-else-if="formatPratinjauInputId(form.jumlah_koin_override, DECIMAL_PLACES.kripto, 0, 'koin')"
                  class="text-xs ledger-num text-text mt-1"
                >
                  <span class="font-sans text-text-muted">Bacaan: </span>{{ formatPratinjauInputId(form.jumlah_koin_override, DECIMAL_PLACES.kripto, 0, 'koin') }}
                </p>
                <div class="flex flex-wrap items-center justify-between gap-1 mt-1 text-xs">
                  <span v-if="jumlahKoinOverrideDariLama && !isKosong(form.jumlah_koin_override)" class="text-warning">
                    Koin tersimpan dipertahankan
                  </span>
                  <span v-else class="text-text-muted">
                    {{ isKosong(form.jumlah_koin_override) ? 'Mode otomatis' : 'Override aktif' }}
                  </span>
                  <button
                    v-if="!isKosong(form.jumlah_koin_override)"
                    type="button"
                    @click="resetOverrideJumlahKoin"
                    class="font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
                <p v-if="peringatanOverrideKoin" class="text-xs text-warning mt-1">
                  {{ peringatanOverrideKoin }}
                </p>
              </div>
            </div>
          </div>
        </section>

        <!-- Seksi 4: Catatan Strategi -->
        <section class="p-5 space-y-1.5" aria-labelledby="kripto-seksi-catatan">
          <h2 id="kripto-seksi-catatan" class="sr-only">Catatan Strategi</h2>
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
            class="ledger-input resize-y"
          ></textarea>
        </section>
      </div>

      <!-- Kolom kanan: ringkasan kalkulasi real-time (sticky di desktop), banner status, dan tombol simpan -->
      <aside aria-label="Ringkasan kalkulasi dan simpan" class="space-y-4 lg:sticky lg:top-[7rem]">
        <div class="ledger-panel overflow-hidden">
          <div class="px-5 py-3 bg-surface-subtle/70 border-b border-border flex items-center justify-between gap-2">
            <h2 class="text-[0.8125rem] font-semibold text-text">Ringkasan Kalkulasi</h2>
            <span class="text-[11px] font-mono text-text-muted">{{ kodeSatuanPendek }}</span>
          </div>

          <div v-if="previewKalkulasi.error" class="p-4 border-b border-border">
            <div role="alert" class="ledger-banner ledger-banner-error">
              {{ previewKalkulasi.error }}
            </div>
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
                  ? formatMataUangBertanda(previewKalkulasi.hasil.profit_loss_nominal, form.mata_uang)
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
                {{ isSpot ? '' : 'Harga ' }}{{ formatPersenBertanda(previewKalkulasi.hasil.profit_loss_persen) }}
              </span>

              <span
                v-if="!isSpot && previewKalkulasi.hasil.roe_persen !== null"
                class="px-1.5 py-0.5 rounded-badge font-semibold border border-border bg-surface-subtle"
                :class="kelasWarnaNominal(previewKalkulasi.hasil.roe_persen)"
              >
                ROE {{ formatPersenBertanda(previewKalkulasi.hasil.roe_persen) }}
              </span>
            </div>

            <p class="text-xs text-text-muted leading-relaxed">
              <template v-if="!isStatusClosed">
                Posisi Open belum merealisasikan Profit/Loss hingga ditutup.
              </template>
              <template v-else-if="isSpot">
                (Jumlah koin x harga exit) dikurangi fee exit dan modal transaksi.
              </template>
              <template v-else>
                Selisih harga x jumlah koin dikurangi fee entry dan exit, ditambah funding fee.
              </template>
            </p>
          </div>

          <!-- Rincian angka hasil hitung -->
          <dl class="px-5 divide-y divide-border/70 text-[0.8125rem]">
            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Jumlah Koin"
                  keterangan="Kuantitas koin aktual setelah pembulatan 8 desimal yang dipakai menghitung PnL dan disimpan ke Sheet."
                />
              </dt>
              <dd class="ledger-num font-semibold text-text text-right break-all shrink-0 max-w-[55%]">
                {{ previewKalkulasi.hasil ? formatJumlahKoin(previewKalkulasi.hasil.jumlah_koin) : '-' }}
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  :label="isSpot ? 'Nilai Aset Bersih' : 'Nilai Nosional'"
                  :keterangan="
                    isSpot
                      ? 'Modal dikurangi fee entry inklusif (Net-from-Modal).'
                      : 'Ukuran posisi aktual (jumlah koin dikali harga entry) yang menjadi dasar perhitungan fee Futures.'
                  "
                />
              </dt>
              <dd class="ledger-num font-semibold text-text text-right shrink-0">
                {{
                  previewKalkulasi.hasil
                    ? formatMataUang(previewKalkulasi.hasil.nilai_aset_bersih_entry, form.mata_uang)
                    : '-'
                }}
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Fee Entry"
                  :keterangan="
                    isSpot
                      ? 'Biaya beli inklusif yang sudah termasuk dalam angka Modal Transaksi.'
                      : 'Biaya pembukaan posisi Futures dari nilai nosional.'
                  "
                />
              </dt>
              <dd class="ledger-num font-medium text-text text-right shrink-0">
                {{
                  previewKalkulasi.hasil
                    ? formatMataUang(previewKalkulasi.hasil.fee_entry, form.mata_uang)
                    : '-'
                }}
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="Fee Exit"
                  keterangan="Biaya penutupan posisi (termasuk pajak jual bila disetel terpisah). Hanya dihitung saat status Closed."
                />
              </dt>
              <dd class="ledger-num font-medium text-text text-right shrink-0">
                {{
                  previewKalkulasi.hasil && previewKalkulasi.hasil.status === 'Closed'
                    ? formatMataUang(previewKalkulasi.hasil.fee_exit, form.mata_uang)
                    : '-'
                }}
              </dd>
            </div>

            <div v-if="!isSpot" class="py-2.5 flex items-start justify-between gap-3">
              <dt class="text-xs font-semibold text-text-muted">Funding Fee</dt>
              <dd
                class="ledger-num font-medium text-right shrink-0"
                :class="previewKalkulasi.hasil ? kelasWarnaNominal(previewKalkulasi.hasil.funding_fee) : 'text-text-muted'"
              >
                {{
                  previewKalkulasi.hasil
                    ? formatMataUangBertanda(previewKalkulasi.hasil.funding_fee, 'USD')
                    : '-'
                }}
              </dd>
            </div>

            <div class="py-2.5 flex items-start justify-between gap-3">
              <dt class="flex-1 min-w-0">
                <FieldLabel
                  label="RRR"
                  keterangan="Perbandingan potensi imbal hasil terhadap risiko. Bernilai 0 untuk skenario trailing stop, breakeven, atau target terbalik."
                />
              </dt>
              <dd class="ledger-num font-semibold text-text text-right shrink-0">
                {{ previewKalkulasi.hasil ? `1 : ${previewKalkulasi.hasil.risk_reward_ratio}` : '-' }}
              </dd>
            </div>
          </dl>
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
            :to="{ name: 'kripto-dashboard' }"
            class="inline-block text-xs font-semibold underline hover:text-accent"
          >
            Lihat Dashboard
          </RouterLink>
        </div>

        <!-- Tombol aksi -->
        <div class="space-y-2">
          <button
            type="submit"
            :disabled="kriptoStore.sedangMenyimpan"
            class="ledger-btn ledger-btn-primary w-full min-h-[2.625rem]"
          >
            <span
              v-if="kriptoStore.sedangMenyimpan"
              class="animate-spin h-4 w-4 border-2 border-surface border-t-transparent rounded-full"
              aria-hidden="true"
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