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

function formatFundingBaris(tx) {
  const funding = keDecimalAman(tx?.funding_fee)
  if (funding === null || funding.isZero()) {
    return ''
  }
  return formatMataUangAman(funding, 'USD')
}

function warnaFundingBaris(tx) {
  const funding = keDecimalAman(tx?.funding_fee)
  if (funding === null || funding.isZero()) {
    return 'text-[#94A3B8]'
  }
  return funding.gt(0) ? 'text-[#22C55E]' : 'text-[#EF4444]'
}

function warnaPnlBaris(tx) {
  if (tx?.status !== 'Closed') {
    return 'text-[#94A3B8]'
  }
  const pnl = keDecimalAman(tx?.profit_loss_nominal)
  if (pnl === null) {
    return 'text-[#94A3B8]'
  }
  return pnl.gte(0) ? 'text-[#22C55E]' : 'text-[#EF4444]'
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
  <div class="max-w-7xl mx-auto p-4 sm:p-6 space-y-6 text-[#F8FAFC]">
    <!-- Header Dashboard -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
      <div>
        <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">Dashboard Analitik Kripto</h2>
        <p class="text-xs text-[#94A3B8] mt-0.5">
          Performa terpisah Spot IDR, Spot USD, dan Futures USD beserta saldo kas per akun exchange
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="px-2.5 py-1 rounded text-[11px] font-mono bg-[#172033] text-[#94A3B8] border border-[#1E293B]">
          IDR / USD
        </span>
        <button
          type="button"
          :disabled="sedangMemuat"
          @click="muatDataDashboard"
          class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#172033] hover:bg-[#1E293B] border border-[#1E293B] text-[#F8FAFC] transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          <span
            v-if="sedangMemuat"
            class="animate-spin h-3.5 w-3.5 border-2 border-[#94A3B8] border-t-transparent rounded-full"
          ></span>
          <span>{{ sedangMemuat ? 'Memuat...' : 'Muat Ulang' }}</span>
        </button>
        <button
          type="button"
          @click="bukaInputBaru"
          class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#6366F1] hover:bg-[#6366F1]/90 text-white transition"
        >
          + Input Kripto
        </button>
      </div>
    </div>

    <!-- Error Pemuatan Transaksi_Kripto -->
    <div
      v-if="errorMuatTransaksi"
      class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="text-xs font-semibold text-[#EF4444]">Gagal memuat data Transaksi_Kripto</p>
        <p class="text-xs text-[#EF4444]/85">{{ errorMuatTransaksi }}</p>
      </div>
      <button
        type="button"
        :disabled="sedangMemuat"
        @click="muatDataDashboard"
        class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-[#F8FAFC] border border-[#EF4444]/30 transition shrink-0"
      >
        Coba Lagi
      </button>
    </div>

    <!-- Warning Pemuatan Konfigurasi_Fee (Non-Pemblokir) -->
    <div
      v-if="errorMuatConfig && berhasilMuatTransaksi"
      class="p-3.5 bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <p class="text-xs text-[#F59E0B]/90">
        Konfigurasi_Fee gagal dimuat ({{ errorMuatConfig }}). Daftar exchange kosong dan penamaan kanonis mungkin belum lengkap.
      </p>
      <button
        type="button"
        :disabled="sedangMemuat"
        @click="muatDataDashboard"
        class="px-2.5 py-1 rounded text-xs font-semibold bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30 text-[#F8FAFC] border border-[#F59E0B]/30 transition shrink-0"
      >
        Muat Ulang
      </button>
    </div>

    <!-- Skeleton Loading State -->
    <div v-if="sedangMemuat && !berhasilMuatTransaksi" class="space-y-6 animate-pulse">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      </div>
      <div class="h-44 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      <div class="h-64 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
    </div>

    <template v-else-if="berhasilMuatTransaksi">
      <!-- Peringatan Integritas Data -->
      <div
        v-if="daftarPeringatanData.length > 0"
        class="p-4 bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-xl space-y-1.5"
      >
        <p class="text-xs font-semibold text-[#F59E0B]">
          Catatan Integritas Data ({{ daftarPeringatanData.length }})
        </p>
        <ul class="text-xs text-[#F59E0B]/90 list-disc list-inside space-y-0.5">
          <li v-for="(pesan, idx) in daftarPeringatanData" :key="idx">{{ pesan }}</li>
        </ul>
      </div>

      <!-- Tiga Panel Performa Terpisah: Spot IDR, Spot USD, Futures USD -->
      <section
        v-for="panel in daftarPanelPerforma"
        :key="panel.kunci"
        class="space-y-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
              {{ panel.judul }}
            </h3>
            <span
              class="px-2 py-0.5 text-[10px] font-mono rounded border"
              :class="
                panel.isFutures
                  ? 'bg-[#6366F1]/10 text-[#6366F1] border-[#6366F1]/25'
                  : 'bg-[#06B6D4]/10 text-[#06B6D4] border-[#06B6D4]/25'
              "
            >
              {{ panel.mataUang }}
            </span>
          </div>
          <span class="text-[11px] text-[#94A3B8]">{{ panel.subjudul }}</span>
        </div>

        <div
          class="grid grid-cols-1 sm:grid-cols-2 gap-3"
          :class="panel.isFutures ? 'lg:grid-cols-5' : 'lg:grid-cols-4'"
        >
          <div class="bg-[#172033] p-4 rounded-xl border border-[#1E293B] shadow-lg">
            <div class="flex justify-between items-start gap-2">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Net PnL (Closed)
              </span>
              <span
                class="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded"
                :class="
                  panel.data.totalProfitLoss >= 0
                    ? 'bg-[#22C55E]/10 text-[#22C55E]'
                    : 'bg-[#EF4444]/10 text-[#EF4444]'
                "
              >
                {{ panel.data.totalProfitLoss >= 0 ? 'PROFIT' : 'LOSS' }}
              </span>
            </div>
            <p
              class="font-bold font-mono tabular-nums mt-2 tracking-tight"
              :class="[
                panel.isFutures ? 'text-lg' : 'text-xl',
                panel.data.totalProfitLoss >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]',
              ]"
            >
              {{ formatMataUang(panel.data.totalProfitLoss, panel.mataUang) }}
            </p>
            <p class="text-[11px] text-[#94A3B8] font-mono mt-1">
              {{ panel.data.jumlahClosed }} posisi closed
            </p>
          </div>

          <div class="bg-[#172033] p-4 rounded-xl border border-[#1E293B] shadow-lg">
            <div class="flex justify-between items-start gap-2">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Win Rate (Closed)
              </span>
              <span class="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-[#06B6D4]/10 text-[#06B6D4]">
                STAT
              </span>
            </div>
            <p
              class="font-bold font-mono tabular-nums mt-2 text-[#F8FAFC] tracking-tight"
              :class="panel.isFutures ? 'text-lg' : 'text-xl'"
            >
              {{ Number(panel.data.winRate ?? 0).toFixed(2) }}%
            </p>
            <p class="text-[11px] text-[#94A3B8] font-mono mt-1">
              {{ panel.data.jumlahMenang }}W / {{ panel.data.jumlahKalah }}L / {{ panel.data.jumlahImpas }}BE
            </p>
          </div>

          <div class="bg-[#172033] p-4 rounded-xl border border-[#1E293B] shadow-lg">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              {{ panel.labelModal }}
            </span>
            <p
              class="font-bold font-mono tabular-nums mt-2 text-[#06B6D4] tracking-tight"
              :class="panel.isFutures ? 'text-lg' : 'text-xl'"
            >
              {{ formatMataUang(panel.data.totalModalTerikatOpen, panel.mataUang) }}
            </p>
            <p class="text-[11px] text-[#94A3B8] font-mono mt-1">
              {{ panel.data.jumlahOpen }} open ({{ panel.ketModal }})
            </p>
          </div>

          <div class="bg-[#172033] p-4 rounded-xl border border-[#1E293B] shadow-lg">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Fee Entry Open
            </span>
            <p
              class="font-bold font-mono tabular-nums mt-2 text-[#F59E0B] tracking-tight"
              :class="panel.isFutures ? 'text-lg' : 'text-xl'"
            >
              {{ formatMataUang(panel.data.totalFeeEntryOpen, panel.mataUang) }}
            </p>
            <p class="text-[11px] text-[#94A3B8] mt-1">
              Sudah mengurangi kas tersedia
            </p>
          </div>

          <div
            v-if="panel.isFutures"
            class="bg-[#172033] p-4 rounded-xl border border-[#1E293B] shadow-lg"
          >
            <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Total Funding (Closed)
            </span>
            <p
              class="text-lg font-bold font-mono tabular-nums mt-2 tracking-tight"
              :class="
                panel.totalFundingClosed > 0
                  ? 'text-[#22C55E]'
                  : panel.totalFundingClosed < 0
                    ? 'text-[#EF4444]'
                    : 'text-[#F8FAFC]'
              "
            >
              {{ formatMataUang(panel.totalFundingClosed, 'USD') }}
            </p>
            <p class="text-[11px] text-[#94A3B8] mt-1">
              Sudah masuk ke Net PnL
            </p>
          </div>
        </div>
      </section>

      <!-- Ringkasan Saldo & Kas per Akun Exchange (Dipisah IDR & USD) -->
      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Ringkasan Saldo & Kas per Akun Exchange
          </h3>
          <span v-if="berhasilMuatModal" class="text-[10px] font-mono text-[#94A3B8]">
            {{ hasilBrokerKripto.kelompokIdr.length }} IDR / {{ hasilBrokerKripto.kelompokUsd.length }} USD
          </span>
        </div>

        <div
          v-if="errorMuatModal"
          class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div class="space-y-0.5">
            <p class="text-xs font-semibold text-[#EF4444]">
              {{
                berhasilMuatModal
                  ? 'Gagal memperbarui Modal_Broker (menampilkan data sebelumnya)'
                  : 'Saldo exchange belum tersedia karena Modal_Broker gagal dimuat'
              }}
            </p>
            <p class="text-xs text-[#EF4444]/85">{{ errorMuatModal }}</p>
          </div>
          <button
            type="button"
            @click="muatUlangModalSaja"
            class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-[#F8FAFC] border border-[#EF4444]/30 transition shrink-0"
          >
            Coba Lagi
          </button>
        </div>

        <div v-if="berhasilMuatModal" class="space-y-5">
          <div
            v-for="grupMataUang in daftarGrupExchange"
            :key="grupMataUang.kunci"
            class="space-y-3"
          >
            <div class="flex items-center justify-between">
              <h4 class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                {{ grupMataUang.judul }}
              </h4>
              <span class="text-[10px] font-mono text-[#94A3B8]">
                {{ grupMataUang.daftar.length }} AKUN
              </span>
            </div>

            <div
              v-if="grupMataUang.daftar.length > 0"
              class="grid grid-cols-1 lg:grid-cols-2 gap-4"
            >
              <article
                v-for="grup in grupMataUang.daftar"
                :key="grup.kunci"
                class="bg-[#172033] border border-[#1E293B] rounded-xl p-5 space-y-4 shadow-lg"
              >
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
                  <div class="flex items-center gap-2 min-w-0">
                    <h5 class="text-sm font-bold text-[#F8FAFC] truncate">{{ grup.nama_broker }}</h5>
                    <span class="px-2 py-0.5 text-[10px] font-mono rounded bg-[#6366F1]/10 border border-[#6366F1]/20 text-[#6366F1]">
                      {{ grup.mata_uang }}
                    </span>
                  </div>
                  <div class="flex items-center gap-2 text-[10px] font-mono text-[#94A3B8]">
                    <span>{{ grup.jumlahOpen }} OPEN</span>
                    <span>{{ grup.jumlahClosed }} CLOSED</span>
                  </div>
                </div>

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
              class="bg-[#172033] border border-[#1E293B] rounded-xl p-6 text-center text-xs text-[#94A3B8] font-mono"
            >
              BELUM ADA AKUN EXCHANGE {{ grupMataUang.mataUang }} TERDAFTAR
            </div>
          </div>
        </div>
      </section>

      <!-- Tabel Riwayat Transaksi Kripto -->
      <div class="bg-[#172033] rounded-xl border border-[#1E293B] shadow-lg overflow-hidden">
        <div class="px-5 py-4 border-b border-[#1E293B] bg-[#0B1120]/40 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Riwayat Transaksi Kripto
            </h3>
            <div class="flex items-center gap-3">
              <button
                v-if="isFilterAktif"
                type="button"
                @click="resetFilter"
                class="text-[11px] font-semibold text-[#06B6D4] hover:underline"
              >
                Reset Filter
              </button>
              <span class="text-[10px] font-mono text-[#94A3B8]">
                {{ transaksiTerfilter.length }} ENTRI
              </span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-mono uppercase text-[#94A3B8] mr-1">Produk:</span>
              <button
                v-for="tab in FILTER_PRODUK"
                :key="tab"
                type="button"
                @click="filterProduk = tab"
                class="px-2.5 py-1 rounded text-[11px] font-semibold border transition"
                :class="
                  filterProduk === tab
                    ? 'bg-[#6366F1] text-white border-[#6366F1]'
                    : 'bg-[#0B1120] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
                "
              >
                {{ tab }} ({{ jumlahTabProduk(tab) }})
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-mono uppercase text-[#94A3B8] mr-1">Status:</span>
              <button
                v-for="tab in FILTER_STATUS"
                :key="tab"
                type="button"
                @click="filterStatus = tab"
                class="px-2.5 py-1 rounded text-[11px] font-semibold border transition"
                :class="
                  filterStatus === tab
                    ? 'bg-[#6366F1] text-white border-[#6366F1]'
                    : 'bg-[#0B1120] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
                "
              >
                {{ tab }} ({{ jumlahTabStatus(tab) }})
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-mono uppercase text-[#94A3B8] mr-1">Mata Uang:</span>
              <button
                v-for="tab in FILTER_MATA_UANG"
                :key="tab"
                type="button"
                @click="filterMataUang = tab"
                class="px-2.5 py-1 rounded text-[11px] font-semibold border transition"
                :class="
                  filterMataUang === tab
                    ? 'bg-[#06B6D4]/20 text-[#06B6D4] border-[#06B6D4]/40'
                    : 'bg-[#0B1120] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
                "
              >
                {{ tab }} ({{ jumlahTabMataUang(tab) }})
              </button>
            </div>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-[#1E293B] bg-[#0B1120]/20 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                <th class="py-3 px-4">Tanggal</th>
                <th class="py-3 px-4">Koin / Produk</th>
                <th class="py-3 px-4">Exchange</th>
                <th class="py-3 px-4">Status / Arah</th>
                <th class="py-3 px-4 text-right">Jumlah Koin</th>
                <th class="py-3 px-4 text-right">Entry / Exit</th>
                <th class="py-3 px-4 text-right">Modal / Fee</th>
                <th class="py-3 px-4 text-right">Profit / Loss</th>
                <th class="py-3 px-4 text-right">RRR</th>
                <th class="py-3 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1E293B]/60 text-xs font-mono">
              <tr
                v-for="(tx, idx) in transaksiTerfilter"
                :key="tx.id_transaksi || `row-${idx}`"
                class="hover:bg-[#1E293B]/40 transition-colors"
              >
                <td class="py-3 px-4 text-[#94A3B8] whitespace-nowrap">
                  {{ formatTanggalTampilan(tx.tanggal) }}
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="px-1.5 py-0.5 rounded bg-[#0B1120] border border-[#1E293B] font-bold text-[#F8FAFC]">
                      {{ tx.koin || '-' }}
                    </span>
                    <span
                      class="px-1.5 py-0.5 rounded text-[9px] font-bold border"
                      :class="
                        tx.tipe_produk === 'Futures'
                          ? 'bg-[#6366F1]/10 text-[#6366F1] border-[#6366F1]/25'
                          : 'bg-[#06B6D4]/10 text-[#06B6D4] border-[#06B6D4]/25'
                      "
                    >
                      {{ tx.tipe_produk ? tx.tipe_produk.toUpperCase() : '-' }}
                    </span>
                    <span class="px-1 py-0.5 rounded text-[9px] bg-[#1E293B] text-[#94A3B8]">
                      {{ tx.mata_uang || '-' }}
                    </span>
                  </div>
                  <p
                    v-if="tx.tipe_produk === 'Futures'"
                    class="text-[10px] text-[#94A3B8] mt-1"
                  >
                    {{ formatLeverageBaris(tx.leverage) }}
                    <span v-if="tx.mode_margin"> ({{ tx.mode_margin }})</span>
                  </p>
                </td>
                <td class="py-3 px-4 font-sans text-[#94A3B8] max-w-[160px]">
                  <p class="truncate text-[#F8FAFC]">{{ tx.broker || '-' }}</p>
                  <p v-if="tx.catatan" :title="tx.catatan" class="truncate text-[10px] text-[#94A3B8]">
                    {{ tx.catatan }}
                  </p>
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <span
                    class="px-2 py-0.5 text-[10px] rounded font-bold"
                    :class="
                      tx.status === 'Open'
                        ? 'bg-[#06B6D4]/10 text-[#06B6D4] border border-[#06B6D4]/25'
                        : 'bg-[#1E293B] text-[#94A3B8] border border-[#1E293B]'
                    "
                  >
                    {{ tx.status ? tx.status.toUpperCase() : '-' }}
                  </span>
                  <span
                    class="block text-[9px] mt-0.5 font-bold"
                    :class="tx.arah === 'Short' ? 'text-[#EF4444]' : 'text-[#22C55E]'"
                  >
                    {{ tx.arah ? tx.arah.toUpperCase() : '-' }}
                  </span>
                </td>
                <td class="py-3 px-4 text-right tabular-nums text-[#F8FAFC] whitespace-nowrap">
                  {{ formatJumlahKoin(tx.jumlah_koin) }}
                </td>
                <td class="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                  <p class="text-[#F8FAFC]">{{ formatHargaKripto(tx.harga_entry, tx.mata_uang) }}</p>
                  <p class="text-[10px] text-[#94A3B8]">
                    {{ tx.status === 'Closed' ? formatHargaKripto(tx.harga_exit, tx.mata_uang) : '-' }}
                  </p>
                  <p
                    v-if="tx.tipe_produk === 'Futures' && keDecimalAman(tx.harga_likuidasi) !== null"
                    class="text-[10px] text-[#F59E0B]"
                  >
                    Liq: {{ formatHargaKripto(tx.harga_likuidasi, tx.mata_uang) }}
                  </p>
                </td>
                <td class="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                  <p class="text-[#F8FAFC]">{{ formatMataUangAman(tx.modal_margin, tx.mata_uang) }}</p>
                  <p class="text-[10px] text-[#F59E0B]">
                    Fee: {{ formatTotalFeeBaris(tx) }}
                  </p>
                  <p
                    v-if="tx.tipe_produk === 'Futures' && formatFundingBaris(tx)"
                    class="text-[10px]"
                    :class="warnaFundingBaris(tx)"
                  >
                    Fund: {{ formatFundingBaris(tx) }}
                  </p>
                </td>
                <td
                  class="py-3 px-4 text-right tabular-nums font-bold whitespace-nowrap"
                  :class="warnaPnlBaris(tx)"
                >
                  <template v-if="tx.status === 'Closed'">
                    <p>{{ formatMataUangAman(tx.profit_loss_nominal, tx.mata_uang) }}</p>
                    <p v-if="formatPersenBaris(tx.profit_loss_persen)" class="text-[10px] font-normal">
                      {{ tx.tipe_produk === 'Futures' ? 'Harga ' : '' }}{{ formatPersenBaris(tx.profit_loss_persen) }}
                    </p>
                    <p
                      v-if="tx.tipe_produk === 'Futures' && formatPersenBaris(tx.roe_persen)"
                      class="text-[10px] font-normal text-[#06B6D4]"
                    >
                      ROE {{ formatPersenBaris(tx.roe_persen) }}
                    </p>
                  </template>
                  <template v-else>
                    <p>-</p>
                    <p class="text-[10px] font-sans font-normal text-[#94A3B8]">Open</p>
                  </template>
                </td>
                <td class="py-3 px-4 text-right tabular-nums text-[#06B6D4] font-bold whitespace-nowrap">
                  {{ formatRrr(tx.risk_reward_ratio) }}
                </td>
                <td class="py-3 px-4 text-center whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">
                    <button
                      v-if="tx.status === 'Open'"
                      type="button"
                      :disabled="!tx.id_transaksi"
                      @click="bukaTutupPosisi(tx.id_transaksi)"
                      class="px-2 py-1 rounded bg-[#22C55E]/10 border border-[#22C55E]/30 text-[11px] font-sans font-semibold text-[#22C55E] hover:bg-[#22C55E]/20 transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Tutup
                    </button>
                    <button
                      type="button"
                      :disabled="!tx.id_transaksi"
                      @click="bukaEditTransaksi(tx.id_transaksi)"
                      class="px-2 py-1 rounded bg-[#0B1120] border border-[#1E293B] text-[11px] font-sans font-semibold text-[#06B6D4] hover:border-[#06B6D4]/50 hover:bg-[#06B6D4]/10 transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Edit
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <div
            v-if="transaksiTerfilter.length === 0"
            class="p-8 text-center text-xs text-[#94A3B8] font-mono"
          >
            BELUM ADA TRANSAKSI KRIPTO UNTUK FILTER INI
          </div>
        </div>
      </div>
    </template>
  </div>
</template>