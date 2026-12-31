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

const router = useRouter()
const authStore = useAuthStore()
const configFeeStore = useConfigFeeStore()
const modalBrokerStore = useModalBrokerStore()
const sahamStore = useSahamStore()

const sedangMemuatBatch = ref(false)
const berhasilMuatAwal = ref(false)
const errorMuatBatch = ref('')
const filterStatus = ref('Semua')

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

const transaksiTerfilter = computed(() => {
  if (filterStatus.value === 'Open') {
    return sahamStore.daftarTransaksiOpen
  }
  if (filterStatus.value === 'Closed') {
    return sahamStore.daftarTransaksiClosed
  }
  return sahamStore.daftarTransaksiTerurut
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
  <div class="max-w-7xl mx-auto p-4 sm:p-6 space-y-6 text-[#F8FAFC]">
    <!-- Header Dashboard -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
      <div>
        <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">Dashboard Analitik Saham</h2>
        <p class="text-xs text-[#94A3B8] mt-0.5">
          Performa posisi Closed, modal terikat posisi Open, dan ringkasan kas sekuritas BEI
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="px-2.5 py-1 rounded text-[11px] font-mono bg-[#172033] text-[#94A3B8] border border-[#1E293B]">
          IDR / BEI
        </span>
        <button
          type="button"
          :disabled="sedangMemuatBatch"
          @click="muatDataBatch"
          class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#172033] hover:bg-[#1E293B] border border-[#1E293B] text-[#F8FAFC] transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          <span
            v-if="sedangMemuatBatch"
            class="animate-spin h-3.5 w-3.5 border-2 border-[#94A3B8] border-t-transparent rounded-full"
          ></span>
          <span>{{ sedangMemuatBatch ? 'Memuat...' : 'Muat Ulang' }}</span>
        </button>
        <button
          type="button"
          @click="bukaInputBaru"
          class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#6366F1] hover:bg-[#6366F1]/90 text-white transition"
        >
          + Input Saham
        </button>
      </div>
    </div>

    <!-- Error Pemuatan Data (L6) -->
    <div
      v-if="errorMuatBatch"
      class="p-4 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <p class="text-xs font-semibold text-[#EF4444]">Gagal memuat data dashboard saham</p>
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

    <!-- Skeleton Loading State -->
    <div v-if="sedangMemuatBatch && !berhasilMuatAwal" class="space-y-6 animate-pulse">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-24 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      </div>
      <div class="h-48 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      <div class="h-64 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
    </div>

    <template v-else-if="berhasilMuatAwal">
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

      <!-- Kartu Ringkasan Utama -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg">
          <div class="flex justify-between items-start gap-2">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Net PnL (Closed)
            </span>
            <span
              class="px-2 py-0.5 text-[10px] font-mono font-bold rounded"
              :class="ringkasan.totalProfitLoss >= 0 ? 'bg-[#22C55E]/10 text-[#22C55E]' : 'bg-[#EF4444]/10 text-[#EF4444]'"
            >
              {{ ringkasan.totalProfitLoss >= 0 ? 'PROFIT' : 'LOSS' }}
            </span>
          </div>
          <p
            class="text-xl font-bold font-mono tabular-nums mt-2 tracking-tight"
            :class="ringkasan.totalProfitLoss >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
          >
            {{ formatMataUang(ringkasan.totalProfitLoss, 'IDR') }}
          </p>
          <p class="text-[11px] text-[#94A3B8] font-mono mt-1">
            {{ ringkasan.jumlahClosed }} posisi closed
          </p>
        </div>

        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg">
          <div class="flex justify-between items-start gap-2">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Win Rate (Closed)
            </span>
            <span class="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-[#06B6D4]/10 text-[#06B6D4]">
              STATISTIK
            </span>
          </div>
          <p class="text-xl font-bold font-mono tabular-nums mt-2 text-[#F8FAFC] tracking-tight">
            {{ Number(ringkasan.winRate ?? 0).toFixed(2) }}%
          </p>
          <p class="text-[11px] text-[#94A3B8] font-mono mt-1">
            {{ ringkasan.jumlahMenang }} menang, {{ ringkasan.jumlahKalah }} kalah, {{ ringkasan.jumlahImpas }} impas
          </p>
        </div>

        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Modal Terikat Open
          </span>
          <p class="text-xl font-bold font-mono tabular-nums mt-2 text-[#06B6D4] tracking-tight">
            {{ formatMataUang(ringkasan.totalModalTerikatOpen, 'IDR') }}
          </p>
          <p class="text-[11px] text-[#94A3B8] font-mono mt-1">
            {{ ringkasan.jumlahOpen }} posisi masih open
          </p>
        </div>

        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Fee Entry Open
          </span>
          <p class="text-xl font-bold font-mono tabular-nums mt-2 text-[#F59E0B] tracking-tight">
            {{ formatMataUang(ringkasan.totalFeeEntryOpen, 'IDR') }}
          </p>
          <p class="text-[11px] text-[#94A3B8] mt-1">
            Sudah mengurangi kas tersedia
          </p>
        </div>
      </div>

      <!-- Ringkasan Modal per Sekuritas (L10) -->
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Ringkasan Saldo & Kas per Sekuritas
          </h3>
          <span class="text-[10px] font-mono text-[#94A3B8]">
            {{ hasilBrokerSaham.daftarKelompok.length }} SEKURITAS
          </span>
        </div>

        <div
          v-if="hasilBrokerSaham.daftarKelompok.length > 0"
          class="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          <article
            v-for="grup in hasilBrokerSaham.daftarKelompok"
            :key="grup.kunci"
            class="bg-[#172033] border border-[#1E293B] rounded-xl p-5 space-y-4 shadow-lg"
          >
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
              <div class="flex items-center gap-2 min-w-0">
                <h4 class="text-sm font-bold text-[#F8FAFC] truncate">{{ grup.nama_broker }}</h4>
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
                  {{ formatMataUang(grup.saldoTerealisasi, 'IDR') }}
                </p>
              </div>

              <div class="bg-[#0B1120] border border-[#1E293B] rounded-lg p-3">
                <p class="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Modal Terikat Open
                </p>
                <p class="text-sm font-bold font-mono tabular-nums mt-1 text-[#06B6D4]">
                  {{ formatMataUang(grup.modalTerikatOpen, 'IDR') }}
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
                  {{ formatMataUang(grup.kasTersedia, 'IDR') }}
                </p>
              </div>
            </div>

            <dl class="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-[11px] pt-1">
              <div>
                <dt class="text-[#94A3B8]">Saldo Awal</dt>
                <dd class="font-mono tabular-nums text-[#F8FAFC]">
                  {{ formatMataUang(grup.saldoAwal, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-[#94A3B8]">Deposit Bersih</dt>
                <dd class="font-mono tabular-nums text-[#22C55E]">
                  {{ formatMataUang(grup.totalDepositBersih, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-[#94A3B8]">Withdraw (+Admin)</dt>
                <dd class="font-mono tabular-nums text-[#EF4444]">
                  {{ formatMataUang(grup.totalWithdrawTotal, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-[#94A3B8]">Total Biaya Admin</dt>
                <dd class="font-mono tabular-nums text-[#94A3B8]">
                  {{ formatMataUang(grup.totalBiayaAdmin, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-[#94A3B8]">PnL Closed (Net)</dt>
                <dd
                  class="font-mono tabular-nums font-semibold"
                  :class="grup.totalProfitLossTerealisasi >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
                >
                  {{ formatMataUang(grup.totalProfitLossTerealisasi, 'IDR') }}
                </dd>
              </div>
              <div>
                <dt class="text-[#94A3B8]">Fee Entry Open</dt>
                <dd class="font-mono tabular-nums text-[#F59E0B]">
                  {{ formatMataUang(grup.totalFeeEntryOpen, 'IDR') }}
                </dd>
              </div>
            </dl>
          </article>
        </div>

        <div
          v-else
          class="bg-[#172033] border border-[#1E293B] rounded-xl p-8 text-center text-xs text-[#94A3B8] font-mono"
        >
          BELUM ADA SEKURITAS SAHAM TERDAFTAR
        </div>
      </div>

      <!-- Tabel Riwayat Transaksi Saham -->
      <div class="bg-[#172033] rounded-xl border border-[#1E293B] shadow-lg overflow-hidden">
        <div class="px-5 py-4 border-b border-[#1E293B] bg-[#0B1120]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mr-2">
              Riwayat Transaksi Saham
            </h3>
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
          <span class="text-[10px] font-mono text-[#94A3B8]">
            {{ transaksiTerfilter.length }} ENTRI
          </span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-[#1E293B] bg-[#0B1120]/20 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                <th class="py-3 px-4">Tanggal</th>
                <th class="py-3 px-4">Ticker</th>
                <th class="py-3 px-4">Broker</th>
                <th class="py-3 px-4">Status</th>
                <th class="py-3 px-4 text-right">Lot</th>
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
                  <div class="flex items-center gap-1.5">
                    <span class="px-1.5 py-0.5 rounded bg-[#0B1120] border border-[#1E293B] font-bold text-[#F8FAFC]">
                      {{ tx.ticker || '-' }}
                    </span>
                    <span
                      v-if="tx.papan_pemantauan_khusus === true"
                      title="Papan Pemantauan Khusus (FCA) fraksi Rp1"
                      class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/25"
                    >
                      FCA
                    </span>
                  </div>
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
                  <span class="block text-[9px] text-[#22C55E] mt-0.5">
                    {{ (tx.arah || 'Long').toUpperCase() }}
                  </span>
                </td>
                <td class="py-3 px-4 text-right tabular-nums text-[#F8FAFC] whitespace-nowrap">
                  <p>{{ tx.lot ?? '-' }}</p>
                  <p v-if="formatJumlahLembar(tx.lot)" class="text-[10px] text-[#94A3B8]">
                    {{ formatJumlahLembar(tx.lot) }}
                  </p>
                </td>
                <td class="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                  <p class="text-[#F8FAFC]">{{ formatMataUang(tx.harga_entry, 'IDR') }}</p>
                  <p class="text-[10px] text-[#94A3B8]">
                    {{ tx.status === 'Closed' ? formatMataUang(tx.harga_exit, 'IDR') : '-' }}
                  </p>
                </td>
                <td class="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                  <p class="text-[#F8FAFC]">{{ formatMataUang(tx.modal_posisi, 'IDR') }}</p>
                  <p class="text-[10px] text-[#F59E0B]">
                    Fee: {{ formatTotalFeeBaris(tx) }}
                  </p>
                </td>
                <td
                  class="py-3 px-4 text-right tabular-nums font-bold whitespace-nowrap"
                  :class="warnaPnlBaris(tx)"
                >
                  <template v-if="tx.status === 'Closed'">
                    <p>{{ formatMataUang(tx.profit_loss_nominal, 'IDR') }}</p>
                    <p v-if="formatPersenBaris(tx.profit_loss_persen)" class="text-[10px] font-normal">
                      {{ formatPersenBaris(tx.profit_loss_persen) }}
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
            BELUM ADA TRANSAKSI SAHAM UNTUK FILTER INI
          </div>
        </div>
      </div>
    </template>
  </div>
</template>