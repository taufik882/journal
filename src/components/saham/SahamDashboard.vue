<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import { useConfigFeeStore } from '@/stores/configFeeStore'
import { useModalBrokerStore } from '@/stores/modalBrokerStore'
import { useSahamStore } from '@/stores/sahamStore'
import { formatTanggalTampilan } from '@/utils/dateHelper'
import { formatMataUang, keDecimal } from '@/utils/decimalHelper'

const DAFTAR_SHEET_BATCH = [
  apiService.NAMA_SHEET.SAHAM,
  apiService.NAMA_SHEET.MODAL,
  apiService.NAMA_SHEET.CONFIG_FEE,
]
const FILTER_STATUS = ['Semua', 'Open', 'Closed']
const BATAS_PERINGATAN_RINGKAS = 3

const router = useRouter()
const authStore = useAuthStore()
const configFeeStore = useConfigFeeStore()
const modalBrokerStore = useModalBrokerStore()
const sahamStore = useSahamStore()

const sedangMemuatBatch = ref(false)
const berhasilMuatAwal = ref(false)
const errorMuatBatch = ref('')
const filterStatus = ref('Semua')
const peringatanTerbuka = ref(false)

async function muatDataBatch() {
  sedangMemuatBatch.value = true
  errorMuatBatch.value = ''
  peringatanTerbuka.value = false

  try {
    const batch = await apiService.ambilDataBatch(DAFTAR_SHEET_BATCH, authStore.token)
    for (const namaSheet of DAFTAR_SHEET_BATCH) {
      if (!Array.isArray(batch?.[namaSheet])) {
        throw new Error(`Data sheet ${namaSheet} tidak tersedia atau bukan format array.`)
      }
    }

    configFeeStore.terapkanDaftarConfig(batch[apiService.NAMA_SHEET.CONFIG_FEE])
    modalBrokerStore.terapkanDaftarModal(batch[apiService.NAMA_SHEET.MODAL])
    sahamStore.terapkanDaftarTransaksi(batch[apiService.NAMA_SHEET.SAHAM])

    berhasilMuatAwal.value = true
  } catch (error) {
    errorMuatBatch.value =
      error?.message || 'Gagal memuat data dashboard saham dari server.'
  } finally {
    sedangMemuatBatch.value = false
  }
}

onMounted(() => {
  muatDataBatch()
})

const ringkasan = computed(() => sahamStore.ringkasanPerforma)

const hasilBrokerSaham = computed(() => {
  const hasil = modalBrokerStore.hitungSemuaRingkasanBroker({
    transaksiSaham: sahamStore.daftarTransaksi,
    daftarConfig: configFeeStore.daftarConfig,
    sertakanConfigKosong: true,
  })
  return {
    daftarKelompok: hasil.daftarKelompok.filter((item) => item.instrumen === 'Saham'),
    peringatan: hasil.peringatan,
  }
})

const daftarPeringatanData = computed(() => [
  ...configFeeStore.peringatanConfig,
  ...hasilBrokerSaham.value.peringatan,
  ...sahamStore.peringatanData,
])

const peringatanDitampilkan = computed(() => {
  if (
    peringatanTerbuka.value ||
    daftarPeringatanData.value.length <= BATAS_PERINGATAN_RINGKAS
  ) {
    return daftarPeringatanData.value
  }
  return daftarPeringatanData.value.slice(0, BATAS_PERINGATAN_RINGKAS)
})

const transaksiTerfilter = computed(() => {
  if (filterStatus.value === 'Open') {
    return sahamStore.daftarTransaksiOpen
  }
  if (filterStatus.value === 'Closed') {
    return sahamStore.daftarTransaksiClosed
  }
  return sahamStore.daftarTransaksiTerurut
})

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

function jumlahTabStatus(status) {
  if (status === 'Open') return sahamStore.daftarTransaksiOpen.length
  if (status === 'Closed') return sahamStore.daftarTransaksiClosed.length
  return sahamStore.daftarTransaksiTerurut.length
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

function formatMataUangBertanda(nilai, mataUang = 'IDR') {
  const teks = formatMataUang(nilai, mataUang)
  const angka = keDecimalAman(nilai)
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

function formatJumlahLembar(lot) {
  const angka = keDecimalAman(lot)
  if (angka === null || angka.lte(0)) {
    return ''
  }
  return `${new Intl.NumberFormat('id-ID').format(angka.times(100).toNumber())} lbr`
}

function formatTotalFeeBaris(tx) {
  const feeEntry = keDecimalAman(tx?.fee_entry)
  const feeExit = tx?.status === 'Closed' ? keDecimalAman(tx?.fee_exit) : null

  if (feeEntry === null && feeExit === null) {
    return '-'
  }
  const total = (feeEntry ?? keDecimal(0)).plus(feeExit ?? keDecimal(0))
  return formatMataUang(total, 'IDR')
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

function formatRrr(nilai) {
  const angka = keDecimalAman(nilai)
  if (angka === null) {
    return '-'
  }
  return `1 : ${angka.toNumber()}`
}

function bukaInputBaru() {
  router.push({ path: '/saham/input' })
}

function bukaEditTransaksi(idTransaksi) {
  if (!idTransaksi) return
  router.push({
    path: '/saham/input',
    query: { edit: idTransaksi },
  })
}

function bukaTutupPosisi(idTransaksi) {
  if (!idTransaksi) return
  router.push({
    path: '/saham/input',
    query: { edit: idTransaksi, aksi: 'tutup' },
  })
}
</script>

<template>
  <main class="max-w-[1360px] mx-auto px-4 lg:px-6 py-6 space-y-6 text-text">
    <!-- Header halaman -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-4">
      <div class="space-y-1 min-w-0">
        <h1 class="text-[1.375rem] font-semibold leading-[1.3] tracking-[-0.01em] text-text">
          Dashboard Analitik Saham
        </h1>
        <p class="text-[0.8125rem] text-text-muted">
          Performa posisi Closed, modal terikat posisi Open, dan ringkasan kas sekuritas BEI.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <span class="px-2 py-1 text-[11px] font-mono font-semibold rounded-badge bg-surface-subtle text-text-muted border border-border">
          IDR / BEI
        </span>
        <button
          type="button"
          :disabled="sedangMemuatBatch"
          @click="muatDataBatch"
          class="ledger-btn ledger-btn-secondary"
        >
          <span
            v-if="sedangMemuatBatch"
            class="animate-spin h-3.5 w-3.5 border-2 border-text-muted border-t-transparent rounded-full"
            aria-hidden="true"
          ></span>
          <span>{{ sedangMemuatBatch ? 'Memuat...' : 'Muat Ulang' }}</span>
        </button>
        <button
          type="button"
          @click="bukaInputBaru"
          class="ledger-btn ledger-btn-primary"
        >
          + Input Saham
        </button>
      </div>
    </div>

    <!-- Error pemuatan data -->
    <div
      v-if="errorMuatBatch"
      role="alert"
      class="ledger-banner ledger-banner-error flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5 min-w-0">
        <p class="font-semibold">Gagal memuat data dashboard saham</p>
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

    <!-- Kerangka muat awal statis tanpa animasi pulse -->
    <div
      v-if="sedangMemuatBatch && !berhasilMuatAwal"
      role="status"
      aria-label="Memuat dashboard analitik saham"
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

    <template v-else-if="berhasilMuatAwal">
      <!-- Peringatan integritas data (terlipat bila lebih dari 3 catatan) -->
      <div
        v-if="daftarPeringatanData.length > 0"
        role="status"
        class="ledger-banner ledger-banner-warning space-y-2"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-semibold">
            Catatan Integritas Data ({{ daftarPeringatanData.length }})
          </p>
          <button
            v-if="daftarPeringatanData.length > BATAS_PERINGATAN_RINGKAS"
            type="button"
            @click="peringatanTerbuka = !peringatanTerbuka"
            class="text-xs font-semibold underline hover:text-text cursor-pointer"
          >
            {{ peringatanTerbuka ? 'Ringkas' : `Tampilkan semua (${daftarPeringatanData.length})` }}
          </button>
        </div>
        <ul class="text-xs list-disc list-inside space-y-0.5">
          <li v-for="(pesan, idx) in peringatanDitampilkan" :key="idx">{{ pesan }}</li>
        </ul>
      </div>

      <!-- Strip 4 metrik KPI utama dalam satu panel bergaris tipis -->
      <section aria-label="Ringkasan performa saham">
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
              {{ formatMataUangBertanda(ringkasan.totalProfitLoss, 'IDR') }}
            </p>
            <p class="text-xs text-text-muted ledger-num">
              {{ ringkasan.jumlahClosed }} posisi closed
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
            <span class="ledger-label">Modal Terikat Open</span>
            <p class="text-[1.25rem] sm:text-[1.375rem] font-semibold leading-tight tracking-[-0.01em] ledger-num text-text">
              {{ formatMataUang(ringkasan.totalModalTerikatOpen, 'IDR') }}
            </p>
            <p class="text-xs text-text-muted ledger-num">
              {{ ringkasan.jumlahOpen }} posisi masih open
            </p>
          </div>

          <div class="bg-surface p-5 flex flex-col justify-between gap-2">
            <span class="ledger-label">Fee Entry Open</span>
            <p class="text-[1.25rem] sm:text-[1.375rem] font-semibold leading-tight tracking-[-0.01em] ledger-num text-text">
              {{ formatMataUang(ringkasan.totalFeeEntryOpen, 'IDR') }}
            </p>
            <p class="text-xs text-text-muted">
              Sudah mengurangi kas tersedia
            </p>
          </div>
        </div>
      </section>

      <!-- Ringkasan saldo & kas per sekuritas -->
      <section class="space-y-3" aria-labelledby="saham-sekuritas-judul">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="saham-sekuritas-judul" class="text-[0.9375rem] font-semibold text-text">
            Ringkasan Saldo &amp; Kas per Sekuritas
          </h2>
          <span class="text-xs ledger-num text-text-muted">
            {{ hasilBrokerSaham.daftarKelompok.length }} sekuritas
          </span>
        </div>

        <div
          v-if="hasilBrokerSaham.daftarKelompok.length > 0"
          class="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          <article
            v-for="grup in hasilBrokerSaham.daftarKelompok"
            :key="grup.kunci"
            class="ledger-panel overflow-hidden"
          >
            <div class="px-5 py-3 bg-surface-subtle/70 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <h3 class="text-[0.9375rem] font-semibold text-text truncate">
                  {{ grup.nama_broker }}
                </h3>
                <span class="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded-badge bg-surface border border-border text-text-muted shrink-0">
                  {{ grup.mata_uang }}
                </span>
              </div>
              <div class="flex items-center gap-3 text-xs ledger-num text-text-muted shrink-0">
                <span>{{ grup.jumlahOpen }} Open</span>
                <span>{{ grup.jumlahClosed }} Closed</span>
              </div>
            </div>

            <!-- 3 metrik saldo utama dalam satu pita datar -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-px bg-border border-b border-border">
              <div class="bg-surface px-5 py-3.5">
                <p class="ledger-label">Saldo Terealisasi</p>
                <p
                  class="text-[0.9375rem] font-semibold ledger-num mt-1"
                  :class="kelasWarnaSaldo(grup.saldoTerealisasi)"
                >
                  {{ formatMataUang(grup.saldoTerealisasi, 'IDR') }}
                </p>
              </div>

              <div class="bg-surface px-5 py-3.5">
                <p class="ledger-label">Modal Terikat Open</p>
                <p class="text-[0.9375rem] font-semibold ledger-num mt-1 text-text">
                  {{ formatMataUang(grup.modalTerikatOpen, 'IDR') }}
                </p>
              </div>

              <div class="bg-surface px-5 py-3.5">
                <p class="ledger-label">Kas Tersedia</p>
                <p
                  class="text-[0.9375rem] font-semibold ledger-num mt-1"
                  :class="kelasWarnaNominal(grup.kasTersedia)"
                >
                  {{ formatMataUang(grup.kasTersedia, 'IDR') }}
                </p>
              </div>
            </div>

            <!-- Rincian arus kas & fee -->
            <dl class="px-5 py-3.5 bg-row-zebra/60 grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-2.5 text-xs">
              <div>
                <dt class="text-text-muted">Saldo Awal</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatMataUang(grup.saldoAwal, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Deposit Bersih</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatMataUang(grup.totalDepositBersih, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Withdraw (+Admin)</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatMataUang(grup.totalWithdrawTotal, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Total Biaya Admin</dt>
                <dd class="ledger-num font-medium text-text-muted mt-0.5">
                  {{ formatMataUang(grup.totalBiayaAdmin, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">PnL Closed (Net)</dt>
                <dd
                  class="ledger-num font-semibold mt-0.5"
                  :class="kelasWarnaNominal(grup.totalProfitLossTerealisasi)"
                >
                  {{ formatMataUangBertanda(grup.totalProfitLossTerealisasi, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">Fee Entry Open</dt>
                <dd class="ledger-num font-medium text-text mt-0.5">
                  {{ formatMataUang(grup.totalFeeEntryOpen, 'IDR') }}
                </dd>
              </div>
            </dl>
          </article>
        </div>

        <div
          v-else
          class="ledger-panel p-8 text-center text-[0.8125rem] text-text-muted"
        >
          Belum ada sekuritas saham terdaftar.
        </div>
      </section>

      <!-- Riwayat transaksi saham -->
      <section class="ledger-panel overflow-hidden" aria-labelledby="saham-riwayat-judul">
        <div class="px-5 py-3.5 border-b border-border bg-surface-subtle/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-3">
            <h2 id="saham-riwayat-judul" class="text-[0.9375rem] font-semibold text-text">
              Riwayat Transaksi Saham
            </h2>

            <div
              role="group"
              aria-label="Filter status transaksi saham"
              class="inline-flex rounded-control border border-border-strong/60 bg-surface overflow-hidden divide-x divide-border"
            >
              <button
                v-for="tab in FILTER_STATUS"
                :key="tab"
                type="button"
                :aria-pressed="filterStatus === tab ? 'true' : 'false'"
                @click="filterStatus = tab"
                class="px-3 py-1.5 text-xs transition-colors duration-150 cursor-pointer whitespace-nowrap"
                :class="
                  filterStatus === tab
                    ? 'bg-accent text-surface font-semibold'
                    : 'text-text-muted hover:text-text hover:bg-surface-subtle font-medium'
                "
              >
                {{ tab }} <span class="ledger-num">({{ jumlahTabStatus(tab) }})</span>
              </button>
            </div>
          </div>

          <span class="text-xs ledger-num text-text-muted shrink-0">
            {{ transaksiTerfilter.length }} entri
          </span>
        </div>

        <!-- Tampilan kosong -->
        <div
          v-if="transaksiTerfilter.length === 0"
          class="p-10 text-center space-y-1.5"
        >
          <p class="text-[0.8125rem] font-semibold text-text">
            Belum ada transaksi saham untuk filter ini
          </p>
          <p class="text-xs text-text-muted">
            Ubah filter status atau catat posisi baru lewat tombol Input Saham.
          </p>
        </div>

        <template v-else>
          <!-- Tabel padat desktop dan tablet -->
          <div class="hidden md:block overflow-x-auto">
            <table class="w-full min-w-[920px] text-left border-collapse">
              <thead>
                <tr class="border-b border-border bg-surface-subtle/70 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  <th scope="col" class="py-2.5 px-4">Tanggal</th>
                  <th scope="col" class="py-2.5 px-4">Ticker</th>
                  <th scope="col" class="py-2.5 px-4">Broker</th>
                  <th scope="col" class="py-2.5 px-4">Status</th>
                  <th scope="col" class="py-2.5 px-4 text-right">Lot</th>
                  <th scope="col" class="py-2.5 px-4 text-right">Entry / Exit</th>
                  <th scope="col" class="py-2.5 px-4 text-right">Modal / Fee</th>
                  <th scope="col" class="py-2.5 px-4 text-right">Profit / Loss</th>
                  <th scope="col" class="py-2.5 px-4 text-right">RRR</th>
                  <th scope="col" class="py-2.5 px-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border/70 text-[0.8125rem]">
                <tr
                  v-for="(tx, idx) in transaksiTerfilter"
                  :key="tx.id_transaksi || `row-${idx}`"
                  class="even:bg-row-zebra/50 hover:bg-surface-subtle/80 transition-colors"
                >
                  <td class="py-3 px-4 ledger-num text-xs text-text-muted whitespace-nowrap">
                    {{ formatTanggalTampilan(tx.tanggal) }}
                  </td>
                  <td class="py-3 px-4 whitespace-nowrap">
                    <div class="flex items-center gap-1.5">
                      <span class="px-1.5 py-0.5 rounded-badge bg-surface-subtle border border-border font-mono font-semibold text-xs text-text">
                        {{ tx.ticker || '-' }}
                      </span>
                      <span
                        v-if="tx.papan_pemantauan_khusus === true"
                        title="Papan Pemantauan Khusus (FCA) fraksi Rp1"
                        class="px-1.5 py-0.5 rounded-badge text-[10px] font-semibold bg-warning-soft text-warning border border-warning/30"
                      >
                        FCA
                      </span>
                    </div>
                  </td>
                  <td class="py-3 px-4 max-w-[180px]">
                    <p class="truncate font-medium text-text">{{ tx.broker || '-' }}</p>
                    <p v-if="tx.catatan" :title="tx.catatan" class="truncate text-xs text-text-muted">
                      {{ tx.catatan }}
                    </p>
                  </td>
                  <td class="py-3 px-4 whitespace-nowrap">
                    <span
                      class="inline-block px-1.5 py-0.5 text-[11px] rounded-badge font-semibold border"
                      :class="
                        tx.status === 'Open'
                          ? 'bg-accent-soft text-info border-accent/25'
                          : 'bg-surface-subtle text-text-muted border-border'
                      "
                    >
                      {{ tx.status || '-' }}
                    </span>
                    <span class="block text-[11px] text-text-muted mt-0.5">
                      {{ tx.arah || 'Long' }}
                    </span>
                  </td>
                  <td class="py-3 px-4 text-right ledger-num whitespace-nowrap">
                    <p class="font-medium text-text">{{ tx.lot ?? '-' }}</p>
                    <p v-if="formatJumlahLembar(tx.lot)" class="text-[11px] text-text-muted">
                      {{ formatJumlahLembar(tx.lot) }}
                    </p>
                  </td>
                  <td class="py-3 px-4 text-right ledger-num whitespace-nowrap">
                    <p class="text-text">{{ formatMataUang(tx.harga_entry, 'IDR') }}</p>
                    <p class="text-[11px] text-text-muted">
                      {{ tx.status === 'Closed' ? formatMataUang(tx.harga_exit, 'IDR') : '-' }}
                    </p>
                  </td>
                  <td class="py-3 px-4 text-right ledger-num whitespace-nowrap">
                    <p class="text-text">{{ formatMataUang(tx.modal_posisi, 'IDR') }}</p>
                    <p class="text-[11px] text-text-muted">
                      Fee: {{ formatTotalFeeBaris(tx) }}
                    </p>
                  </td>
                  <td
                    class="py-3 px-4 text-right ledger-num whitespace-nowrap"
                    :class="warnaPnlBaris(tx)"
                  >
                    <template v-if="tx.status === 'Closed'">
                      <p class="font-semibold">{{ formatMataUangBertanda(tx.profit_loss_nominal, 'IDR') }}</p>
                      <p v-if="formatPersenBaris(tx.profit_loss_persen)" class="text-[11px]">
                        {{ formatPersenBaris(tx.profit_loss_persen) }}
                      </p>
                    </template>
                    <template v-else>
                      <p>-</p>
                      <p class="text-[11px] font-sans text-text-muted">Open</p>
                    </template>
                  </td>
                  <td class="py-3 px-4 text-right ledger-num font-medium text-text whitespace-nowrap">
                    {{ formatRrr(tx.risk_reward_ratio) }}
                  </td>
                  <td class="py-3 px-4 text-center whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                      <button
                        v-if="tx.status === 'Open'"
                        type="button"
                        :disabled="!tx.id_transaksi"
                        :aria-label="`Tutup posisi ${tx.ticker || 'saham'} ${formatTanggalTampilan(tx.tanggal)}`"
                        @click="bukaTutupPosisi(tx.id_transaksi)"
                        class="px-2.5 py-1 rounded-control bg-accent-soft border border-accent/30 text-xs font-semibold text-accent hover:bg-accent hover:text-surface transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Tutup
                      </button>
                      <button
                        type="button"
                        :disabled="!tx.id_transaksi"
                        :aria-label="`Edit transaksi ${tx.ticker || 'saham'} ${formatTanggalTampilan(tx.tanggal)}`"
                        @click="bukaEditTransaksi(tx.id_transaksi)"
                        class="px-2.5 py-1 rounded-control bg-surface border border-border-strong/60 text-xs font-semibold text-text hover:bg-surface-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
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
                      {{ tx.ticker || '-' }}
                    </span>
                    <span
                      v-if="tx.papan_pemantauan_khusus === true"
                      class="px-1.5 py-0.5 rounded-badge text-[10px] font-semibold bg-warning-soft text-warning border border-warning/30"
                    >
                      FCA
                    </span>
                    <span
                      class="px-1.5 py-0.5 text-[11px] rounded-badge font-semibold border"
                      :class="
                        tx.status === 'Open'
                          ? 'bg-accent-soft text-info border-accent/25'
                          : 'bg-surface-subtle text-text-muted border-border'
                      "
                    >
                      {{ tx.status || '-' }}
                    </span>
                  </div>
                  <p class="text-xs text-text-muted truncate">
                    <span class="ledger-num">{{ formatTanggalTampilan(tx.tanggal) }}</span>
                    <span> / </span>
                    <span class="text-text font-medium">{{ tx.broker || '-' }}</span>
                  </p>
                </div>

                <div class="text-right ledger-num shrink-0" :class="warnaPnlBaris(tx)">
                  <template v-if="tx.status === 'Closed'">
                    <p class="text-[0.8125rem] font-semibold">
                      {{ formatMataUangBertanda(tx.profit_loss_nominal, 'IDR') }}
                    </p>
                    <p v-if="formatPersenBaris(tx.profit_loss_persen)" class="text-[11px]">
                      {{ formatPersenBaris(tx.profit_loss_persen) }}
                    </p>
                  </template>
                  <template v-else>
                    <p class="text-[0.8125rem]">-</p>
                    <p class="text-[11px] font-sans text-text-muted">Open</p>
                  </template>
                </div>
              </div>

              <dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <dt class="text-text-muted">Lot</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    {{ tx.lot ?? '-' }}
                    <span v-if="formatJumlahLembar(tx.lot)" class="text-text-muted">
                      ({{ formatJumlahLembar(tx.lot) }})
                    </span>
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">RRR</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    {{ formatRrr(tx.risk_reward_ratio) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">Entry / Exit</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    {{ formatMataUang(tx.harga_entry, 'IDR') }} /
                    <span class="text-text-muted">
                      {{ tx.status === 'Closed' ? formatMataUang(tx.harga_exit, 'IDR') : '-' }}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">Modal / Fee</dt>
                  <dd class="ledger-num text-text mt-0.5">
                    {{ formatMataUang(tx.modal_posisi, 'IDR') }}
                    <span class="block text-[11px] text-text-muted">
                      Fee: {{ formatTotalFeeBaris(tx) }}
                    </span>
                  </dd>
                </div>
              </dl>

              <p v-if="tx.catatan" class="text-xs text-text-muted break-words">
                {{ tx.catatan }}
              </p>

              <div class="flex items-center justify-end gap-2 pt-1">
                <button
                  v-if="tx.status === 'Open'"
                  type="button"
                  :disabled="!tx.id_transaksi"
                  :aria-label="`Tutup posisi ${tx.ticker || 'saham'} ${formatTanggalTampilan(tx.tanggal)}`"
                  @click="bukaTutupPosisi(tx.id_transaksi)"
                  class="px-3 py-1.5 rounded-control bg-accent-soft border border-accent/30 text-xs font-semibold text-accent hover:bg-accent hover:text-surface transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  :disabled="!tx.id_transaksi"
                  :aria-label="`Edit transaksi ${tx.ticker || 'saham'} ${formatTanggalTampilan(tx.tanggal)}`"
                  @click="bukaEditTransaksi(tx.id_transaksi)"
                  class="px-3 py-1.5 rounded-control bg-surface border border-border-strong/60 text-xs font-semibold text-text hover:bg-surface-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Edit
                </button>
              </div>
            </li>
          </ul>
        </template>
      </section>
    </template>
  </main>
</template>