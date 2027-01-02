<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Decimal from 'decimal.js'
import { useConfigFeeStore } from '@/stores/configFeeStore'
import { useKriptoStore } from '@/stores/kriptoStore'
import { useModalBrokerStore } from '@/stores/modalBrokerStore'
import { formatTanggalTampilan } from '@/utils/dateHelper'
import { DECIMAL_PLACES, formatMataUang, keDecimal } from '@/utils/decimalHelper'

const FILTER_PRODUK = ['Semua', 'Spot', 'Futures']
const FILTER_STATUS = ['Semua', 'Open', 'Closed']
const FILTER_MATA_UANG = ['Semua', 'IDR', 'USD']

const router = useRouter()
const configFeeStore = useConfigFeeStore()
const kriptoStore = useKriptoStore()
const modalBrokerStore = useModalBrokerStore()

const sedangMemuat = ref(false)
const berhasilMuatTransaksi = ref(false)
const berhasilMuatModal = ref(false)
const berhasilMuatConfig = ref(false)

const errorMuatTransaksi = ref('')
const errorMuatModal = ref('')
const errorMuatConfig = ref('')

const filterProduk = ref('Semua')
const filterStatus = ref('Semua')
const filterMataUang = ref('Semua')

// State visual lokal untuk baris rincian tabel yang sedang terbuka
const expandedIds = ref({})

async function muatDataDashboard() {
  sedangMemuat.value = true
  errorMuatTransaksi.value = ''
  errorMuatModal.value = ''
  errorMuatConfig.value = ''

  // Pemuatan terpisah mencegah kegagalan data pendamping mengosongkan tabel transaksi
  const [hasilTransaksi, hasilModal, hasilConfig] = await Promise.allSettled([
    kriptoStore.ambilDaftarTransaksi(),
    modalBrokerStore.ambilDaftarModal(),
    configFeeStore.ambilDaftarConfig(),
  ])

  if (hasilTransaksi.status === 'fulfilled') {
    berhasilMuatTransaksi.value = true
  } else {
    errorMuatTransaksi.value =
      hasilTransaksi.reason?.message || 'Gagal memuat data Transaksi_Kripto.'
  }

  if (hasilModal.status === 'fulfilled') {
    berhasilMuatModal.value = true
  } else {
    errorMuatModal.value =
      hasilModal.reason?.message || 'Gagal memuat data Modal_Broker.'
  }

  if (hasilConfig.status === 'fulfilled') {
    berhasilMuatConfig.value = true
  } else {
    errorMuatConfig.value =
      hasilConfig.reason?.message || 'Gagal memuat data Konfigurasi_Fee.'
  }

  sedangMemuat.value = false
}

async function muatUlangModalSaja() {
  errorMuatModal.value = ''
  try {
    await modalBrokerStore.ambilDaftarModal()
    berhasilMuatModal.value = true
  } catch (error) {
    errorMuatModal.value = error?.message || 'Gagal memuat ulang Modal_Broker.'
  }
}

onMounted(() => {
  muatDataDashboard()
})

const daftarPanelPerforma = computed(() => [
  {
    kunci: 'spot-idr',
    judul: 'Spot IDR',
    subjudul: 'Net-from-Modal, khusus Long',
    mataUang: 'IDR',
    data: kriptoStore.ringkasanSpotIdr,
    isFutures: false,
    labelModal: 'Aset Bersih Open',
    ketModal: 'Tanpa hitung ganda fee entry',
  },
  {
    kunci: 'spot-usd',
    judul: 'Spot USD / USDT',
    subjudul: 'Net-from-Modal, khusus Long',
    mataUang: 'USD',
    data: kriptoStore.ringkasanSpotUsd,
    isFutures: false,
    labelModal: 'Aset Bersih Open',
    ketModal: 'Tanpa hitung ganda fee entry',
  },
  {
    kunci: 'futures-usd',
    judul: 'Futures USD / USDT',
    subjudul: 'Long & Short, berbasis margin dan ROE',
    mataUang: 'USD',
    data: kriptoStore.ringkasanFuturesUsd,
    isFutures: true,
    labelModal: 'Margin Terikat Open',
    ketModal: 'Margin jaminan posisi berjalan',
    totalFundingClosed: kriptoStore.totalFundingFeeClosedFutures,
  },
])

const hasilBrokerKripto = computed(() => {
  if (!berhasilMuatModal.value) {
    return {
      kelompokIdr: [],
      kelompokUsd: [],
      peringatan: [],
    }
  }

  const hasil = modalBrokerStore.hitungSemuaRingkasanBroker({
    transaksiKripto: kriptoStore.daftarTransaksi,
    daftarConfig: configFeeStore.daftarConfig,
    sertakanConfigKosong: berhasilMuatConfig.value,
  })
  const khususKripto = hasil.daftarKelompok.filter((item) => item.instrumen === 'Kripto')

  return {
    kelompokIdr: khususKripto.filter((item) => item.mata_uang === 'IDR'),
    kelompokUsd: khususKripto.filter((item) => item.mata_uang === 'USD'),
    peringatan: hasil.peringatan,
  }
})

const daftarGrupExchange = computed(() => [
  {
    kunci: 'idr',
    judul: 'Akun Exchange IDR',
    mataUang: 'IDR',
    daftar: hasilBrokerKripto.value.kelompokIdr,
  },
  {
    kunci: 'usd',
    judul: 'Akun Exchange USD / USDT',
    mataUang: 'USD',
    daftar: hasilBrokerKripto.value.kelompokUsd,
  },
])

const daftarPeringatanData = computed(() => [
  ...configFeeStore.peringatanConfig,
  ...hasilBrokerKripto.value.peringatan,
  ...kriptoStore.peringatanData,
])

const totalTransaksi = computed(() => kriptoStore.daftarTransaksiTerurut.length)

const isFilterAktif = computed(
  () =>
    filterProduk.value !== 'Semua' ||
    filterStatus.value !== 'Semua' ||
    filterMataUang.value !== 'Semua'
)

const transaksiTerfilter = computed(() =>
  kriptoStore.daftarTransaksiTerurut.filter((tx) => {
    if (filterProduk.value !== 'Semua' && tx.tipe_produk !== filterProduk.value) {
      return false
    }
    if (filterStatus.value !== 'Semua' && tx.status !== filterStatus.value) {
      return false
    }
    if (filterMataUang.value !== 'Semua' && tx.mata_uang !== filterMataUang.value) {
      return false
    }
    return true
  })
)

function resetFilter() {
  filterProduk.value = 'Semua'
  filterStatus.value = 'Semua'
  filterMataUang.value = 'Semua'
}

function jumlahTabProduk(produk) {
  if (produk === 'Semua') return kriptoStore.daftarTransaksiTerurut.length
  return kriptoStore.daftarTransaksiTerurut.filter((tx) => tx.tipe_produk === produk).length
}

function jumlahTabStatus(status) {
  if (status === 'Semua') return kriptoStore.daftarTransaksiTerurut.length
  return kriptoStore.daftarTransaksiTerurut.filter((tx) => tx.status === status).length
}

function jumlahTabMataUang(mataUang) {
  if (mataUang === 'Semua') return kriptoStore.daftarTransaksiTerurut.length
  return kriptoStore.daftarTransaksiTerurut.filter((tx) => tx.mata_uang === mataUang).length
}

function kunciBaris(tx, idx) {
  return tx?.id_transaksi || `row-${idx}`
}

function idDetailBaris(idx) {
  return `kripto-detail-row-${idx}`
}

function isBarisTerbuka(tx, idx) {
  return Boolean(expandedIds.value[kunciBaris(tx, idx)])
}

function toggleRincianBaris(tx, idx) {
  const kunci = kunciBaris(tx, idx)
  expandedIds.value = {
    ...expandedIds.value,
    [kunci]: !expandedIds.value[kunci],
  }
}

function adaNilaiTeks(nilai) {
  return nilai !== null && nilai !== undefined && String(nilai).trim().length > 0
}

function normalisasiKodeUang(nilai) {
  const teks = String(nilai ?? '').trim().toUpperCase()
  if (teks === 'IDR') return 'IDR'
  if (teks === 'USD' || teks === 'USDT') return 'USD'
  return ''
}

function keDecimalAman(nilai) {
  if (nilai === null || nilai === undefined) {
    return null
  }
  if (typeof nilai === 'string' && nilai.trim().length === 0) {
    return null
  }
  try {
    return keDecimal(nilai, 'Nilai')
  } catch {
    return null
  }
}

function formatMataUangAman(nilai, mataUang) {
  const kode = normalisasiKodeUang(mataUang)
  if (!kode) {
    return '-'
  }
  return formatMataUang(nilai, kode)
}

function formatMataUangBertanda(nilai, mataUang) {
  const angka = keDecimalAman(nilai)
  const teks = formatMataUangAman(nilai, mataUang)
  if (angka === null || teks === '-') {
    return teks
  }
  if (angka.gt(0) && !teks.startsWith('+')) {
    return `+${teks}`
  }
  return teks
}

function kelasWarnaNominal(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null || angka.isZero()) {
    return 'text-text'
  }
  return angka.gt(0) ? 'text-profit' : 'text-loss'
}

function formatHargaKripto(nilai, mataUang) {
  const angka = keDecimalAman(nilai)
  const kode = normalisasiKodeUang(mataUang)
  if (angka === null || !kode) {
    return '-'
  }
  return new Intl.NumberFormat(kode === 'IDR' ? 'id-ID' : 'en-US', {
    style: 'currency',
    currency: kode,
    minimumFractionDigits: kode === 'IDR' ? 0 : 2,
    maximumFractionDigits: DECIMAL_PLACES.kripto,
  }).format(angka.toDecimalPlaces(DECIMAL_PLACES.kripto, Decimal.ROUND_HALF_UP).toNumber())
}

function formatJumlahKoin(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null) {
    return '-'
  }
  const bulat = angka.toDecimalPlaces(DECIMAL_PLACES.kripto, Decimal.ROUND_HALF_UP)
  return bulat.isZero() ? '0' : bulat.toFixed()
}

function formatTotalFeeBaris(tx) {
  const feeEntry = keDecimalAman(tx?.fee_entry)
  const feeExit = tx?.status === 'Closed' ? keDecimalAman(tx?.fee_exit) : null
  if (feeEntry === null && feeExit === null) {
    return '-'
  }
  const total = (feeEntry ?? new Decimal(0)).plus(feeExit ?? new Decimal(0))
  return formatMataUangAman(total, tx?.mata_uang)
}

function formatRincianFeeBaris(tx) {
  const feeEntry = keDecimalAman(tx?.fee_entry)
  const feeExit = tx?.status === 'Closed' ? keDecimalAman(tx?.fee_exit) : null
  const bagian = []
  if (feeEntry !== null) {
    bagian.push(`Entry ${formatMataUangAman(feeEntry, tx?.mata_uang)}`)
  }
  if (feeExit !== null) {
    bagian.push(`Exit ${formatMataUangAman(feeExit, tx?.mata_uang)}`)
  }
  return bagian.join(', ')
}

function formatRateSnapshot(tx) {
  const adaEntry = adaNilaiTeks(tx?.fee_entry_rate_snapshot)
  const adaExit = adaNilaiTeks(tx?.fee_exit_rate_snapshot)
  if (!adaEntry && !adaExit) {
    return ''
  }
  const formatSatu = (nilai) => {
    const angka = keDecimalAman(nilai)
    return angka !== null ? `${angka.toFixed()}%` : String(nilai).trim()
  }
  const entry = adaEntry ? formatSatu(tx.fee_entry_rate_snapshot) : '-'
  const exit = adaExit ? formatSatu(tx.fee_exit_rate_snapshot) : '-'
  return `Entry ${entry} / Exit ${exit}`
}

function formatFundingBaris(tx) {
  const funding = keDecimalAman(tx?.funding_fee)
  if (funding === null || funding.isZero()) {
    return ''
  }
  return formatMataUangBertanda(funding, 'USD')
}

function warnaFundingBaris(tx) {
  const funding = keDecimalAman(tx?.funding_fee)
  if (funding === null || funding.isZero()) {
    return 'text-text-muted'
  }
  return funding.gt(0) ? 'text-profit' : 'text-loss'
}

function warnaPnlBaris(tx) {
  if (tx?.status !== 'Closed') {
    return 'text-text-muted'
  }
  return kelasWarnaNominal(tx?.profit_loss_nominal)
}

function formatPersenBaris(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null) {
    return ''
  }
  const prefiks = angka.gt(0) ? '+' : ''
  return `${prefiks}${angka.toFixed(2)}%`
}

function formatLeverageBaris(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null || angka.lte(0)) {
    return ''
  }
  return `${angka.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed()}x`
}

function formatRrr(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null) {
    return '-'
  }
  return `1 : ${angka.toNumber()}`
}

function bukaInputBaru() {
  router.push({ path: '/kripto/input' })
}

function bukaEditTransaksi(idTransaksi) {
  if (!idTransaksi) return
  router.push({
    path: '/kripto/input',
    query: { edit: idTransaksi },
  })
}

function bukaTutupPosisi(idTransaksi) {
  if (!idTransaksi) return
  router.push({
    path: '/kripto/input',
    query: { edit: idTransaksi, aksi: 'tutup' },
  })
}
</script>

<template>
  <main class="max-w-[1360px] mx-auto px-4 lg:px-6 py-6 space-y-8 text-text">
    <!-- Header halaman -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-4">
      <div class="space-y-1 min-w-0">
        <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
          Dashboard Kripto
        </h1>
        <p class="text-[0.8125rem] text-text-muted">
          Performa terpisah Spot IDR, Spot USD, dan Futures USD beserta posisi kas tiap akun exchange.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          :disabled="sedangMemuat"
          @click="muatDataDashboard"
          class="ledger-btn ledger-btn-secondary"
        >
          <span
            v-if="sedangMemuat"
            class="animate-spin h-3.5 w-3.5 border-2 border-text-muted border-t-transparent rounded-full"
            aria-hidden="true"
          ></span>
          <span>{{ sedangMemuat ? 'Memuat...' : 'Muat Ulang' }}</span>
        </button>

        <button
          type="button"
          @click="bukaInputBaru"
          class="ledger-btn ledger-btn-primary"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            class="w-4 h-4 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <span>Input Transaksi</span>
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
        <p class="font-semibold">Gagal memuat data Transaksi_Kripto</p>
        <p>{{ errorMuatTransaksi }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuat"
        @click="muatDataDashboard"
        class="ledger-btn ledger-btn-secondary shrink-0"
      >
        Coba Lagi
      </button>
    </div>

    <!-- Peringatan pemuatan Konfigurasi_Fee (non-pemblokir) -->
    <div
      v-if="errorMuatConfig && berhasilMuatTransaksi"
      role="status"
      class="ledger-banner ledger-banner-warning flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <p>
        Konfigurasi_Fee gagal dimuat ({{ errorMuatConfig }}). Daftar exchange kosong dan penamaan kanonis mungkin belum lengkap.
      </p>
      <button
        type="button"
        :disabled="sedangMemuat"
        @click="muatDataDashboard"
        class="ledger-btn ledger-btn-secondary shrink-0"
      >
        Muat Ulang
      </button>
    </div>

    <!-- Kerangka muat awal statis (tanpa kedipan agresif) -->
    <div
      v-if="sedangMemuat && !berhasilMuatTransaksi"
      role="status"
      aria-label="Memuat data Kripto"
      class="space-y-6"
    >
      <div class="ledger-panel divide-y divide-border">
        <div v-for="n in 3" :key="`skel-band-${n}`" class="p-5 space-y-3">
          <div class="h-3.5 w-36 rounded-badge bg-surface-subtle"></div>
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
            <div v-for="k in 4" :key="`skel-col-${k}`" class="space-y-2">
              <div class="h-2.5 w-20 rounded-badge bg-surface-subtle"></div>
              <div class="h-6 w-32 rounded-badge bg-surface-subtle"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="ledger-panel p-5 space-y-3">
        <div class="h-3.5 w-48 rounded-badge bg-surface-subtle"></div>
        <div class="h-10 rounded-control bg-surface-subtle"></div>
        <div v-for="r in 4" :key="`skel-row-${r}`" class="h-9 rounded-control bg-row-zebra"></div>
      </div>
    </div>

    <template v-else-if="berhasilMuatTransaksi">
      <!-- Peringatan integritas data -->
      <div
        v-if="daftarPeringatanData.length > 0"
        role="status"
        class="ledger-banner ledger-banner-warning space-y-1.5"
      >
        <p class="font-semibold">
          Catatan Integritas Data ({{ daftarPeringatanData.length }})
        </p>
        <ul class="list-disc list-inside space-y-0.5 text-xs">
          <li v-for="(pesan, idx) in daftarPeringatanData" :key="idx">{{ pesan }}</li>
        </ul>
      </div>

      <!-- Pita performa terpadu: Spot IDR, Spot USD, Futures USD -->
      <section class="space-y-2.5" aria-labelledby="heading-performa-kripto">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="heading-performa-kripto" class="text-[0.9375rem] font-semibold text-text">
            Ringkasan Performa
          </h2>
          <p class="text-xs text-text-muted">
            Posisi Open Kripto tidak menampilkan harga live maupun floating PnL.
          </p>
        </div>

        <div class="ledger-panel divide-y divide-border overflow-hidden">
          <div
            v-for="panel in daftarPanelPerforma"
            :key="panel.kunci"
          >
            <div class="px-5 py-2.5 bg-surface-subtle/70 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <h3 class="text-[0.8125rem] font-semibold text-text">
                  {{ panel.judul }}
                </h3>
                <span class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-surface border border-border text-text-muted">
                  {{ panel.mataUang }}
                </span>
              </div>
              <span class="text-xs text-text-muted">{{ panel.subjudul }}</span>
            </div>

            <div
              class="grid grid-cols-2 lg:divide-x lg:divide-border"
              :class="panel.isFutures ? 'lg:grid-cols-5' : 'lg:grid-cols-4'"
            >
              <!-- Indikator utama: Net PnL (Closed) -->
              <div class="col-span-2 sm:col-span-1 px-5 py-4 border-b lg:border-b-0 sm:border-r lg:border-r-0 border-border space-y-1">
                <p class="ledger-label">Net PnL (Closed)</p>
                <p
                  class="text-[1.5rem] font-semibold leading-tight tracking-[-0.01em] ledger-num"
                  :class="kelasWarnaNominal(panel.data.totalProfitLoss)"
                >
                  {{ formatMataUangBertanda(panel.data.totalProfitLoss, panel.mataUang) }}
                </p>
                <p class="text-xs text-text-muted ledger-num">
                  {{ panel.data.jumlahClosed }} posisi closed
                </p>
              </div>

              <!-- Win Rate -->
              <div class="px-5 py-4 border-b lg:border-b-0 border-border space-y-1">
                <p class="ledger-label">Win Rate (Closed)</p>
                <p class="text-[1.125rem] font-semibold leading-snug ledger-num text-text">
                  {{ Number(panel.data.winRate ?? 0).toFixed(2) }}%
                </p>
                <p class="text-xs text-text-muted ledger-num">
                  {{ panel.data.jumlahMenang }}W / {{ panel.data.jumlahKalah }}L / {{ panel.data.jumlahImpas }}BE
                </p>
              </div>

              <!-- Modal / Aset Bersih Open -->
              <div class="px-5 py-4 border-b sm:border-b-0 border-r sm:border-r lg:border-r-0 border-border space-y-1">
                <p class="ledger-label">{{ panel.labelModal }}</p>
                <p class="text-[1.125rem] font-semibold leading-snug ledger-num text-text">
                  {{ formatMataUang(panel.data.totalModalTerikatOpen, panel.mataUang) }}
                </p>
                <p class="text-xs text-text-muted">
                  <span class="ledger-num">{{ panel.data.jumlahOpen }}</span> open, {{ panel.ketModal.toLowerCase() }}
                </p>
              </div>

              <!-- Fee Entry Open -->
              <div
                class="px-5 py-4 space-y-1"
                :class="panel.isFutures ? 'border-b sm:border-b-0 border-border' : ''"
              >
                <p class="ledger-label">Fee Entry Open</p>
                <p class="text-[1.125rem] font-semibold leading-snug ledger-num text-text">
                  {{ formatMataUang(panel.data.totalFeeEntryOpen, panel.mataUang) }}
                </p>
                <p class="text-xs text-text-muted">
                  Sudah mengurangi kas tersedia
                </p>
              </div>

              <!-- Total Funding khusus Futures -->
              <div
                v-if="panel.isFutures"
                class="col-span-2 sm:col-span-1 px-5 py-4 border-t sm:border-t-0 sm:border-l lg:border-l-0 border-border space-y-1"
              >
                <p class="ledger-label">Funding (Closed)</p>
                <p
                  class="text-[1.125rem] font-semibold leading-snug ledger-num"
                  :class="kelasWarnaNominal(panel.totalFundingClosed)"
                >
                  {{ formatMataUangBertanda(panel.totalFundingClosed, 'USD') }}
                </p>
                <p class="text-xs text-text-muted">
                  Sudah masuk ke Net PnL
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Ringkasan Saldo & Kas per Akun Exchange -->
      <section class="space-y-3" aria-labelledby="heading-exchange-kripto">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="heading-exchange-kripto" class="text-[0.9375rem] font-semibold text-text">
            Saldo &amp; Kas per Akun Exchange
          </h2>
          <span v-if="berhasilMuatModal" class="text-xs ledger-num text-text-muted">
            {{ hasilBrokerKripto.kelompokIdr.length }} IDR / {{ hasilBrokerKripto.kelompokUsd.length }} USD
          </span>
        </div>

        <div
          v-if="errorMuatModal"
          role="alert"
          class="ledger-banner ledger-banner-error flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div class="space-y-0.5 min-w-0">
            <p class="font-semibold">
              {{
                berhasilMuatModal
                  ? 'Gagal memperbarui Modal_Broker (menampilkan data sebelumnya)'
                  : 'Saldo exchange belum tersedia karena Modal_Broker gagal dimuat'
              }}
            </p>
            <p>{{ errorMuatModal }}</p>
          </div>
          <button
            type="button"
            @click="muatUlangModalSaja"
            class="ledger-btn ledger-btn-secondary shrink-0"
          >
            Coba Lagi
          </button>
        </div>

        <div v-if="berhasilMuatModal" class="space-y-4">
          <div
            v-for="grupMataUang in daftarGrupExchange"
            :key="grupMataUang.kunci"
            class="ledger-panel overflow-hidden"
          >
            <div class="px-5 py-2.5 bg-surface-subtle/70 border-b border-border flex items-center justify-between gap-2">
              <h3 class="text-[0.8125rem] font-semibold text-text">
                {{ grupMataUang.judul }}
              </h3>
              <span class="text-xs ledger-num text-text-muted">
                {{ grupMataUang.daftar.length }} akun
              </span>
            </div>

            <div
              v-if="grupMataUang.daftar.length > 0"
              class="divide-y divide-border"
            >
              <article
                v-for="grup in grupMataUang.daftar"
                :key="grup.kunci"
              >
                <div class="px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/60">
                  <div class="flex items-center gap-2 min-w-0">
                    <h4 class="text-[0.9375rem] font-semibold text-text truncate">
                      {{ grup.nama_broker }}
                    </h4>
                    <span class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-surface-subtle text-text-muted border border-border">
                      {{ grup.mata_uang }}
                    </span>
                  </div>
                  <div class="flex items-center gap-3 text-xs ledger-num text-text-muted">
                    <span>{{ grup.jumlahOpen }} open</span>
                    <span>{{ grup.jumlahClosed }} closed</span>
                  </div>
                </div>

                <!-- 3 indikator kas utama dalam lajur horizontal berbatas garis vertikal -->
                <div class="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
                  <div class="px-5 py-3.5 space-y-1">
                    <p class="ledger-label">Saldo Terealisasi</p>
                    <p
                      class="text-[1.125rem] font-semibold ledger-num"
                      :class="grup.saldoTerealisasi < 0 ? 'text-loss' : 'text-text'"
                    >
                      {{ formatMataUang(grup.saldoTerealisasi, grup.mata_uang) }}
                    </p>
                  </div>

                  <div class="px-5 py-3.5 space-y-1">
                    <p class="ledger-label">Modal Terikat Open</p>
                    <p class="text-[1.125rem] font-semibold ledger-num text-text">
                      {{ formatMataUang(grup.modalTerikatOpen, grup.mata_uang) }}
                    </p>
                  </div>

                  <div class="px-5 py-3.5 space-y-1">
                    <p class="ledger-label">Kas Tersedia</p>
                    <p
                      class="text-[1.125rem] font-semibold ledger-num"
                      :class="grup.kasTersedia < 0 ? 'text-loss' : 'text-text'"
                    >
                      {{ formatMataUang(grup.kasTersedia, grup.mata_uang) }}
                    </p>
                  </div>
                </div>

                <!-- Rincian komponen saldo -->
                <dl class="px-5 py-2.5 bg-row-zebra border-t border-border/70 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt class="text-text-muted">Saldo Awal</dt>
                    <dd class="ledger-num text-text font-medium">
                      {{ formatMataUang(grup.saldoAwal, grup.mata_uang) }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-text-muted">Deposit Bersih</dt>
                    <dd class="ledger-num text-text font-medium">
                      {{ formatMataUang(grup.totalDepositBersih, grup.mata_uang) }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-text-muted">Withdraw (+Admin)</dt>
                    <dd class="ledger-num text-text font-medium">
                      {{ formatMataUang(grup.totalWithdrawTotal, grup.mata_uang) }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-text-muted">Total Biaya Admin</dt>
                    <dd class="ledger-num text-text-muted">
                      {{ formatMataUang(grup.totalBiayaAdmin, grup.mata_uang) }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-text-muted">PnL Closed (Net)</dt>
                    <dd
                      class="ledger-num font-semibold"
                      :class="kelasWarnaNominal(grup.totalProfitLossTerealisasi)"
                    >
                      {{ formatMataUangBertanda(grup.totalProfitLossTerealisasi, grup.mata_uang) }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-text-muted">Fee Entry Open</dt>
                    <dd class="ledger-num text-text-muted">
                      {{ formatMataUang(grup.totalFeeEntryOpen, grup.mata_uang) }}
                    </dd>
                  </div>
                </dl>
              </article>
            </div>

            <div
              v-else
              class="px-5 py-6 text-center text-[0.8125rem] text-text-muted"
            >
              Belum ada akun exchange {{ grupMataUang.mataUang }} terdaftar.
            </div>
          </div>
        </div>
      </section>

      <!-- Tabel riwayat transaksi Kripto dengan baris rincian -->
      <section class="ledger-panel overflow-hidden" aria-labelledby="heading-riwayat-kripto">
        <div class="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <h2 id="heading-riwayat-kripto" class="text-[0.9375rem] font-semibold text-text">
            Riwayat Transaksi Kripto
          </h2>
          <div class="flex items-center gap-3">
            <button
              v-if="isFilterAktif"
              type="button"
              @click="resetFilter"
              class="text-xs font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
            >
              Reset Filter
            </button>
            <span class="text-xs ledger-num text-text-muted">
              {{ transaksiTerfilter.length }} entri
            </span>
          </div>
        </div>

        <!-- Bar filter segmen seragam -->
        <div class="px-5 py-3 bg-row-zebra border-b border-border flex flex-wrap items-center gap-x-6 gap-y-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="ledger-label">Produk</span>
            <div
              role="group"
              aria-label="Filter produk"
              class="inline-flex rounded-control border border-border-strong/50 bg-surface overflow-hidden divide-x divide-border"
            >
              <button
                v-for="tab in FILTER_PRODUK"
                :key="tab"
                type="button"
                :aria-pressed="filterProduk === tab ? 'true' : 'false'"
                @click="filterProduk = tab"
                class="px-2.5 py-1 text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer"
                :class="
                  filterProduk === tab
                    ? 'bg-accent text-surface font-semibold'
                    : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'
                "
              >
                {{ tab }} <span class="ledger-num opacity-85">({{ jumlahTabProduk(tab) }})</span>
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span class="ledger-label">Status</span>
            <div
              role="group"
              aria-label="Filter status"
              class="inline-flex rounded-control border border-border-strong/50 bg-surface overflow-hidden divide-x divide-border"
            >
              <button
                v-for="tab in FILTER_STATUS"
                :key="tab"
                type="button"
                :aria-pressed="filterStatus === tab ? 'true' : 'false'"
                @click="filterStatus = tab"
                class="px-2.5 py-1 text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer"
                :class="
                  filterStatus === tab
                    ? 'bg-accent text-surface font-semibold'
                    : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'
                "
              >
                {{ tab }} <span class="ledger-num opacity-85">({{ jumlahTabStatus(tab) }})</span>
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span class="ledger-label">Mata Uang</span>
            <div
              role="group"
              aria-label="Filter mata uang"
              class="inline-flex rounded-control border border-border-strong/50 bg-surface overflow-hidden divide-x divide-border"
            >
              <button
                v-for="tab in FILTER_MATA_UANG"
                :key="tab"
                type="button"
                :aria-pressed="filterMataUang === tab ? 'true' : 'false'"
                @click="filterMataUang = tab"
                class="px-2.5 py-1 text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer"
                :class="
                  filterMataUang === tab
                    ? 'bg-accent text-surface font-semibold'
                    : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'
                "
              >
                {{ tab }} <span class="ledger-num opacity-85">({{ jumlahTabMataUang(tab) }})</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Tabel utama desktop dengan gulir horizontal terkunci di wadah tabel -->
        <div v-if="transaksiTerfilter.length > 0" class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="sticky top-0 z-10 bg-surface-subtle border-b border-border">
                <th scope="col" class="w-10 py-2.5 px-2.5 text-center">
                  <span class="sr-only">Detail</span>
                </th>
                <th scope="col" class="py-2.5 px-3 ledger-label whitespace-nowrap">Tanggal</th>
                <th scope="col" class="py-2.5 px-3 ledger-label whitespace-nowrap">Koin / Produk</th>
                <th scope="col" class="py-2.5 px-3 ledger-label whitespace-nowrap">Status / Arah</th>
                <th scope="col" class="py-2.5 px-3 ledger-label text-right whitespace-nowrap">Modal</th>
                <th scope="col" class="py-2.5 px-3 ledger-label text-right whitespace-nowrap">Entry</th>
                <th scope="col" class="py-2.5 px-3 ledger-label text-right whitespace-nowrap">Exit</th>
                <th scope="col" class="py-2.5 px-3 ledger-label text-right whitespace-nowrap">PnL</th>
                <th scope="col" class="py-2.5 px-3 ledger-label text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>

            <tbody>
              <template
                v-for="(tx, idx) in transaksiTerfilter"
                :key="kunciBaris(tx, idx)"
              >
                <tr
                  class="text-[0.8125rem] transition-colors duration-100"
                  :class="[
                    isBarisTerbuka(tx, idx)
                      ? 'bg-accent-soft/45 border-b border-border/60'
                      : idx % 2 === 1
                        ? 'bg-row-zebra/60 hover:bg-surface-subtle/60 border-b border-border'
                        : 'bg-surface hover:bg-surface-subtle/60 border-b border-border',
                  ]"
                >
                  <!-- Tombol buka/tutup baris rincian -->
                  <td
                    class="py-2.5 px-2 text-center align-top"
                    :class="isBarisTerbuka(tx, idx) ? 'border-l-2 border-l-accent' : ''"
                  >
                    <button
                      type="button"
                      @click="toggleRincianBaris(tx, idx)"
                      :aria-expanded="isBarisTerbuka(tx, idx) ? 'true' : 'false'"
                      :aria-controls="idDetailBaris(idx)"
                      :aria-label="
                        isBarisTerbuka(tx, idx)
                          ? `Sembunyikan rincian ${tx.koin || 'transaksi'}`
                          : `Tampilkan rincian ${tx.koin || 'transaksi'}`
                      "
                      class="w-7 h-7 inline-flex items-center justify-center rounded-control text-text-muted hover:text-accent hover:bg-accent-soft transition-colors duration-150 cursor-pointer"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        class="w-4 h-4 transition-transform duration-150"
                        :class="isBarisTerbuka(tx, idx) ? 'rotate-90 text-accent' : ''"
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
                    </button>
                  </td>

                  <td class="py-2.5 px-3 ledger-num text-text-muted whitespace-nowrap align-top">
                    {{ formatTanggalTampilan(tx.tanggal) }}
                  </td>

                  <td class="py-2.5 px-3 align-top max-w-[230px]">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="ledger-num font-semibold text-text">
                        {{ tx.koin || '-' }}
                      </span>
                      <span class="px-1.5 py-0.5 text-[11px] font-medium rounded-badge bg-surface-subtle text-text-muted border border-border">
                        {{ tx.tipe_produk || '-' }}
                      </span>
                      <span class="text-[11px] ledger-num text-text-muted">
                        {{ tx.mata_uang || '-' }}
                      </span>
                    </div>
                    <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted">
                      <span class="truncate max-w-[140px]">{{ tx.broker || '-' }}</span>
                      <span v-if="tx.tipe_produk === 'Futures' && formatLeverageBaris(tx.leverage)" class="ledger-num">
                        {{ formatLeverageBaris(tx.leverage) }}<span v-if="tx.mode_margin"> {{ tx.mode_margin }}</span>
                      </span>
                      <span
                        v-if="tx.tipe_produk === 'Futures' && keDecimalAman(tx.harga_likuidasi) !== null"
                        class="inline-flex items-center gap-1 text-warning font-medium"
                        :title="`Harga likuidasi: ${formatHargaKripto(tx.harga_likuidasi, tx.mata_uang)}`"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          class="w-3 h-3 shrink-0"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M12 9v4" />
                          <path d="M12 17h.01" />
                          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                        </svg>
                        Liq
                      </span>
                    </div>
                  </td>

                  <td class="py-2.5 px-3 whitespace-nowrap align-top">
                    <div class="flex flex-wrap items-center gap-1">
                      <span
                        class="px-1.5 py-0.5 text-[11px] font-semibold rounded-badge"
                        :class="
                          tx.status === 'Open'
                            ? 'bg-accent-soft text-info'
                            : 'bg-surface-subtle text-text-muted'
                        "
                      >
                        {{ tx.status || '-' }}
                      </span>
                      <span
                        class="px-1.5 py-0.5 text-[11px] font-semibold rounded-badge"
                        :class="
                          tx.arah === 'Short'
                            ? 'bg-loss-soft text-loss'
                            : tx.arah === 'Long'
                              ? 'bg-profit-soft text-profit'
                              : 'bg-surface-subtle text-text-muted'
                        "
                      >
                        {{ tx.arah || '-' }}
                      </span>
                    </div>
                  </td>

                  <td class="py-2.5 px-3 text-right ledger-num text-text whitespace-nowrap align-top">
                    {{ formatMataUangAman(tx.modal_margin, tx.mata_uang) }}
                  </td>

                  <td class="py-2.5 px-3 text-right ledger-num text-text whitespace-nowrap align-top">
                    {{ formatHargaKripto(tx.harga_entry, tx.mata_uang) }}
                  </td>

                  <td class="py-2.5 px-3 text-right ledger-num text-text-muted whitespace-nowrap align-top">
                    {{ tx.status === 'Closed' ? formatHargaKripto(tx.harga_exit, tx.mata_uang) : '-' }}
                  </td>

                  <td
                    class="py-2.5 px-3 text-right ledger-num whitespace-nowrap align-top"
                    :class="warnaPnlBaris(tx)"
                  >
                    <template v-if="tx.status === 'Closed'">
                      <p class="font-semibold">
                        {{ formatMataUangBertanda(tx.profit_loss_nominal, tx.mata_uang) }}
                      </p>
                      <p
                        v-if="tx.tipe_produk === 'Futures' && formatPersenBaris(tx.roe_persen)"
                        class="text-xs font-normal text-text-muted"
                      >
                        ROE {{ formatPersenBaris(tx.roe_persen) }}
                      </p>
                      <p
                        v-else-if="formatPersenBaris(tx.profit_loss_persen)"
                        class="text-xs font-normal text-text-muted"
                      >
                        {{ formatPersenBaris(tx.profit_loss_persen) }}
                      </p>
                    </template>
                    <template v-else>
                      <p>-</p>
                      <p class="text-xs font-sans text-text-muted">Open</p>
                    </template>
                  </td>

                  <td class="py-2.5 px-3 text-right whitespace-nowrap align-top">
                    <div class="inline-flex items-center gap-2">
                      <button
                        v-if="tx.status === 'Open'"
                        type="button"
                        :disabled="!tx.id_transaksi"
                        @click="bukaTutupPosisi(tx.id_transaksi)"
                        class="text-xs font-semibold text-accent hover:text-accent-hover hover:underline disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Tutup
                      </button>
                      <button
                        type="button"
                        :disabled="!tx.id_transaksi"
                        @click="bukaEditTransaksi(tx.id_transaksi)"
                        class="text-xs font-semibold text-text-muted hover:text-text hover:underline disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </td>
                </tr>

                <!-- Baris rincian transaksi (kolom sekunder) -->
                <tr
                  v-if="isBarisTerbuka(tx, idx)"
                  :id="idDetailBaris(idx)"
                  class="bg-row-zebra border-b border-border"
                >
                  <td colspan="9" class="px-4 lg:pl-14 pr-5 py-3.5 border-l-2 border-l-accent">
                    <dl class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-3 text-xs">
                      <div>
                        <dt class="ledger-label">Exchange</dt>
                        <dd class="mt-0.5 text-text">{{ tx.broker || '-' }}</dd>
                      </div>

                      <div>
                        <dt class="ledger-label">Jumlah Koin</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatJumlahKoin(tx.jumlah_koin) }}
                        </dd>
                      </div>

                      <div>
                        <dt class="ledger-label">Total Fee</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatTotalFeeBaris(tx) }}
                        </dd>
                        <p v-if="formatRincianFeeBaris(tx)" class="text-[11px] ledger-num text-text-muted">
                          {{ formatRincianFeeBaris(tx) }}
                        </p>
                      </div>

                      <div>
                        <dt class="ledger-label">RRR</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatRrr(tx.risk_reward_ratio) }}
                        </dd>
                      </div>

                      <div v-if="formatRateSnapshot(tx)">
                        <dt class="ledger-label">Rate Fee Snapshot</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatRateSnapshot(tx) }}
                        </dd>
                      </div>

                      <div v-if="keDecimalAman(tx.stop_loss) !== null">
                        <dt class="ledger-label">Stop Loss</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatHargaKripto(tx.stop_loss, tx.mata_uang) }}
                        </dd>
                      </div>

                      <div v-if="keDecimalAman(tx.take_profit) !== null">
                        <dt class="ledger-label">Take Profit</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatHargaKripto(tx.take_profit, tx.mata_uang) }}
                        </dd>
                      </div>

                      <div v-if="tx.tipe_produk === 'Futures'">
                        <dt class="ledger-label">Leverage &amp; Mode Margin</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatLeverageBaris(tx.leverage) || '-' }}
                          <span v-if="tx.mode_margin"> ({{ tx.mode_margin }})</span>
                        </dd>
                      </div>

                      <div v-if="tx.tipe_produk === 'Futures'">
                        <dt class="ledger-label">Harga Likuidasi</dt>
                        <dd
                          class="mt-0.5 ledger-num font-medium"
                          :class="keDecimalAman(tx.harga_likuidasi) !== null ? 'text-warning' : 'text-text-muted'"
                        >
                          {{
                            keDecimalAman(tx.harga_likuidasi) !== null
                              ? formatHargaKripto(tx.harga_likuidasi, tx.mata_uang)
                              : '-'
                          }}
                        </dd>
                      </div>

                      <div v-if="tx.tipe_produk === 'Futures'">
                        <dt class="ledger-label">Funding Fee</dt>
                        <dd
                          class="mt-0.5 ledger-num"
                          :class="warnaFundingBaris(tx)"
                        >
                          {{ formatFundingBaris(tx) || '-' }}
                        </dd>
                      </div>

                      <div v-if="tx.tipe_produk === 'Futures' && tx.status === 'Closed'">
                        <dt class="ledger-label">ROE / Perubahan Harga</dt>
                        <dd class="mt-0.5 ledger-num text-text">
                          {{ formatPersenBaris(tx.roe_persen) || '-' }}
                          <span v-if="formatPersenBaris(tx.profit_loss_persen)" class="text-text-muted">
                            (Harga {{ formatPersenBaris(tx.profit_loss_persen) }})
                          </span>
                        </dd>
                      </div>

                      <div>
                        <dt class="ledger-label">ID Transaksi</dt>
                        <dd class="mt-0.5 ledger-num text-text-muted break-all">
                          {{ tx.id_transaksi || '-' }}
                        </dd>
                      </div>

                      <div v-if="adaNilaiTeks(tx.timestamp_input)">
                        <dt class="ledger-label">Waktu Input</dt>
                        <dd class="mt-0.5 ledger-num text-text-muted">
                          {{ tx.timestamp_input }}
                        </dd>
                      </div>

                      <div v-if="adaNilaiTeks(tx.timestamp_update)">
                        <dt class="ledger-label">Waktu Update</dt>
                        <dd class="mt-0.5 ledger-num text-text-muted">
                          {{ tx.timestamp_update }}
                        </dd>
                      </div>

                      <div class="col-span-full pt-2 border-t border-border/70">
                        <dt class="ledger-label">Catatan</dt>
                        <dd class="mt-0.5 text-[0.8125rem] whitespace-pre-wrap" :class="tx.catatan ? 'text-text' : 'text-text-muted'">
                          {{ tx.catatan || '-' }}
                        </dd>
                      </div>
                    </dl>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- Empty state terpisah: belum ada data vs hasil filter kosong -->
        <div
          v-else-if="totalTransaksi === 0"
          class="px-5 py-10 text-center space-y-3"
        >
          <p class="text-[0.8125rem] text-text-muted">
            Belum ada transaksi Kripto yang tercatat.
          </p>
          <button
            type="button"
            @click="bukaInputBaru"
            class="ledger-btn ledger-btn-primary"
          >
            Input Transaksi
          </button>
        </div>

        <div
          v-else
          class="px-5 py-10 text-center space-y-3"
        >
          <p class="text-[0.8125rem] text-text-muted">
            Tidak ada transaksi Kripto yang cocok dengan filter saat ini.
          </p>
          <button
            type="button"
            @click="resetFilter"
            class="ledger-btn ledger-btn-secondary"
          >
            Reset Filter
          </button>
        </div>
      </section>
    </template>
  </main>
</template>