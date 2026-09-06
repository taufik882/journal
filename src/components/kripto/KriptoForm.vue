<script setup>
import { ref, computed } from 'vue'
import { useKriptoStore } from '@/stores/kriptoStore'
import FieldLabel from '@/components/common/FieldLabel.vue'
import {
  hitungEstimasiJumlahKoin,
  hitungRiskRewardRatio,
  formatKeAngka,
  formatMataUang,
  DECIMAL_PLACES,
} from '@/utils/decimalHelper'
import Decimal from 'decimal.js'

const kriptoStore = useKriptoStore()

const form = ref({
  tanggal: new Date().toISOString().slice(0, 10),
  koin: '',
  broker: '',
  arah: 'Long',
  nominal_rupiah: null,
  harga_entry: null,
  stop_loss: null,
  take_profit: null,
  harga_exit: null,
  fee_entry: 0,
  fee_exit: 0,
  catatan: '',
})

const pesanSukses = ref(false)

const validasiForm = computed(() => {
  const errors = []

  if (!form.value.koin.trim()) errors.push('Nama koin wajib diisi')
  if (!form.value.broker.trim()) errors.push('Exchange wajib diisi')
  if (!form.value.nominal_rupiah || form.value.nominal_rupiah <= 0) errors.push('Nominal harus lebih dari 0')
  if (!form.value.harga_entry || form.value.harga_entry <= 0) errors.push('Harga entry harus lebih dari 0')
  if (!form.value.harga_exit || form.value.harga_exit <= 0) errors.push('Harga exit harus lebih dari 0')
  if (!form.value.stop_loss || form.value.stop_loss <= 0) errors.push('Stop loss harus lebih dari 0')
  if (!form.value.take_profit || form.value.take_profit <= 0) errors.push('Take profit harus lebih dari 0')

  return errors
})

const formValid = computed(() => validasiForm.value.length === 0)

const previewEstimasiJumlahKoin = computed(() => {
  if (!formValid.value) return null

  const hasil = hitungEstimasiJumlahKoin(form.value.nominal_rupiah, form.value.harga_entry)
  return formatKeAngka(hasil, DECIMAL_PLACES.kripto)
})

/**
 * Preview profit di form ini menduplikasi sebagian kecil logika
 * hitungProfitKripto dari store, karena fungsi tersebut sengaja
 * tidak diekspor sebagai utilitas publik (ia menyatu erat dengan
 * konteks penyimpanan di kriptoStore). Duplikasi kecil ini
 * diterima sebagai trade off untuk menjaga preview form tetap
 * reaktif tanpa memanggil store secara async berulang kali.
 */
const previewProfitNominal = computed(() => {
  if (!formValid.value) return null

  const entry = new Decimal(form.value.harga_entry)
  const exit = new Decimal(form.value.harga_exit)
  const jumlah = new Decimal(previewEstimasiJumlahKoin.value)
  const fee = new Decimal(form.value.fee_entry || 0).plus(form.value.fee_exit || 0)

  const hasil = form.value.arah === 'Long'
    ? exit.minus(entry).times(jumlah).minus(fee)
    : entry.minus(exit).times(jumlah).minus(fee)

  return formatKeAngka(hasil, 2)
})

const previewRiskRewardRatio = computed(() => {
  if (!formValid.value) return null

  const hasil = hitungRiskRewardRatio(
    form.value.arah,
    form.value.harga_entry,
    form.value.stop_loss,
    form.value.take_profit
  )

  return formatKeAngka(hasil, 2)
})

async function handleSubmit() {
  if (!formValid.value) return

  const berhasil = await kriptoStore.simpanTransaksiBaru(form.value)

  if (berhasil) {
    resetForm()
    pesanSukses.value = true
    setTimeout(() => { pesanSukses.value = false }, 3000)
  }
}

function resetForm() {
  form.value = {
    tanggal: new Date().toISOString().slice(0, 10),
    koin: '',
    broker: '',
    arah: 'Long',
    nominal_rupiah: null,
    harga_entry: null,
    stop_loss: null,
    take_profit: null,
    harga_exit: null,
    fee_entry: 0,
    fee_exit: 0,
    catatan: '',
  }
}
</script>

<template>
  <form @submit.prevent="handleSubmit" class="max-w-4xl mx-auto p-6 bg-[#172033] border border-[#1E293B] rounded-xl shadow-2xl space-y-6 text-[#F8FAFC]">
    
    <!-- Header Komponen -->
    <div class="flex items-center justify-between border-b border-[#1E293B] pb-4">
      <div>
        <h2 class="text-xl font-bold tracking-tight text-[#F8FAFC]">Input Transaksi Kripto</h2>
        <p class="text-xs text-[#94A3B8] mt-0.5">Terminal pencatatan posisi koin digital, alokasi modal Rupiah, dan estimasi unit</p>
      </div>
      <span class="px-2.5 py-1 text-xs font-mono font-semibold rounded bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/20">
        {{ form.arah.toUpperCase() }}
      </span>
    </div>

    <!-- Seksi 1: Metadata Aset & Exchange -->
    <div class="space-y-3">
      <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Informasi Aset Digital & Exchange</h3>
      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div>
          <FieldLabel label="Tanggal" keterangan="Tanggal saat transaksi dieksekusi." />
          <input 
            v-model="form.tanggal" 
            type="date" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition" 
          />
        </div>

        <div>
          <FieldLabel label="Koin" keterangan="Nama atau kode koin yang diperdagangkan, contoh BTC, ETH." />
          <input 
            v-model="form.koin" 
            type="text" 
            placeholder="BTC" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono uppercase font-bold tracking-wide transition" 
          />
        </div>

        <div>
          <FieldLabel label="Exchange" keterangan="Nama exchange tempat transaksi ini dieksekusi." />
          <input 
            v-model="form.broker" 
            type="text" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition" 
          />
        </div>

        <div>
          <FieldLabel label="Arah Posisi" keterangan="Long berarti membeli mengharapkan harga naik, Short berarti menjual mengharapkan harga turun." />
          <select 
            v-model="form.arah" 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
          >
            <option value="Long">Long</option>
            <option value="Short">Short</option>
          </select>
        </div>
      </div>
    </div>

    <!-- Seksi 2: Modal & Parameter Eksekusi Harga -->
    <div class="space-y-3">
      <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Alokasi Modal & Parameter Harga (IDR)</h3>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <FieldLabel label="Nominal Modal (Rp)" keterangan="Jumlah modal Rupiah yang dipakai untuk membeli koin ini. Jumlah koin dihitung otomatis oleh sistem, tidak perlu diinput manual." />
          <input 
            v-model.number="form.nominal_rupiah" 
            type="number" 
            min="0" 
            step="1000" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition" 
          />
        </div>

        <div>
          <FieldLabel label="Harga Entry" keterangan="Harga koin per unit saat Anda masuk posisi, dalam Rupiah." />
          <input 
            v-model.number="form.harga_entry" 
            type="number" 
            min="0" 
            step="0.00000001" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition" 
          />
        </div>

        <div>
          <FieldLabel label="Harga Exit" keterangan="Harga koin per unit saat Anda benar benar keluar dari posisi." />
          <input 
            v-model.number="form.harga_exit" 
            type="number" 
            min="0" 
            step="0.00000001" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition" 
          />
        </div>
      </div>
    </div>

    <!-- Seksi 3: Manajemen Risiko & Biaya Exchange -->
    <div class="space-y-3">
      <h3 class="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">Manajemen Risiko & Biaya Transaksi</h3>
      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div>
          <FieldLabel label="Stop Loss" keterangan="Harga batas kerugian yang ditetapkan sebelum masuk posisi." />
          <input 
            v-model.number="form.stop_loss" 
            type="number" 
            min="0" 
            step="0.00000001" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#EF4444] focus:outline-none focus:border-[#EF4444] focus:ring-1 focus:ring-[#EF4444] font-mono transition" 
          />
        </div>

        <div>
          <FieldLabel label="Take Profit" keterangan="Harga target keuntungan yang ditetapkan sebelum masuk posisi." />
          <input 
            v-model.number="form.take_profit" 
            type="number" 
            min="0" 
            step="0.00000001" 
            required 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#22C55E] focus:outline-none focus:border-[#22C55E] focus:ring-1 focus:ring-[#22C55E] font-mono transition" 
          />
        </div>

        <div>
          <FieldLabel label="Fee Entry (IDR)" keterangan="Biaya transaksi saat membeli, dalam Rupiah." />
          <input 
            v-model.number="form.fee_entry" 
            type="number" 
            min="0" 
            step="100" 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition" 
          />
        </div>

        <div>
          <FieldLabel label="Fee Exit (IDR)" keterangan="Biaya transaksi saat menjual, dalam Rupiah." />
          <input 
            v-model.number="form.fee_exit" 
            type="number" 
            min="0" 
            step="100" 
            class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] font-mono transition" 
          />
        </div>
      </div>
    </div>

    <!-- Seksi 4: Panel Preview Kalkulasi Real-Time -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#0B1120] p-4 rounded-lg border border-[#1E293B]">
      <div>
        <FieldLabel label="Estimasi Jumlah Koin" keterangan="Dihitung dari nominal Rupiah dibagi harga entry, murni informatif untuk audit." />
        <div class="mt-1 px-3 py-2 bg-[#172033] border border-[#1E293B] rounded-lg text-[#F59E0B] font-mono font-bold text-sm tracking-tight truncate">
          {{ previewEstimasiJumlahKoin !== null ? previewEstimasiJumlahKoin : '-' }}
        </div>
      </div>

      <div>
        <FieldLabel label="Estimasi Profit / Loss" keterangan="Dihitung dari selisih harga exit dan entry, dikali estimasi jumlah koin, dikurangi total fee." />
        <div 
          class="mt-1 px-3 py-2 bg-[#172033] border rounded-lg font-mono font-bold text-sm transition flex items-center justify-between"
          :class="[
            previewProfitNominal === null 
              ? 'border-[#1E293B] text-[#94A3B8]' 
              : Number(previewProfitNominal) >= 0 
                ? 'border-[#22C55E]/30 text-[#22C55E] bg-[#22C55E]/5' 
                : 'border-[#EF4444]/30 text-[#EF4444] bg-[#EF4444]/5'
          ]"
        >
          <span class="truncate">{{ previewProfitNominal !== null ? formatMataUang(previewProfitNominal, 'IDR') : '-' }}</span>
          <span v-if="previewProfitNominal !== null" class="text-[10px] font-normal ml-1">
            {{ Number(previewProfitNominal) >= 0 ? 'PROFIT' : 'LOSS' }}
          </span>
        </div>
      </div>

      <div>
        <FieldLabel label="Risk to Reward Ratio" keterangan="Perbandingan potensi kerugian terhadap potensi keuntungan." />
        <div class="mt-1 px-3 py-2 bg-[#172033] border border-[#1E293B] rounded-lg text-[#06B6D4] font-mono font-bold text-sm">
          {{ previewRiskRewardRatio !== null ? `1 : ${previewRiskRewardRatio}` : '-' }}
        </div>
      </div>
    </div>

    <!-- Catatan Strategi -->
    <div>
      <FieldLabel label="Catatan Strategi" keterangan="Catatan bebas terkait konteks transaksi ini." />
      <textarea 
        v-model="form.catatan" 
        rows="3" 
        placeholder="Alasan teknikal/on-chain analysis, sentiment pasar, atau narasi sektor..."
        class="w-full mt-1 bg-[#0B1120] border border-[#1E293B] rounded-lg p-3 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/40 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition"
      ></textarea>
    </div>

    <!-- Peringatan Validasi dan Feedback Status -->
    <div v-if="validasiForm.length > 0" class="p-3 bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg space-y-1">
      <p class="text-xs font-semibold text-[#EF4444]">Lengkapi parameter transaksi kripto berikut:</p>
      <ul class="text-xs text-[#EF4444]/80 list-disc list-inside space-y-0.5">
        <li v-for="pesan in validasiForm" :key="pesan">{{ pesan }}</li>
      </ul>
    </div>

    <div v-if="kriptoStore.pesanError" class="p-3 bg-[#EF4444]/10 border border-[#EF4444]/20 rounded-lg text-xs text-[#EF4444]">
      {{ kriptoStore.pesanError }}
    </div>

    <div v-if="pesanSukses" class="p-3 bg-[#22C55E]/10 border border-[#22C55E]/20 rounded-lg text-xs text-[#22C55E] font-semibold flex items-center justify-between">
      <span>Transaksi kripto berhasil disimpan ke jurnal.</span>
    </div>

    <!-- Tombol Submit -->
    <button
      type="submit"
      :disabled="!formValid || kriptoStore.sedangMenyimpan"
      class="w-full bg-[#6366F1] hover:bg-[#6366F1]/90 text-white font-semibold rounded-lg py-2.5 text-sm transition shadow-lg shadow-[#6366F1]/20 disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none flex items-center justify-center gap-2"
    >
      <span v-if="kriptoStore.sedangMenyimpan" class="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span>
      <span>{{ kriptoStore.sedangMenyimpan ? 'Menyimpan Eksekusi...' : 'Simpan Transaksi Kripto' }}</span>
    </button>

  </form>
</template>