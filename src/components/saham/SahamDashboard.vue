<script setup>
import { onMounted, computed } from 'vue'
import { useSahamStore } from '@/stores/sahamStore'
import { useModalBrokerStore } from '@/stores/modalBrokerStore'
import { formatMataUang } from '@/utils/decimalHelper'

const sahamStore = useSahamStore()
const modalBrokerStore = useModalBrokerStore()

onMounted(async () => {
  await Promise.all([
    sahamStore.ambilDaftarTransaksi(),
    modalBrokerStore.ambilDaftarModal(),
  ])
})

/**
 * Breakdown saldo berjalan per broker, dihitung dari saldo awal
 * ditambah akumulasi profit/loss seluruh transaksi Closed pada broker terkait.
 * Ini murni turunan (derived state), tidak disimpan statis di mana pun,
 * sesuai rancangan Fase 1 untuk menghindari inkonsistensi data.
 */
const breakdownSaldoBroker = computed(() => {
  const namaBrokerUnik = [
    ...new Set(sahamStore.daftarTransaksi.map((transaksi) => transaksi.broker)),
  ]

  return namaBrokerUnik.map((namaBroker) => {
    const saldoAwal = modalBrokerStore.ambilSaldoAwal(namaBroker, 'Saham')

    const totalProfitBroker = sahamStore.daftarTransaksi
      .filter((transaksi) => transaksi.broker === namaBroker)
      .reduce((total, transaksi) => total + Number(transaksi.profit_loss_nominal || 0), 0)

    return {
      namaBroker,
      saldoAwal,
      totalProfit: totalProfitBroker,
      saldoSaatIni: saldoAwal + totalProfitBroker,
    }
  })
})

/**
 * Transaksi diurutkan dari yang terbaru, agar riwayat paling relevan
 * tampil paling atas tanpa mengubah data asli di store.
 */
const transaksiTerurut = computed(() => {
  return [...sahamStore.daftarTransaksi].sort(
    (a, b) => new Date(b.tanggal) - new Date(a.tanggal)
  )
})
</script>

<template>
  <div class="max-w-7xl mx-auto p-4 sm:p-6 space-y-6 text-[#F8FAFC]">
    
    <!-- Header Terminal Dashboard -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
      <div>
        <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">Dashboard Analitik Saham</h2>
        <p class="text-xs text-[#94A3B8] mt-0.5">Ringkasan performa portofolio dan pemantauan riwayat eksekusi</p>
      </div>
      <div class="flex items-center gap-2">
        <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono bg-[#22C55E]/10 text-[#22C55E] border border-[#22C55E]/20">
          <span class="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse"></span>
          LIVE MARKET DATA
        </span>
      </div>
    </div>

    <!-- Skeleton Loading State -->
    <div v-if="sahamStore.sedangMemuat || modalBrokerStore.sedangMemuat" class="space-y-6 animate-pulse">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div class="h-28 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
        <div class="h-28 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      </div>
      <div class="h-48 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
      <div class="h-64 bg-[#172033] rounded-xl border border-[#1E293B]"></div>
    </div>

    <template v-else>
      <!-- Metrik Utama (Summary Cards) -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        
        <!-- Kartu Total Profit / Loss -->
        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg relative overflow-hidden">
          <div class="flex justify-between items-start">
            <span class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Total Net Profit / Loss</span>
            <span 
              class="px-2 py-0.5 text-[10px] font-mono font-bold rounded"
              :class="sahamStore.totalProfitLoss >= 0 ? 'bg-[#22C55E]/10 text-[#22C55E]' : 'bg-[#EF4444]/10 text-[#EF4444]'"
            >
              {{ sahamStore.totalProfitLoss >= 0 ? 'NET PROFIT' : 'NET LOSS' }}
            </span>
          </div>
          <p
            class="text-2xl sm:text-3xl font-bold font-mono mt-3 tracking-tight"
            :class="sahamStore.totalProfitLoss >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
          >
            {{ formatMataUang(sahamStore.totalProfitLoss, 'IDR') }}
          </p>
        </div>

        <!-- Kartu Win Rate -->
        <div class="bg-[#172033] p-5 rounded-xl border border-[#1E293B] shadow-lg relative overflow-hidden">
          <div class="flex justify-between items-start">
            <span class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Win Rate Posisi</span>
            <span class="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-[#06B6D4]/10 text-[#06B6D4]">
              STATISTIK EKSEKUSI
            </span>
          </div>
          <div class="flex items-baseline gap-2 mt-3">
            <p class="text-2xl sm:text-3xl font-bold font-mono text-[#F8FAFC] tracking-tight">
              {{ sahamStore.winRate.toFixed(1) }}%
            </p>
            <span class="text-xs text-[#94A3B8] font-mono">probabilitas menang</span>
          </div>
        </div>

      </div>

      <!-- Tabel Breakdown Saldo Broker -->
      <div class="bg-[#172033] rounded-xl border border-[#1E293B] shadow-lg overflow-hidden">
        <div class="px-5 py-4 border-b border-[#1E293B] bg-[#0B1120]/40 flex items-center justify-between">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Distribusi Saldo & Akumulasi per Broker</h3>
          <span class="text-[10px] font-mono text-[#94A3B8]">{{ breakdownSaldoBroker.length }} BROKER TERHUBUNG</span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-[#1E293B] bg-[#0B1120]/20 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                <th class="py-3 px-5">Broker</th>
                <th class="py-3 px-5 text-right">Saldo Awal</th>
                <th class="py-3 px-5 text-right">Profit / Loss</th>
                <th class="py-3 px-5 text-right">Saldo Saat Ini</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1E293B]/60 text-xs font-mono">
              <tr 
                v-for="item in breakdownSaldoBroker" 
                :key="item.namaBroker" 
                class="hover:bg-[#1E293B]/40 transition-colors"
              >
                <td class="py-3 px-5 font-sans font-semibold text-[#F8FAFC]">{{ item.namaBroker }}</td>
                <td class="py-3 px-5 text-right text-[#94A3B8]">{{ formatMataUang(item.saldoAwal, 'IDR') }}</td>
                <td
                  class="py-3 px-5 text-right font-bold"
                  :class="item.totalProfit >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
                >
                  {{ formatMataUang(item.totalProfit, 'IDR') }}
                </td>
                <td class="py-3 px-5 text-right font-bold text-[#F8FAFC]">{{ formatMataUang(item.saldoSaatIni, 'IDR') }}</td>
              </tr>
            </tbody>
          </table>

          <div v-if="breakdownSaldoBroker.length === 0" class="p-8 text-center text-xs text-[#94A3B8] font-mono">
            TIDAK ADA DATA BROKER TERSEDIA
          </div>
        </div>
      </div>

      <!-- Tabel Riwayat Transaksi -->
      <div class="bg-[#172033] rounded-xl border border-[#1E293B] shadow-lg overflow-hidden">
        <div class="px-5 py-4 border-b border-[#1E293B] bg-[#0B1120]/40 flex items-center justify-between">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Jurnal Riwayat Transaksi Terakhir</h3>
          <span class="text-[10px] font-mono text-[#94A3B8]">{{ transaksiTerurut.length }} ENTRI</span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-[#1E293B] bg-[#0B1120]/20 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                <th class="py-3 px-4">Tanggal</th>
                <th class="py-3 px-4">Ticker</th>
                <th class="py-3 px-4">Broker</th>
                <th class="py-3 px-4">Arah</th>
                <th class="py-3 px-4 text-right">Lot</th>
                <th class="py-3 px-4 text-right">Profit / Loss</th>
                <th class="py-3 px-4 text-right">RRR</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1E293B]/60 text-xs font-mono">
              <tr 
                v-for="transaksi in transaksiTerurut" 
                :key="transaksi.id_transaksi" 
                class="hover:bg-[#1E293B]/40 transition-colors"
              >
                <td class="py-3 px-4 text-[#94A3B8]">{{ transaksi.tanggal }}</td>
                <td class="py-3 px-4 font-bold text-[#F8FAFC]">
                  <span class="px-1.5 py-0.5 rounded bg-[#0B1120] border border-[#1E293B]">{{ transaksi.ticker }}</span>
                </td>
                <td class="py-3 px-4 text-[#94A3B8] font-sans">{{ transaksi.broker }}</td>
                <td class="py-3 px-4">
                  <span 
                    class="px-2 py-0.5 text-[10px] rounded font-bold"
                    :class="transaksi.arah.toLowerCase() === 'long' ? 'bg-[#22C55E]/10 text-[#22C55E]' : 'bg-[#EF4444]/10 text-[#EF4444]'"
                  >
                    {{ transaksi.arah.toUpperCase() }}
                  </span>
                </td>
                <td class="py-3 px-4 text-right text-[#F8FAFC]">{{ transaksi.lot }}</td>
                <td
                  class="py-3 px-4 text-right font-bold"
                  :class="Number(transaksi.profit_loss_nominal) >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'"
                >
                  {{ formatMataUang(Number(transaksi.profit_loss_nominal), 'IDR') }}
                </td>
                <td class="py-3 px-4 text-right text-[#06B6D4] font-bold">1 : {{ transaksi.risk_reward_ratio }}</td>
              </tr>
            </tbody>
          </table>

          <div v-if="transaksiTerurut.length === 0" class="p-8 text-center text-xs text-[#94A3B8] font-mono">
            BELUM ADA TRANSAKSI TERCATAT
          </div>
        </div>
      </div>

    </template>
  </div>
</template>