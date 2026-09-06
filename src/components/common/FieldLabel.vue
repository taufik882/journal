<script setup>
import { ref } from 'vue'

defineProps({
  label: {
    type: String,
    required: true,
  },
  keterangan: {
    type: String,
    required: true,
  },
})

const tampilkanKeterangan = ref(false)

function toggleKeterangan() {
  tampilkanKeterangan.value = !tampilkanKeterangan.value
}

function tutupKeterangan() {
  tampilkanKeterangan.value = false
}
</script>

<template>
  <div class="relative flex items-center justify-between mb-1" @mouseleave="tutupKeterangan">
    <!-- Label Utama -->
    <label class="text-xs font-semibold text-[#94A3B8] tracking-wide select-none">
      {{ label }}
    </label>

    <!-- Tombol Indikator Informasi -->
    <button
      type="button"
      @click="toggleKeterangan"
      @mouseenter="tampilkanKeterangan = true"
      class="w-3.5 h-3.5 flex items-center justify-center rounded-full bg-[#1E293B] text-[#94A3B8] text-[10px] font-mono hover:bg-[#6366F1] hover:text-white transition-colors duration-150 focus:outline-none focus:ring-1 focus:ring-[#6366F1]"
      :aria-label="`Keterangan untuk ${label}`"
    >
      ?
    </button>

    <!-- Modal Popover Tooltip -->
    <Transition name="fade">
      <div
        v-if="tampilkanKeterangan"
        class="absolute right-0 top-5 z-50 w-56 bg-[#0B1120] text-[#F8FAFC] text-[11px] leading-relaxed rounded-lg p-2.5 border border-[#1E293B] shadow-xl backdrop-blur-md font-sans"
      >
        <div class="flex items-start gap-1.5">
          <span class="text-[#06B6D4] font-bold">i</span>
          <p class="text-[#94A3B8]">{{ keterangan }}</p>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
/* Animasi halus transisi tooltip */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateY(-2px);
}
</style>