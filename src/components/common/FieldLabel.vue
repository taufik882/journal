<script setup>
import { onBeforeUnmount, onMounted, ref, useId } from 'vue'

defineProps({
  label: {
    type: String,
    required: true,
  },
  keterangan: {
    type: String,
    required: true,
  },
  forId: {
    type: String,
    default: '',
  },
})

const containerRef = ref(null)
const tampilkanKeterangan = ref(false)
const tooltipId = useId()

function toggleKeterangan() {
  tampilkanKeterangan.value = !tampilkanKeterangan.value
}

function tutupKeterangan() {
  tampilkanKeterangan.value = false
}

function handleKlikLuar(event) {
  if (!tampilkanKeterangan.value || !containerRef.value) {
    return
  }
  if (!containerRef.value.contains(event.target)) {
    tutupKeterangan()
  }
}

function handleKeydown(event) {
  if (event.key === 'Escape' && tampilkanKeterangan.value) {
    tutupKeterangan()
  }
}

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.addEventListener('click', handleKlikLuar)
    document.addEventListener('keydown', handleKeydown)
  }
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('click', handleKlikLuar)
    document.removeEventListener('keydown', handleKeydown)
  }
})
</script>

<template>
  <div
    ref="containerRef"
    class="relative flex items-center justify-between mb-1"
    @mouseleave="tutupKeterangan"
  >
    <label
      :for="forId || undefined"
      class="text-xs font-semibold text-[#94A3B8] tracking-wide select-none"
    >
      {{ label }}
    </label>

    <button
      type="button"
      @click.stop="toggleKeterangan"
      @mouseenter="tampilkanKeterangan = true"
      :aria-expanded="tampilkanKeterangan ? 'true' : 'false'"
      :aria-controls="tooltipId"
      :aria-describedby="tampilkanKeterangan ? tooltipId : undefined"
      :aria-label="`Keterangan untuk ${label}`"
      class="w-3.5 h-3.5 flex items-center justify-center rounded-full bg-[#1E293B] text-[#94A3B8] text-[10px] font-mono hover:bg-[#6366F1] hover:text-white transition-colors duration-150 focus:outline-none focus:ring-1 focus:ring-[#6366F1] cursor-pointer shrink-0"
    >
      ?
    </button>

    <Transition name="fade">
      <div
        v-if="tampilkanKeterangan"
        :id="tooltipId"
        role="tooltip"
        class="absolute right-0 top-5 z-50 w-60 max-w-[calc(100vw-2rem)] bg-[#0B1120] text-[#F8FAFC] text-[11px] leading-relaxed rounded-lg p-2.5 border border-[#1E293B] shadow-xl backdrop-blur-md font-sans"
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