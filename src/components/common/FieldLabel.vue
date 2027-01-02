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
const buttonRef = ref(null)
const tampilkanKeterangan = ref(false)
const tooltipId = useId()

function toggleKeterangan() {
  tampilkanKeterangan.value = !tampilkanKeterangan.value
}

function tutupKeterangan() {
  tampilkanKeterangan.value = false
}

function handleFocus(event) {
  // Membuka tooltip otomatis hanya pada navigasi keyboard agar tidak bentrok dengan klik mouse/sentuh
  if (event.currentTarget?.matches?.(':focus-visible')) {
    tampilkanKeterangan.value = true
  }
}

function handleFocusOut(event) {
  if (!tampilkanKeterangan.value || !containerRef.value) {
    return
  }
  if (event.relatedTarget && containerRef.value.contains(event.relatedTarget)) {
    return
  }
  tutupKeterangan()
}

function handleMouseLeave() {
  // Pertahankan tooltip saat masih difokuskan melalui keyboard
  if (
    typeof document !== 'undefined' &&
    buttonRef.value &&
    document.activeElement === buttonRef.value &&
    buttonRef.value.matches?.(':focus-visible')
  ) {
    return
  }
  tutupKeterangan()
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
    class="relative flex items-center justify-between gap-2 mb-1"
    @mouseleave="handleMouseLeave"
    @focusout="handleFocusOut"
  >
    <label
      :for="forId || undefined"
      class="text-xs font-semibold text-text-muted tracking-[0.02em] select-none"
    >
      {{ label }}
    </label>

    <button
      ref="buttonRef"
      type="button"
      @click.stop="toggleKeterangan"
      @mouseenter="tampilkanKeterangan = true"
      @focus="handleFocus"
      :aria-expanded="tampilkanKeterangan ? 'true' : 'false'"
      :aria-controls="tooltipId"
      :aria-describedby="tampilkanKeterangan ? tooltipId : undefined"
      :aria-label="`Keterangan untuk ${label}`"
      class="w-5 h-5 flex items-center justify-center rounded-control text-text-muted hover:text-accent hover:bg-accent-soft transition-colors duration-150 cursor-pointer shrink-0"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        class="w-4 h-4"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <line x1="12" y1="11" x2="12" y2="16" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
    </button>

    <Transition name="fade">
      <div
        v-if="tampilkanKeterangan"
        :id="tooltipId"
        role="tooltip"
        class="absolute right-0 top-6 z-50 w-64 max-w-[calc(100vw-2rem)] bg-surface text-text text-xs leading-relaxed rounded-control p-2.5 border border-border-strong font-sans font-normal"
      >
        <div class="flex items-start gap-2">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            class="w-3.5 h-3.5 text-accent shrink-0 mt-0.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <line x1="12" y1="11" x2="12" y2="16" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
          <p class="text-text">{{ keterangan }}</p>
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

@media (prefers-reduced-motion: reduce) {
  .fade-enter-active,
  .fade-leave-active {
    transition: none;
  }
}
</style>