<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import Decimal from 'decimal.js'
import { useConfigFeeStore } from '@/stores/configFeeStore'
import { useForexStore } from '@/stores/forexStore'
import { useModalBrokerStore } from '@/stores/modalBrokerStore'
import { formatTanggalTampilan } from '@/utils/dateHelper'
import { DECIMAL_PLACES, formatMataUang, keDecimal } from '@/utils/decimalHelper'

const BATAS_PERINGATAN_RINGKAS = 3

const forexStore = useForexStore()
const modalBrokerStore = useModalBrokerStore()
const configFeeStore = useConfigFeeStore()

const statusMuatTransaksi = ref('memuat')
const statusMuatModal = ref('memuat')
const statusMuatConfig = ref('memuat')
const errorTransaksi = ref('')
const errorModal = ref('')
const errorConfig = ref('')

const filterStatus = ref('Semua')
const filterArah = ref('Semua')
const filterBroker = ref('Semua')
const pencarianPair = ref('')
const peringatanTerbuka = ref(false)

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

function keDecimalAman(nilai) {
  if (isKosong(nilai)) {
    return null
  }
  try {
    const dec = keDecimal(nilai, 'Nilai')
    return dec.isFinite() ? dec : null
  } catch {
    return null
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
  if (isKosong(nilai)) {
    return ''
  }
  try {
    const dec = keDecimal(nilai, 'Persen').toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    if (dec.isZero()) {
      return '0.00%'
    }
    return `${dec.gt(0) ? '+' : ''}${dec.toFixed(2)}%`
  } catch {
    return ''
  }
}

function formatAngkaAman(nilai, maksDesimal = DECIMAL_PLACES.forex, fallback = '-') {
  if (isKosong(nilai)) {
    return fallback
  }
  try {
    const dec = new Decimal(nilai)
    if (!dec.isFinite()) {
      return fallback
    }
    const bulat = dec.toDecimalPlaces(maksDesimal, Decimal.ROUND_HALF_UP)
    if (bulat.isZero()) {
      return '0'
    }
    return bulat.toFixed().replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '')
  } catch {
    return fallback
  }
}

function formatTanggalAman(nilai) {
  if (isKosong(nilai)) {
    return '-'
  }
  try {
    return formatTanggalTampilan(nilai) || String(nilai).trim()
  } catch {
    return String(nilai).trim()
  }
}

function ambilArahAman(arah) {
  const bersih = String(arah ?? '').trim().toUpperCase()
  if (bersih === 'LONG' || bersih === 'SHORT') {
    return bersih
  }
  return bersih || '-'
}

function labelArahTampilan(arah) {
  const normal = ambilArahAman(arah)
  if (normal === 'LONG') return 'Long'
  if (normal === 'SHORT') return 'Short'
  return normal
}

function kelasBadgeArah(arah) {
  const normal = ambilArahAman(arah)
  if (normal === 'LONG') {
    return 'bg-profit-soft text-profit border border-profit/30'
  }
  if (normal === 'SHORT') {
    return 'bg-loss-soft text-loss border border-loss/30'
  }
  return 'bg-surface-subtle text-text-muted border border-border'
}

function ambilStatusAman(status) {
  const bersih = String(status ?? '').trim()
  return bersih || '-'
}

function kelasWarnaNominal(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null) {
    return 'text-text-muted'
  }
  if (angka.isZero()) {
    return 'text-text'
  }
  return angka.gt(0) ? 'text-profit' : 'text-loss'
}

function kelasWarnaSaldo(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null) {
    return 'text-text-muted'
  }
  return angka.lt(0) ? 'text-loss' : 'text-text'
}

function kelasWarnaSwap(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null || angka.isZero()) {
    return 'text-text-muted'
  }
  return angka.gt(0) ? 'text-profit' : 'text-loss'
}

// Mengecek ketersediaan bidang rincian arus kas dari objek ringkasan broker
function punyaRincianArusKas(item) {
  return (
    !isKosong(item?.saldoAwal) ||
    !isKosong(item?.totalDepositBersih) ||
    !isKosong(item?.totalWithdrawTotal) ||
    !isKosong(item?.totalBiayaAdmin) ||
    !isKosong(item?.totalProfitLossTerealisasi) ||
    !isKosong(item?.totalFeeEntryOpen)
  )
}

async function muatSemuaData() {
  statusMuatTransaksi.value = 'memuat'
  statusMuatModal.value = 'memuat'
  statusMuatConfig.value = 'memuat'
  errorTransaksi.value = ''
  errorModal.value = ''
  errorConfig.value = ''
  peringatanTerbuka.value = false

  const [hasilTx, hasilModal, hasilConfig] = await Promise.allSettled([
    forexStore.ambilDaftarTransaksi(),
    modalBrokerStore.ambilDaftarModal(),
    configFeeStore.ambilDaftarConfig(),
  ])

  if (hasilTx.status === 'fulfilled') {
    statusMuatTransaksi.value = 'sukses'
  } else {
    statusMuatTransaksi.value = 'gagal'
    errorTransaksi.value = hasilTx.reason?.message || 'Gagal memuat riwayat transaksi forex'
  }

  if (hasilModal.status === 'fulfilled') {
    statusMuatModal.value = 'sukses'
  } else {
    statusMuatModal.value = 'gagal'
    errorModal.value = hasilModal.reason?.message || 'Gagal memuat data modal broker'
  }

  if (hasilConfig.status === 'fulfilled') {
    statusMuatConfig.value = 'sukses'
  } else {
    statusMuatConfig.value = 'gagal'
    errorConfig.value = hasilConfig.reason?.message || 'Gagal memuat Konfigurasi_Fee'
  }
}

async function muatUlangModalSaja() {
  statusMuatModal.value = 'memuat'
  errorModal.value = ''
  try {
    await modalBrokerStore.ambilDaftarModal()
    statusMuatModal.value = 'sukses'
  } catch (error) {
    statusMuatModal.value = 'gagal'
    errorModal.value = error?.message || 'Gagal memuat ulang data modal broker'
  }
}

async function muatUlangConfigSaja() {
  statusMuatConfig.value = 'memuat'
  errorConfig.value = ''
  try {
    await configFeeStore.ambilDaftarConfig()
    statusMuatConfig.value = 'sukses'
  } catch (error) {
    statusMuatConfig.value = 'gagal'
    errorConfig.value = error?.message || 'Gagal memuat ulang Konfigurasi_Fee'
  }
}

onMounted(() => {
  muatSemuaData()
})

const sedangMemuatAwal = computed(
  () => statusMuatTransaksi.value === 'memuat' && !forexStore.sudahDimuat
)

const berhasilMuatConfig = computed(() => statusMuatConfig.value === 'sukses')

const hasilBrokerForex = computed(() => {
  if (statusMuatModal.value !== 'sukses') {
    return { daftarKelompok: [], peringatan: [] }
  }
  return modalBrokerStore.hitungSemuaRingkasanBroker({
    transaksiForex: forexStore.daftarTransaksi,
    daftarConfig: berhasilMuatConfig.value ? configFeeStore.daftarConfig : [],
    sertakanConfigKosong: berhasilMuatConfig.value,
  })
})

const breakdownBrokerForex = computed(() =>
  hasilBrokerForex.value.daftarKelompok.filter(
    (item) => item.instrumen === 'Forex' && item.mata_uang === 'USD'
  )
)

const semuaPeringatanIntegritas = computed(() => {
  const gabungan = [
    ...(berhasilMuatConfig.value ? configFeeStore.peringatanConfig : []),
    ...(statusMuatModal.value === 'sukses' ? hasilBrokerForex.value.peringatan : []),
    ...forexStore.peringatanData,
  ]
  return Array.from(new Set(gabungan))
})

const peringatanDitampilkan = computed(() => {
  if (
    peringatanTerbuka.value ||
    semuaPeringatanIntegritas.value.length <= BATAS_PERINGATAN_RINGKAS
  ) {
    return semuaPeringatanIntegritas.value
  }
  return semuaPeringatanIntegritas.value.slice(0, BATAS_PERINGATAN_RINGKAS)
})

const daftarBrokerFilter = computed(() => {
  const setNama = new Set()
  for (const tx of forexStore.daftarTransaksi) {
    const nama = String(tx?.broker ?? '').trim()
    if (nama) {
      setNama.add(nama)
    }
  }
  return Array.from(setNama).sort((a, b) => a.localeCompare(b, 'id'))
})

const transaksiTerfilter = computed(() => {
  const kataKunci = pencarianPair.value.trim().toUpperCase()
  return forexStore.daftarTransaksiTerurut.filter((tx) => {
    if (!tx || typeof tx !== 'object') {
      return false
    }
    if (filterStatus.value !== 'Semua' && ambilStatusAman(tx.status) !== filterStatus.value) {
      return false
    }
    if (filterArah.value !== 'Semua' && ambilArahAman(tx.arah) !== filterArah.value.toUpperCase()) {
      return false
    }
    if (filterBroker.value !== 'Semua' && String(tx.broker ?? '').trim() !== filterBroker.value) {
      return false
    }
    if (kataKunci && !String(tx.pair ?? '').toUpperCase().includes(kataKunci)) {
      return false
    }
    return true
  })
})

const adaFilterAktif = computed(
  () =>
    filterStatus.value !== 'Semua' ||
    filterArah.value !== 'Semua' ||
    filterBroker.value !== 'Semua' ||
    pencarianPair.value.trim().length > 0
)

function resetFilter() {
  filterStatus.value = 'Semua'
  filterArah.value = 'Semua'
  filterBroker.value = 'Semua'
  pencarianPair.value = ''
}

const ringkasan = computed(() => forexStore.ringkasanPerforma)

// Memisahkan kondisi nol sebagai Impas agar metrik netral tidak dilabeli Profit
const statusPnlRingkasan = computed(() => {
  const pnl = keDecimalAman(ringkasan.value?.totalProfitLoss)
  if (pnl === null || pnl.isZero()) {
    return {
      label: 'Impas',
      kelasBadge: 'bg-surface-subtle text-text-muted border border-border',
      kelasNilai: 'text-text',
    }
  }
  if (pnl.gt(0)) {
    return {
      label: 'Profit',
      kelasBadge: 'bg-profit-soft text-profit border border-profit/30',
      kelasNilai: 'text-profit',
    }
  }
  return {
    label: 'Loss',
    kelasBadge: 'bg-loss-soft text-loss border border-loss/30',
    kelasNilai: 'text-loss',
  }
})
</script>

<template>
  <main class="max-w-[1360px] mx-auto px-4 lg:px-6 py-6 space-y-6 text-text">
    <!-- Header halaman -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-4">
      <div class="space-y-1 min-w-0">
        <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
          Dashboard Analitik Forex
        </h1>
        <p class="text-[0.8125rem] text-text-muted">
          Ringkasan performa terealisasi (USD), agregasi saldo broker, dan riwayat posisi tanpa harga live.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <span class="px-2 py-1 text-[11px] font-mono font-semibold rounded-badge bg-surface-subtle text-text-muted border border-border">
          USD
        </span>
        <button
          type="button"
          :disabled="statusMuatTransaksi === 'memuat'"
          @click="muatSemuaData"
          class="ledger-btn ledger-btn-secondary"
        >
          <span
            v-if="statusMuatTransaksi === 'memuat'"
            class="animate-spin h-3.5 w-3.5 border-2 border-text-muted border-t-transparent rounded-full"
            aria-hidden="true"
          ></span>
          <span>{{ statusMuatTransaksi === 'memuat' ? 'Memuat...' : 'Muat Ulang' }}</span>
        </button>
        <RouterLink
          :to="{ name: 'forex-input' }"
          class="ledger-btn ledger-btn-primary"
        >
          + Input Forex
        </RouterLink>
      </div>
    </div>

    <!-- Kerangka muat awal statis tanpa animasi pulse -->
    <div
      v-if="sedangMemuatAwal"
      role="status"
      aria-label="Memuat dashboard analitik forex"
      class="space-y-6"
    >
      <div class="ledger-panel overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-border">
        <div v-for="n in 4" :key="`sk-kpi-${n}`" class="bg-surface p-5 space-y-2.5">
          <div class="h-3 w-28 rounded-badge bg-surface-subtle"></div>
          <div class="h-6 w-36 rounded-badge bg-surface-subtle"></div>
          <div class="h-3 w-24 rounded-badge bg-row-zebra"></div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div v-for="n in 2" :key="`sk-br-${n}`" class="ledger-panel p-5 space-y-4">
          <div class="h-4 w-40 rounded-badge bg-surface-subtle"></div>
          <div class="grid grid-cols-3 gap-4">
            <div v-for="m in 3" :key="`sk-bm-${n}-${m}`" class="h-10 rounded-badge bg-row-zebra"></div>
          </div>
        </div>
      </div>

      <div class="ledger-panel p-5 space-y-3">
        <div class="h-5 w-52 rounded-badge bg-surface-subtle"></div>
        <div v-for="n in 4" :key="`sk-tb-${n}`" class="h-9 rounded-badge bg-row-zebra"></div>
      </div>
    </div>

    <!-- Error pemuatan transaksi utama -->
    <div
      v-else-if="statusMuatTransaksi === 'gagal'"
      role="alert"
      class="ledger-banner ledger-banner-error flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5 min-w-0">
        <p class="font-semibold">Gagal memuat data transaksi forex</p>
        <p>{{ errorTransaksi }}</p>
      </div>
      <button
        type="button"
        @click="muatSemuaData"
        class="ledger-btn ledger-btn-secondary shrink-0"
      >
        Coba Lagi
      </button>
    </div>

    <template v-else>
      <!-- Peringatan kegagalan parsial konfigurasi fee -->
      <div
        v-if="statusMuatConfig === 'gagal' && errorConfig"
        role="alert"
        class="ledger-banner ledger-banner-warning flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <p class="min-w-0">
          Konfigurasi fee gagal dimuat ({{ errorConfig }}). Broker aktif yang belum memiliki transaksi atau mutasi modal sementara tidak ditampilkan.
        </p>
        <button
          type="button"
          @click="muatUlangConfigSaja"
          class="ledger-btn ledger-btn-secondary shrink-0"
        >
          Muat Ulang Config
        </button>
      </div>

      <!-- Peringatan integritas data (terlipat bila lebih dari 3 catatan) -->
      <div
        v-if="semuaPeringatanIntegritas.length > 0"
        role="status"
        class="ledger-banner ledger-banner-warning space-y-2"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-semibold">
            Catatan Integritas Data ({{ semuaPeringatanIntegritas.length }})
          </p>
          <button
            v-if="semuaPeringatanIntegritas.length > BATAS_PERINGATAN_RINGKAS"
            type="button"
            :aria-expanded="peringatanTerbuka ? 'true' : 'false'"
            aria-controls="forex-peringatan-daftar"
            @click="peringatanTerbuka = !peringatanTerbuka"
            class="text-xs font-semibold underline hover:text-text cursor-pointer"
          >
            {{ peringatanTerbuka ? 'Ringkas' : `Tampilkan semua (${semuaPeringatanIntegritas.length})` }}
          </button>
        </div>
        <ul id="forex-peringatan-daftar" class="text-xs list-disc list-inside space-y-0.5">
          <li v-for="pesan in peringatanDitampilkan" :key="pesan">{{ pesan }}</li>
        </ul>
      </div>

      <!-- Strip 4 metrik KPI utama dalam satu panel bergaris tipis -->
      <section aria-label="Ringkasan performa forex">
        <div class="ledger-panel overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-border">
          <div class="bg-surface p-5 flex flex-col justify-between gap-2">
            <div class="flex items-start justify-between gap-2">
              <span class="ledger-label">Net PnL (Closed)</span>
              <span
                class="px-1.5 py-0.5 text-[11px] font-semibold rounded-badge shrink-0"
                :class="statusPnlRingkasan.kelasBadge"
              >
                {{ statusPnlRingkasan.label }}
              </span>
            </div>
            <p
              class="text-[1.25rem] sm:text-[1.375rem] font-semibold leading-tight tracking-[-0.01em] ledger-num"
              :class="statusPnlRingkasan.kelasNilai"
            >
              {{ formatUsdBertanda(ringkasan.totalProfitLoss) }}
            </p>
            <p class="text-xs text-text-muted ledger-num">
              {{ ringkasan.jumlahClosed }} posisi closed, swap {{ formatUsdBertanda(forexStore.totalSwapClosed) }}
            </p>
          </div>

          <div class="bg-surface p-5 flex flex-col justify-between gap-2">
            <span class="ledger-label">Win Rate (Closed)</span>
            <p class="text-[1.25rem] sm:text-[1.375rem] font-semibold leading-tight tracking-[-0.01em] ledger-num text-text">
              {{ Number(ringkasan.winRate ?? 0).toFixed(2) }}%
            </p>
            <p class="text-xs text-text-muted">
              {{ ringkasan.jumlahMenang }} menang, {{ ringkasan.jumlahKalah }} kalah, {{ ringkasan.jumlahImpas }} impas
            </p>
          </div>

          <div class="bg-surface p-5 flex flex-col justify-between gap-2">
            <span class="ledger-label">Margin Terikat Open</span>
            <p class="text-[1.25rem] sm:text-[1.375rem] font-semibold leading-tight tracking-[-0.01em] ledger-num text-text">
              {{ formatUsdAman(ringkasan.totalModalTerikatOpen) }}
            </p>
            <p class="text-xs text-text-muted ledger-num">
              {{ ringkasan.jumlahOpen }} posisi open (margin kosong = $0.00)
            </p>
          </div>

          <div class="bg-surface p-5 flex flex-col justify-between gap-2">
            <span class="ledger-label">Fee Entry Open</span>
            <p class="text-[1.25rem] sm:text-[1.375rem] font-semibold leading-tight tracking-[-0.01em] ledger-num text-text">
              {{ formatUsdAman(ringkasan.totalFeeEntryOpen) }}
            </p>
            <p class="text-xs text-text-muted">
              Tercatat untuk posisi masih open
            </p>
          </div>
        </div>
      </section>

      <!-- Distribusi saldo & kas per broker forex -->
      <section class="space-y-3" aria-labelledby="forex-broker-judul">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="forex-broker-judul" class="text-[0.9375rem] font-semibold text-text">
            Distribusi Saldo Akun Broker Forex
          </h2>
          <div class="flex items-center gap-3 text-xs">
            <span v-if="statusMuatModal === 'sukses'" class="ledger-num text-text-muted">
              {{ breakdownBrokerForex.length }} akun
            </span>
            <RouterLink
              :to="{ name: 'modal-broker' }"
              class="font-semibold text-accent hover:text-accent-hover hover:underline"
            >
              Kelola Modal
            </RouterLink>
          </div>
        </div>

        <div
          v-if="statusMuatModal === 'memuat'"
          role="status"
          class="ledger-panel p-6 text-center text-xs text-text-muted"
        >
          Memuat ringkasan modal broker...
        </div>

        <div
          v-else-if="statusMuatModal === 'gagal'"
          role="alert"
          class="ledger-banner ledger-banner-error flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <span class="min-w-0">Gagal memuat data Modal_Broker: {{ errorModal }}</span>
          <button
            type="button"
            @click="muatUlangModalSaja"
            class="ledger-btn ledger-btn-secondary shrink-0"
          >
            Muat Ulang Modal
          </button>
        </div>

        <div
          v-else-if="breakdownBrokerForex.length > 0"
          class="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          <article
            v-for="item in breakdownBrokerForex"
            :key="item.kunci"
            class="ledger-panel overflow-hidden"
          >
            <div class="px-5 py-3 bg-surface-subtle/70 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <h3 class="text-[0.9375rem] font-semibold text-text truncate">
                  {{ item.nama_broker }}
                </h3>
                <span class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-surface border border-border text-text-muted shrink-0">
                  {{ item.mata_uang }}
                </span>
              </div>
              <div class="flex items-center gap-3 text-xs ledger-num text-text-muted shrink-0">
                <span>{{ item.jumlahOpen }} Open</span>
                <span>{{ item.jumlahClosed }} Closed</span>
              </div>
            </div>

            <!-- 3 metrik saldo utama dalam satu pita datar -->
            <div
              class="grid grid-cols-1 sm:grid-cols-3 gap-px bg-border"
              :class="punyaRincianArusKas(item) ? 'border-b border-border' : ''"
            >
              <div class="bg-surface px-5 py-3.5">
                <p class="ledger-label">Saldo Terealisasi</p>
                <p
                  class="text-[0.9375rem] font-semibold ledger-num mt-1"
                  :class="kelasWarnaSaldo(item.saldoTerealisasi)"
                >
                  {{ formatUsdAman(item.saldoTerealisasi) }}
                </p>
              </div>

              <div class="bg-surface px-5 py-3.5">
                <p class="ledger-label">Modal Terikat Open</p>
                <p class="text-[0.9375rem] font-semibold ledger-num mt-1 text-text">
                  {{ formatUsdAman(item.modalTerikatOpen) }}
                </p>
              </div>

              <div class="bg-surface px-5 py-3.5">
                <p class="ledger-label">Kas Tersedia</p>
                <p
                  class="text-[0.9375rem] font-semibold ledger-num mt-1"
                  :class="kelasWarnaSaldo(item.kasTersedia)"
                >
                  {{ formatUsdAman(item.kasTersedia) }}
                </p>
              </div>
            </div>

            <!-- Rincian arus kas dari objek ringkasan broker bila tersedia -->
            <dl
              v-if="punyaRincianArusKas(item)"
              class="px-5 py-3.5 bg-row-zebra/60 grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-2.5 text-xs"
            >
              <div>
                <dt class="text-text-muted">Saldo Awal</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatUsdAman(item.saldoAwal) }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Deposit Bersih</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatUsdAman(item.totalDepositBersih) }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Withdraw (+Admin)</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatUsdAman(item.totalWithdrawTotal) }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Total Biaya Admin</dt>
                <dd class="ledger-num font-medium text-text-muted mt-0.5">
                  {{ formatUsdAman(item.totalBiayaAdmin) }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">PnL Closed (Net)</dt>
                <dd
                  class="ledger-num font-semibold mt-0.5"
                  :class="kelasWarnaNominal(item.totalProfitLossTerealisasi)"
                >
                  {{ formatUsdBertanda(item.totalProfitLossTerealisasi) }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Fee Entry Open</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatUsdAman(item.totalFeeEntryOpen) }}
                </dd>
              </div>
            </dl>
          </article>
        </div>

        <div
          v-else
          class="ledger-panel p-8 text-center text-[0.8125rem] text-text-muted"
        >
          Belum ada data modal atau broker forex terdaftar.
        </div>
      </section>

      <!-- Jurnal riwayat transaksi forex -->
      <section class="ledger-panel overflow-hidden" aria-labelledby="forex-riwayat-judul">
        <div class="px-5 py-3.5 border-b border-border bg-surface-subtle/50 space-y-3">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="forex-riwayat-judul" class="text-[0.9375rem] font-semibold text-text">
              Riwayat Transaksi Forex
            </h2>
            <span class="text-xs ledger-num text-text-muted shrink-0">
              Menampilkan {{ transaksiTerfilter.length }} dari {{ forexStore.daftarTransaksi.length }} entri
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[150px_140px_minmax(150px,1fr)_minmax(180px,1.2fr)_auto] gap-2.5 items-end">
            <div class="space-y-1">
              <label for="forex-filter-status" class="block text-[11px] font-medium text-text-muted">
                Status
              </label>
              <select
                id="forex-filter-status"
                v-model="filterStatus"
                aria-label="Filter status posisi"
                class="ledger-input"
              >
                <option value="Semua">Semua Status</option>
                <option value="Open">Open</option>
                <option value="Closed">Closed</option>
              </select>
            </div>

            <div class="space-y-1">
              <label for="forex-filter-arah" class="block text-[11px] font-medium text-text-muted">
                Arah
              </label>
              <select
                id="forex-filter-arah"
                v-model="filterArah"
                aria-label="Filter arah posisi"
                class="ledger-input"
              >
                <option value="Semua">Semua Arah</option>
                <option value="Long">Long</option>
                <option value="Short">Short</option>
              </select>
            </div>

            <div class="space-y-1">
              <label for="forex-filter-broker" class="block text-[11px] font-medium text-text-muted">
                Broker
              </label>
              <select
                id="forex-filter-broker"
                v-model="filterBroker"
                aria-label="Filter broker forex"
                class="ledger-input"
              >
                <option value="Semua">Semua Broker</option>
                <option v-for="nama in daftarBrokerFilter" :key="nama" :value="nama">
                  {{ nama }}
                </option>
              </select>
            </div>

            <div class="space-y-1">
              <label for="forex-cari-pair" class="block text-[11px] font-medium text-text-muted">
                Pair
              </label>
              <input
                id="forex-cari-pair"
                v-model="pencarianPair"
                type="text"
                placeholder="Cari pair (mis. EURUSD)"
                aria-label="Cari simbol pair"
                class="ledger-input font-mono uppercase placeholder:font-sans placeholder:normal-case"
              />
            </div>

            <button
              type="button"
              :disabled="!adaFilterAktif"
              @click="resetFilter"
              class="ledger-btn ledger-btn-secondary w-full lg:w-auto whitespace-nowrap"
            >
              Reset Filter
            </button>
          </div>
        </div>

        <!-- Tampilan kosong -->
        <div
          v-if="transaksiTerfilter.length === 0"
          class="p-10 text-center space-y-2"
        >
          <p class="text-[0.8125rem] font-semibold text-text">
            {{
              forexStore.daftarTransaksi.length === 0
                ? 'Belum ada transaksi forex tercatat'
                : 'Tidak ada transaksi yang sesuai filter'
            }}
          </p>
          <p class="text-xs text-text-muted">
            {{
              forexStore.daftarTransaksi.length === 0
                ? 'Catat posisi pertama lewat tombol Input Forex.'
                : 'Ubah filter status, arah, broker, atau kata kunci pair untuk menampilkan data.'
            }}
          </p>
          <div v-if="adaFilterAktif" class="pt-1">
            <button
              type="button"
              @click="resetFilter"
              class="ledger-btn ledger-btn-secondary"
            >
              Reset Filter
            </button>
          </div>
        </div>

        <template v-else>
          <!-- Tabel padat desktop dan tablet -->
          <div class="hidden md:block overflow-x-auto">
            <table class="w-full min-w-[940px] text-left border-collapse">
              <thead>
                <tr class="border-b border-border bg-surface-subtle/70 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  <th scope="col" class="py-2.5 px-4">Tanggal</th>
                  <th scope="col" class="py-2.5 px-4">Pair &amp; Broker</th>
                  <th scope="col" class="py-2.5 px-4">Arah / Status</th>
                  <th scope="col" class="py-2.5 px-4">Lot &amp; Harga</th>
                  <th scope="col" class="py-2.5 px-4 text-right">Fee / Swap / Margin</th>
                  <th scope="col" class="py-2.5 px-4 text-right">Net PnL &amp; RRR</th>
                  <th scope="col" class="py-2.5 px-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border/70 text-[0.8125rem]">
                <tr
                  v-for="(tx, idx) in transaksiTerfilter"
                  :key="tx.id_transaksi || `row-${idx}`"
                  class="even:bg-row-zebra/50 hover:bg-surface-subtle/80 transition-colors align-top"
                >
                  <td class="py-3 px-4 ledger-num text-xs text-text-muted whitespace-nowrap">
                    {{ formatTanggalAman(tx.tanggal) }}
                  </td>

                  <td class="py-3 px-4 max-w-[200px]">
                    <span class="inline-block px-1.5 py-0.5 rounded-badge bg-surface-subtle border border-border font-mono font-semibold text-xs text-text">
                      {{ tx.pair || '-' }}
                    </span>
                    <p class="text-xs font-medium text-text mt-1 truncate">
                      {{ tx.broker || '-' }}
                    </p>
                    <p
                      v-if="tx.catatan"
                      :title="String(tx.catatan)"
                      class="text-xs text-text-muted mt-0.5 truncate"
                    >
                      {{ tx.catatan }}
                    </p>
                  </td>

                  <td class="py-3 px-4 whitespace-nowrap space-y-1">
                    <div>
                      <span
                        class="inline-block px-1.5 py-0.5 text-[11px] rounded-badge font-semibold"
                        :class="kelasBadgeArah(tx.arah)"
                      >
                        {{ labelArahTampilan(tx.arah) }}
                      </span>
                    </div>
                    <div>
                      <span
                        class="inline-block px-1.5 py-0.5 text-[11px] rounded-badge font-semibold border"
                        :class="
                          ambilStatusAman(tx.status) === 'Open'
                            ? 'bg-accent-soft text-info border-accent/25'
                            : 'bg-surface-subtle text-text-muted border-border'
                        "
                      >
                        {{ ambilStatusAman(tx.status) }}
                      </span>
                    </div>
                  </td>

                  <td class="py-3 px-4 ledger-num whitespace-nowrap">
                    <p class="font-medium text-text">
                      {{ formatAngkaAman(tx.lot, 2) }} lot
                      <span v-if="!isKosong(tx.contract_size)" class="text-[11px] text-text-muted font-normal">
                        (CS {{ formatAngkaAman(tx.contract_size, 4) }})
                      </span>
                    </p>
                    <p class="text-xs text-text-muted mt-0.5">
                      Entry {{ formatAngkaAman(tx.harga_entry, DECIMAL_PLACES.forex) }}
                      <span v-if="ambilStatusAman(tx.status) === 'Closed'">
                        &rarr; {{ formatAngkaAman(tx.harga_exit, DECIMAL_PLACES.forex) }}
                      </span>
                    </p>
                    <p class="text-[11px] text-text-muted mt-0.5">
                      SL {{ formatAngkaAman(tx.stop_loss, DECIMAL_PLACES.forex) }} | TP {{ formatAngkaAman(tx.take_profit, DECIMAL_PLACES.forex) }}
                    </p>
                  </td>

                  <td class="py-3 px-4 text-right ledger-num whitespace-nowrap">
                    <p class="text-text">Fee: {{ formatUsdAman(tx.fee_entry) }}</p>
                    <p class="text-xs mt-0.5" :class="kelasWarnaSwap(tx.swap)">
                      Swap: {{ isKosong(tx.swap) ? '$0.00' : formatUsdBertanda(tx.swap) }}
                    </p>
                    <p class="text-[11px] text-text-muted mt-0.5">
                      Margin: {{ isKosong(tx.modal_margin) ? '-' : formatUsdAman(tx.modal_margin) }}
                    </p>
                  </td>

                  <td class="py-3 px-4 text-right ledger-num whitespace-nowrap">
                    <template v-if="ambilStatusAman(tx.status) === 'Closed'">
                      <p class="font-semibold" :class="kelasWarnaNominal(tx.profit_loss_nominal)">
                        {{ formatUsdBertanda(tx.profit_loss_nominal) }}
                      </p>
                      <p
                        v-if="formatPersenBertanda(tx.profit_loss_persen)"
                        class="text-[11px] text-text-muted mt-0.5"
                      >
                        {{ formatPersenBertanda(tx.profit_loss_persen) }} margin
                      </p>
                    </template>
                    <template v-else>
                      <p class="text-xs font-sans font-medium text-info">Menunggu tutup</p>
                    </template>
                    <p class="text-[11px] text-text-muted mt-0.5">
                      RRR 1 : {{ formatAngkaAman(tx.risk_reward_ratio, 2) }}
                    </p>
                  </td>

                  <td class="py-3 px-4 text-center whitespace-nowrap">
                    <div v-if="tx.id_transaksi" class="inline-flex items-center gap-1.5">
                      <RouterLink
                        v-if="ambilStatusAman(tx.status) === 'Open'"
                        :to="{
                          name: 'forex-input',
                          query: { edit: tx.id_transaksi, aksi: 'tutup' },
                        }"
                        :aria-label="`Tutup posisi ${tx.pair || 'forex'} ${formatTanggalAman(tx.tanggal)}`"
                        class="px-2.5 py-1 rounded-control bg-accent-soft border border-accent/30 text-xs font-semibold text-accent hover:bg-accent hover:text-surface transition-colors"
                      >
                        Tutup
                      </RouterLink>
                      <RouterLink
                        :to="{
                          name: 'forex-input',
                          query: { edit: tx.id_transaksi },
                        }"
                        :aria-label="`Edit transaksi ${tx.pair || 'forex'} ${formatTanggalAman(tx.tanggal)}`"
                        class="px-2.5 py-1 rounded-control bg-surface border border-border-strong/60 text-xs font-semibold text-text hover:bg-surface-subtle transition-colors"
                      >
                        Edit
                      </RouterLink>
                    </div>
                    <span v-else class="text-xs text-text-muted">-</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Tumpukan kartu ringkas untuk layar mobile -->
          <ul class="md:hidden divide-y divide-border">
            <li
              v-for="(tx, idx) in transaksiTerfilter"
              :key="tx.id_transaksi || `card-${idx}`"
              class="p-4 space-y-3 odd:bg-surface even:bg-row-zebra/40"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="space-y-1 min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="px-1.5 py-0.5 rounded-badge bg-surface-subtle border border-border font-mono font-semibold text-xs text-text">
                      {{ tx.pair || '-' }}
                    </span>
                    <span
                      class="px-1.5 py-0.5 text-[11px] rounded-badge font-semibold"
                      :class="kelasBadgeArah(tx.arah)"
                    >
                      {{ labelArahTampilan(tx.arah) }}
                    </span>
                    <span
                      class="px-1.5 py-0.5 text-[11px] rounded-badge font-semibold border"
                      :class="
                        ambilStatusAman(tx.status) === 'Open'
                          ? 'bg-accent-soft text-info border-accent/25'
                          : 'bg-surface-subtle text-text-muted border-border'
                      "
                    >
                      {{ ambilStatusAman(tx.status) }}
                    </span>
                  </div>
                  <p class="text-xs text-text-muted truncate">
                    <span class="ledger-num">{{ formatTanggalAman(tx.tanggal) }}</span>
                    <span> / </span>
                    <span class="text-text font-medium">{{ tx.broker || '-' }}</span>
                  </p>
                </div>

                <div class="text-right ledger-num shrink-0">
                  <template v-if="ambilStatusAman(tx.status) === 'Closed'">
                    <p
                      class="text-[0.8125rem] font-semibold"
                      :class="kelasWarnaNominal(tx.profit_loss_nominal)"
                    >
                      {{ formatUsdBertanda(tx.profit_loss_nominal) }}
                    </p>
                    <p
                      v-if="formatPersenBertanda(tx.profit_loss_persen)"
                      class="text-[11px] text-text-muted"
                    >
                      {{ formatPersenBertanda(tx.profit_loss_persen) }} margin
                    </p>
                  </template>
                  <template v-else>
                    <p class="text-xs font-sans font-medium text-info">Menunggu tutup</p>
                  </template>
                  <p class="text-[11px] text-text-muted mt-0.5">
                    RRR 1 : {{ formatAngkaAman(tx.risk_reward_ratio, 2) }}
                  </p>
                </div>
              </div>

              <dl class="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                <div>
                  <dt class="text-text-muted">Lot</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    {{ formatAngkaAman(tx.lot, 2) }} lot
                    <span v-if="!isKosong(tx.contract_size)" class="block text-[11px] text-text-muted">
                      CS {{ formatAngkaAman(tx.contract_size, 4) }}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">Entry / Exit</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    {{ formatAngkaAman(tx.harga_entry, DECIMAL_PLACES.forex) }}
                    <span v-if="ambilStatusAman(tx.status) === 'Closed'" class="text-text-muted">
                      &rarr; {{ formatAngkaAman(tx.harga_exit, DECIMAL_PLACES.forex) }}
                    </span>
                    <span class="block text-[11px] text-text-muted">
                      SL {{ formatAngkaAman(tx.stop_loss, DECIMAL_PLACES.forex) }} | TP {{ formatAngkaAman(tx.take_profit, DECIMAL_PLACES.forex) }}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">Fee / Swap</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    Fee: {{ formatUsdAman(tx.fee_entry) }}
                    <span class="block text-[11px]" :class="kelasWarnaSwap(tx.swap)">
                      Swap: {{ isKosong(tx.swap) ? '$0.00' : formatUsdBertanda(tx.swap) }}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">Margin</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    {{ isKosong(tx.modal_margin) ? '-' : formatUsdAman(tx.modal_margin) }}
                  </dd>
                </div>
              </dl>

              <p v-if="tx.catatan" class="text-xs text-text-muted break-words">
                {{ tx.catatan }}
              </p>

              <div v-if="tx.id_transaksi" class="flex items-center justify-end gap-2 pt-1">
                <RouterLink
                  v-if="ambilStatusAman(tx.status) === 'Open'"
                  :to="{
                    name: 'forex-input',
                    query: { edit: tx.id_transaksi, aksi: 'tutup' },
                  }"
                  :aria-label="`Tutup posisi ${tx.pair || 'forex'} ${formatTanggalAman(tx.tanggal)}`"
                  class="px-3 py-1.5 rounded-control bg-accent-soft border border-accent/30 text-xs font-semibold text-accent hover:bg-accent hover:text-surface transition-colors"
                >
                  Tutup
                </RouterLink>
                <RouterLink
                  :to="{
                    name: 'forex-input',
                    query: { edit: tx.id_transaksi },
                  }"
                  :aria-label="`Edit transaksi ${tx.pair || 'forex'} ${formatTanggalAman(tx.tanggal)}`"
                  class="px-3 py-1.5 rounded-control bg-surface border border-border-strong/60 text-xs font-semibold text-text hover:bg-surface-subtle transition-colors"
                >
                  Edit
                </RouterLink>
              </div>
            </li>
          </ul>
        </template>
      </section>
    </template>
  </main>
</template>