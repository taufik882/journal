export const ZONA_WAKTU_DEFAULT = 'Asia/Jakarta'

const NAMA_BULAN_PENDEK = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
]

function ambilBagianTanggalZona(referensiDate, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

  const bagian = formatter.formatToParts(referensiDate)
  const peta = {}
  for (const item of bagian) {
    if (item.type === 'year' || item.type === 'month' || item.type === 'day') {
      peta[item.type] = item.value
    }
  }

  return `${peta.year}-${peta.month}-${peta.day}`
}

/**
 * Memastikan string berformat YYYY-MM-DD dan merujuk pada tanggal kalender nyata,
 * misalnya menolak 2026-02-29 atau 2026-02-31.
 */
export function isTanggalValid(nilai) {
  if (typeof nilai !== 'string') {
    return false
  }
  const teks = nilai.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(teks)) {
    return false
  }

  const [tahun, bulan, hari] = teks.split('-').map(Number)
  const ujiUtc = new Date(Date.UTC(tahun, bulan - 1, hari))

  return (
    ujiUtc.getUTCFullYear() === tahun &&
    ujiUtc.getUTCMonth() === bulan - 1 &&
    ujiUtc.getUTCDate() === hari
  )
}

/**
 * Menghasilkan tanggal hari ini dalam format YYYY-MM-DD mengikuti zona waktu lokal
 * (default Asia/Jakarta) sehingga tidak mundur satu hari antara pukul 00:00 sampai 06:59 WIB.
 */
export function ambilTanggalHariIniLokal(referensiDate = new Date(), timeZone = ZONA_WAKTU_DEFAULT) {
  if (!(referensiDate instanceof Date) || Number.isNaN(referensiDate.getTime())) {
    throw new Error('Referensi waktu tidak valid')
  }
  return ambilBagianTanggalZona(referensiDate, timeZone)
}

/**
 * Menormalisasi nilai tanggal dari input form maupun sel Google Sheets
 * (string YYYY-MM-DD, string ISO UTC/+07:00, atau objek Date) ke YYYY-MM-DD.
 * Mengembalikan string kosong bila nilai kosong atau tidak dapat diurai.
 */
export function normalisasiTanggalString(nilai, timeZone = ZONA_WAKTU_DEFAULT) {
  if (nilai === null || nilai === undefined) {
    return ''
  }

  if (nilai instanceof Date) {
    if (Number.isNaN(nilai.getTime())) {
      return ''
    }
    return ambilBagianTanggalZona(nilai, timeZone)
  }

  const teks = String(nilai).trim()
  if (teks.length === 0) {
    return ''
  }

  if (isTanggalValid(teks)) {
    return teks
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(teks) && teks.length === 10) {
    return ''
  }

  const waktuMs = Date.parse(teks)
  if (!Number.isFinite(waktuMs)) {
    return ''
  }

  return ambilBagianTanggalZona(new Date(waktuMs), timeZone)
}

/**
 * Memformat tanggal ke teks ringkas Indonesia (contoh: "29 Des 2026")
 * memakai peta nama bulan statis agar output konsisten lintas browser dan Node.js.
 */
export function formatTanggalTampilan(nilai, timeZone = ZONA_WAKTU_DEFAULT) {
  const iso = normalisasiTanggalString(nilai, timeZone)
  if (!iso) {
    return '-'
  }

  const [tahun, bulan, hari] = iso.split('-').map(Number)
  const namaBulan = NAMA_BULAN_PENDEK[bulan - 1]
  return `${hari} ${namaBulan} ${tahun}`
}

function ambilTimestampMs(nilai) {
  if (nilai === null || nilai === undefined || nilai === '') {
    return null
  }
  const waktuMs = nilai instanceof Date ? nilai.getTime() : Date.parse(String(nilai))
  return Number.isFinite(waktuMs) ? waktuMs : null
}

/**
 * Komparator pengurutan terbaru (descending) berbasis tanggal perdagangan
 * dengan pemecah seri menggunakan timestamp_input. Baris bertanggal kosong
 * atau tidak valid selalu diletakkan di bagian akhir.
 */
export function bandingkanTanggalTerbaru(
  a,
  b,
  fieldTanggal = 'tanggal',
  fieldTimestamp = 'timestamp_input'
) {
  const tglA = normalisasiTanggalString(a?.[fieldTanggal])
  const tglB = normalisasiTanggalString(b?.[fieldTanggal])

  if (tglA !== tglB) {
    if (!tglA) return 1
    if (!tglB) return -1
    return tglB.localeCompare(tglA)
  }

  const tsA = ambilTimestampMs(a?.[fieldTimestamp])
  const tsB = ambilTimestampMs(b?.[fieldTimestamp])

  if (tsA === tsB) return 0
  if (tsA === null) return 1
  if (tsB === null) return -1
  return tsB - tsA
}

/**
 * Mengembalikan salinan array yang sudah diurutkan dari entri terbaru
 * tanpa memodifikasi array sumber di dalam store.
 */
export function urutkanTerbaru(
  daftar,
  fieldTanggal = 'tanggal',
  fieldTimestamp = 'timestamp_input'
) {
  if (!Array.isArray(daftar)) {
    return []
  }
  return [...daftar].sort((a, b) =>
    bandingkanTanggalTerbaru(a, b, fieldTanggal, fieldTimestamp)
  )
}