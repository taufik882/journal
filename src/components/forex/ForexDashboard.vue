<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import Decimal from 'decimal.js'
import { useConfigFeeStore } from '@/stores/configFeeStore'
import { useForexStore } from '@/stores/forexStore'
import { useModalBrokerStore } from '@/stores/modalBrokerStore'
import { formatTanggalTampilan } from '@/utils/dateHelper'
import { DECIMAL_PLACES, formatMataUang, keDecimal } from '@/utils/decimalHelper'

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

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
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

function ambilStatusAman(status) {
  const bersih = String(status ?? '').trim()
  return bersih || '-'
}

function ambilNilaiAngka(nilai) {
  if (isKosong(nilai)) {
    return null
  }
  try {
    const dec = keDecimal(nilai, 'Nilai')
    return dec.isFinite() ? dec.toNumber() : null
  } catch {
    return null
  }
}

async function muatSemuaData() {
  statusMuatTransaksi.value = 'memuat'
  statusMuatModal.value = 'memuat'
  statusMuatConfig.value = 'memuat'
  errorTransaksi.value = ''
  errorModal.value = ''
  errorConfig.value = ''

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
  () =>
    statusMuatTransaksi.value === 'memuat' &&
    !forexStore.sudahDimuat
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
</script>

<template>
  <div class="max-w-7xl mx-auto p-4 sm:p-6 space-y-6 text-[#F8FAFC]">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
      <div>
        <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">Dashboard Analitik Forex</h2>
        <p class="text-xs text-[#94A3B8] mt-0.5">
          Ringkasan performa terealisasi (USD), agregasi saldo broker, dan riwayat posisi tanpa harga live
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          @click="muatSemuaData"
          :disabled="statusMuatTransaksi === 'memuat'"
          class="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#1E293B] bg-[#172033] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#6366F1]/50 disabled:opacity-50 transition cursor-pointer"
        >
          {{ statusMuatTransaksi === 'memuat' ? 'Memuat...' : 'Muat Ulang' }}
        </button>
        <RouterLink
          :to="{ name: 'forex-input' }"
          class="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#6366F1] hover:bg-[#6366F1]/90 text-white transition shadow-lg shadow-[#6366F1]/20"
        >
          + Catat Transaksi
        </RouterLink>
      </div>
    </div>

    <div v-if="sedangMemuatAwal" class="space-y-6 animate-pulse">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="h-28 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-28 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-28 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      </div>
      <div class="h-44 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      <div class="h-64 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
    </div>

    <div
      v-else-if="statusMuatTransaksi === 'gagal'"
      class="p-6 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl space-y-3"
    >
      <p class="text-sm font-semibold text-[#EF4444]">Gagal memuat data transaksi Forex</p>
      <p class="text-xs text-[#EF4444]/90">{{ errorTransaksi }}</p>
      <button
        type="button"
        @click="muatSemuaData"
        class="px-4 py-1.5 rounded-lg bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-xs font-semibold text-[#F8FAFC] transition cursor-pointer"
      >
        Coba Lagi
      </button>
    </div>

    <template v-else>
      <div
        v-if="statusMuatTransaksi === 'gagal' || (statusMuatConfig === 'gagal' && errorConfig)"
        class="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg text-xs text-[#F59E0B] flex flex-wrap items-center justify-between gap-2"
      >
        <span>
          Konfigurasi fee gagal dimuat ({{ errorConfig }}). Broker aktif yang belum memiliki transaksi atau mutasi modal sementara tidak ditampilkan.
        </span>
        <button
          type="button"
          @click="muatUlangConfigSaja"
          class="px-2.5 py-1 rounded bg-[#F59E0B]/20 text-[#F8FAFC] font-medium hover:bg-[#F59E0B]/30 transition cursor-pointer"
        >
          Muat Ulang Config
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg">
          <div class="flex justify-between items-start gap-2">
            <span class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Net Profit / Loss (Closed)
            </span>
            <span
              class="px-2 py-0.5 text-[10px] font-mono font-bold rounded shrink-0"
              :class="
                ringkasan.totalProfitLoss >= 0
                  ? 'bg-[#22C55E]/10 text-[#22C55E]'
                  : 'bg-[#EF4444]/10 text-[#EF4444]'
              "
            >
              {{ ringkasan.totalProfitLoss >= 0 ? 'PROFIT' : 'LOSS' }}
            </span>
          </div>
          <p
            class="text-2xl font-bold font-mono mt-3 tracking-tight"
            :class="ringkasan.totalProfitLoss >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
          >
            {{ formatUsdBertanda(ringkasan.totalProfitLoss) }}
          </p>
          <p class="text-[11px] font-mono text-[#94A3B8] mt-1">
            {{ ringkasan.jumlahClosed }} closed | Total Swap: {{ formatUsdBertanda(forexStore.totalSwapClosed) }}
          </p>
        </div>

        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg">
          <div class="flex justify-between items-start gap-2">
            <span class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Win Rate (Closed)
            </span>
            <span class="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-[#06B6D4]/10 text-[#06B6D4] shrink-0">
              EKSEKUSI
            </span>
          </div>
          <p class="text-2xl font-bold font-mono text-[#F8FAFC] mt-3 tracking-tight">
            {{ ringkasan.winRate.toFixed(2) }}%
          </p>
          <p class="text-[11px] font-mono text-[#94A3B8] mt-1">
            {{ ringkasan.jumlahMenang }}W / {{ ringkasan.jumlahKalah }}L / {{ ringkasan.jumlahImpas }}BE
          </p>
        </div>

        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg">
          <div class="flex justify-between items-start gap-2">
            <span class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Posisi Open & Margin
            </span>
            <span class="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-[#6366F1]/10 text-[#6366F1] shrink-0">
              {{ ringkasan.jumlahOpen }} OPEN
            </span>
          </div>
          <p class="text-2xl font-bold font-mono text-[#F8FAFC] mt-3 tracking-tight">
            {{ formatUsdAman(ringkasan.totalModalTerikatOpen) }}
          </p>
          <p class="text-[11px] font-mono text-[#94A3B8] mt-1">
            Fee Entry Open: {{ formatUsdAman(ringkasan.totalFeeEntryOpen) }} (margin kosong = $0.00)
          </p>
        </div>
      </div>

      <div
        v-if="semuaPeringatanIntegritas.length > 0"
        class="p-4 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-xl space-y-1.5"
      >
        <p class="text-xs font-semibold uppercase tracking-wider text-[#F59E0B]">
          Catatan Integritas Data
        </p>
        <ul class="text-xs text-[#F59E0B]/90 list-disc list-inside space-y-0.5">
          <li v-for="pesan in semuaPeringatanIntegritas" :key="pesan">{{ pesan }}</li>
        </ul>
      </div>

      <div class="bg-[#172033] rounded-xl border border-[#1E293B] shadow-lg overflow-hidden">
        <div class="px-5 py-4 border-b border-[#1E293B] bg-[#0B1120]/40 flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Distribusi Saldo Akun Broker Forex (USD)
          </h3>
          <div class="flex items-center gap-3 text-[11px] font-mono">
            <span v-if="statusMuatModal === 'sukses'" class="text-[#94A3B8]">
              {{ breakdownBrokerForex.length }} AKUN
            </span>
            <RouterLink
              :to="{ name: 'modal-broker' }"
              class="text-[#06B6D4] hover:underline font-sans font-medium"
            >
              Kelola Modal
            </RouterLink>
          </div>
        </div>

        <div v-if="statusMuatModal === 'memuat'" class="p-6 text-center text-xs font-mono text-[#94A3B8]">
          Memuat ringkasan modal broker...
        </div>

        <div
          v-else-if="statusMuatModal === 'gagal'"
          class="p-5 bg-[#EF4444]/10 text-xs text-[#EF4444] flex flex-wrap items-center justify-between gap-3"
        >
          <span>Gagal memuat data Modal_Broker: {{ errorModal }}</span>
          <button
            type="button"
            @click="muatUlangModalSaja"
            class="px-3 py-1 rounded bg-[#EF4444]/20 hover:bg-[#EF4444]/30 text-[#F8FAFC] font-medium transition cursor-pointer"
          >
            Muat Ulang Modal
          </button>
        </div>

        <div v-else class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-[#1E293B] bg-[#0B1120]/20 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                <th class="py-3 px-5">Broker</th>
                <th class="py-3 px-5 text-right">Saldo Terealisasi</th>
                <th class="py-3 px-5 text-right">Modal Terikat Open</th>
                <th class="py-3 px-5 text-right">Kas Tersedia</th>
                <th class="py-3 px-5 text-right">Open / Closed</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1E293B]/60 text-xs font-mono">
              <tr
                v-for="item in breakdownBrokerForex"
                :key="item.kunci"
                class="hover:bg-[#1E293B]/40 transition-colors"
              >
                <td class="py-3 px-5 font-sans font-semibold text-[#F8FAFC]">
                  {{ item.nama_broker }}
                </td>
                <td class="py-3 px-5 text-right text-[#F8FAFC]">
                  {{ formatUsdAman(item.saldoTerealisasi) }}
                </td>
                <td class="py-3 px-5 text-right text-[#94A3B8]">
                  {{ formatUsdAman(item.modalTerikatOpen) }}
                </td>
                <td
                  class="py-3 px-5 text-right font-bold"
                  :class="item.kasTersedia >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
                >
                  {{ formatUsdAman(item.kasTersedia) }}
                </td>
                <td class="py-3 px-5 text-right text-[#94A3B8]">
                  {{ item.jumlahOpen }} / {{ item.jumlahClosed }}
                </td>
              </tr>
            </tbody>
          </table>

          <div
            v-if="breakdownBrokerForex.length === 0"
            class="p-8 text-center text-xs text-[#94A3B8] font-mono"
          >
            BELUM ADA DATA MODAL ATAU BROKER FOREX
          </div>
        </div>
      </div>

      <div class="bg-[#172033] rounded-xl border border-[#1E293B] shadow-lg overflow-hidden">
        <div class="px-5 py-4 border-b border-[#1E293B] bg-[#0B1120]/40 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Jurnal Riwayat Transaksi Forex
            </h3>
            <span class="text-[11px] font-mono text-[#94A3B8]">
              Menampilkan {{ transaksiTerfilter.length }} dari {{ forexStore.daftarTransaksi.length }} entri
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <select
              v-model="filterStatus"
              aria-label="Filter status posisi"
              class="bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#6366F1]"
            >
              <option value="Semua">Semua Status</option>
              <option value="Open">Open</option>
              <option value="Closed">Closed</option>
            </select>

            <select
              v-model="filterArah"
              aria-label="Filter arah posisi"
              class="bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#6366F1]"
            >
              <option value="Semua">Semua Arah</option>
              <option value="Long">Long</option>
              <option value="Short">Short</option>
            </select>

            <select
              v-model="filterBroker"
              aria-label="Filter broker forex"
              class="bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#6366F1]"
            >
              <option value="Semua">Semua Broker</option>
              <option v-for="nama in daftarBrokerFilter" :key="nama" :value="nama">
                {{ nama }}
              </option>
            </select>

            <input
              v-model="pencarianPair"
              type="text"
              placeholder="Cari pair (mis. EURUSD)"
              aria-label="Cari simbol pair"
              class="bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] font-mono uppercase"
            />

            <button
              type="button"
              @click="resetFilter"
              :disabled="!adaFilterAktif"
              class="px-3 py-1.5 rounded-lg border border-[#1E293B] text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#6366F1]/50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-[#1E293B] bg-[#0B1120]/20 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                <th class="py-3 px-4">Tanggal</th>
                <th class="py-3 px-4">Pair & Broker</th>
                <th class="py-3 px-4">Arah / Status</th>
                <th class="py-3 px-4">Lot & Harga</th>
                <th class="py-3 px-4 text-right">Fee / Swap / Margin</th>
                <th class="py-3 px-4 text-right">Net PnL & RRR</th>
                <th class="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1E293B]/60 text-xs font-mono">
              <tr
                v-for="(tx, idx) in transaksiTerfilter"
                :key="tx.id_transaksi || `row-${idx}`"
                class="hover:bg-[#1E293B]/40 transition-colors align-top"
              >
                <td class="py-3 px-4 text-[#94A3B8] whitespace-nowrap">
                  {{ formatTanggalAman(tx.tanggal) }}
                </td>

                <td class="py-3 px-4">
                  <span class="px-1.5 py-0.5 rounded bg-[#0B1120] border border-[#1E293B] text-[#06B6D4] font-bold">
                    {{ tx.pair || '-' }}
                  </span>
                  <p class="text-[11px] font-sans text-[#94A3B8] mt-1">
                    {{ tx.broker || '-' }}
                  </p>
                  <p
                    v-if="tx.catatan"
                    :title="String(tx.catatan)"
                    class="text-[10px] font-sans text-[#94A3B8]/80 mt-0.5 max-w-[180px] truncate"
                  >
                    {{ tx.catatan }}
                  </p>
                </td>

                <td class="py-3 px-4 whitespace-nowrap space-y-1">
                  <div>
                    <span
                      class="px-2 py-0.5 text-[10px] rounded font-bold"
                      :class="
                        ambilArahAman(tx.arah) === 'LONG'
                          ? 'bg-[#22C55E]/10 text-[#22C55E]'
                          : ambilArahAman(tx.arah) === 'SHORT'
                            ? 'bg-[#EF4444]/10 text-[#EF4444]'
                            : 'bg-[#1E293B] text-[#94A3B8]'
                      "
                    >
                      {{ ambilArahAman(tx.arah) }}
                    </span>
                  </div>
                  <div>
                    <span
                      class="px-2 py-0.5 text-[10px] rounded font-bold"
                      :class="
                        ambilStatusAman(tx.status) === 'Closed'
                          ? 'bg-[#6366F1]/10 text-[#6366F1]'
                          : 'bg-[#06B6D4]/10 text-[#06B6D4]'
                      "
                    >
                      {{ ambilStatusAman(tx.status).toUpperCase() }}
                    </span>
                  </div>
                </td>

                <td class="py-3 px-4 whitespace-nowrap">
                  <p class="text-[#F8FAFC] font-semibold">
                    {{ formatAngkaAman(tx.lot, 2) }} lot
                    <span v-if="!isKosong(tx.contract_size)" class="text-[10px] text-[#94A3B8] font-normal">
                      (CS {{ formatAngkaAman(tx.contract_size, 4) }})
                    </span>
                  </p>
                  <p class="text-[11px] text-[#94A3B8] mt-0.5">
                    Entry {{ formatAngkaAman(tx.harga_entry, DECIMAL_PLACES.forex) }}
                    <span v-if="ambilStatusAman(tx.status) === 'Closed'">
                      -> {{ formatAngkaAman(tx.harga_exit, DECIMAL_PLACES.forex) }}
                    </span>
                  </p>
                  <p class="text-[10px] text-[#94A3B8]/80 mt-0.5">
                    SL {{ formatAngkaAman(tx.stop_loss, DECIMAL_PLACES.forex) }} | TP {{ formatAngkaAman(tx.take_profit, DECIMAL_PLACES.forex) }}
                  </p>
                </td>

                <td class="py-3 px-4 text-right whitespace-nowrap">
                  <p class="text-[#F8FAFC]">Fee: {{ formatUsdAman(tx.fee_entry) }}</p>
                  <p
                    class="text-[11px] mt-0.5"
                    :class="
                      (ambilNilaiAngka(tx.swap) ?? 0) > 0
                        ? 'text-[#22C55E]'
                        : (ambilNilaiAngka(tx.swap) ?? 0) < 0
                          ? 'text-[#EF4444]'
                          : 'text-[#94A3B8]'
                    "
                  >
                    Swap: {{ isKosong(tx.swap) ? '$0.00' : formatUsdBertanda(tx.swap) }}
                  </p>
                  <p class="text-[10px] text-[#94A3B8] mt-0.5">
                    Margin: {{ isKosong(tx.modal_margin) ? '-' : formatUsdAman(tx.modal_margin) }}
                  </p>
                </td>

                <td class="py-3 px-4 text-right whitespace-nowrap">
                  <template v-if="ambilStatusAman(tx.status) === 'Closed'">
                    <p
                      class="font-bold"
                      :class="
                        ambilNilaiAngka(tx.profit_loss_nominal) === null
                          ? 'text-[#94A3B8]'
                          : ambilNilaiAngka(tx.profit_loss_nominal) >= 0
                            ? 'text-[#22C55E]'
                            : 'text-[#EF4444]'
                      "
                    >
                      {{ formatUsdBertanda(tx.profit_loss_nominal) }}
                    </p>
                    <p
                      v-if="formatPersenBertanda(tx.profit_loss_persen)"
                      class="text-[10px] text-[#94A3B8] mt-0.5"
                    >
                      {{ formatPersenBertanda(tx.profit_loss_persen) }} margin
                    </p>
                  </template>
                  <template v-else>
                    <p class="text-[#06B6D4] text-[11px] font-semibold">Menunggu Tutup</p>
                  </template>
                  <p class="text-[10px] text-[#06B6D4] mt-0.5">
                    RRR 1 : {{ formatAngkaAman(tx.risk_reward_ratio, 2) }}
                  </p>
                </td>

                <td class="py-3 px-4 text-right whitespace-nowrap">
                  <div v-if="tx.id_transaksi" class="inline-flex items-center gap-1.5 font-sans">
                    <RouterLink
                      v-if="ambilStatusAman(tx.status) === 'Open'"
                      :to="{
                        name: 'forex-input',
                        query: { edit: tx.id_transaksi, aksi: 'tutup' },
                      }"
                      class="px-2.5 py-1 rounded bg-[#06B6D4]/15 border border-[#06B6D4]/30 text-[#06B6D4] hover:bg-[#06B6D4]/25 text-[11px] font-semibold transition"
                    >
                      Tutup
                    </RouterLink>
                    <RouterLink
                      :to="{
                        name: 'forex-input',
                        query: { edit: tx.id_transaksi },
                      }"
                      class="px-2.5 py-1 rounded border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#6366F1]/50 text-[11px] font-medium transition"
                    >
                      Edit
                    </RouterLink>
                  </div>
                  <span v-else class="text-[10px] text-[#94A3B8]">-</span>
                </td>
              </tr>
            </tbody>
          </table>

          <div
            v-if="transaksiTerfilter.length === 0"
            class="p-8 text-center text-xs text-[#94A3B8] font-mono"
          >
            {{
              forexStore.daftarTransaksi.length === 0
                ? 'BELUM ADA TRANSAKSI FOREX TERCATAT'
                : 'TIDAK ADA TRANSAKSI YANG SESUAI FILTER'
            }}
          </div>
        </div>
      </div>
    </template>
  </div>
</template>