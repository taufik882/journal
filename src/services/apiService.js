const APPS_SCRIPT_URL = import.meta.env.VITE_APPS_SCRIPT_URL

/**
 * Kunci penyimpanan token sesi di sessionStorage.
 * Dipakai sessionStorage, bukan localStorage, agar sesi otomatis
 * hilang saat tab browser ditutup, sesuai kebutuhan keamanan aplikasi ini.
 */
const SESSION_STORAGE_KEY = 'jurnal_trading_token'

/**
 * Fungsi inti pengirim request ke Apps Script.
 * Content-Type sengaja diset text/plain, bukan application/json,
 * agar browser memperlakukan ini sebagai simple request dan tidak
 * mengirim preflight OPTIONS yang akan ditolak oleh Apps Script.
 */
async function kirimRequest(body) {
  if (!APPS_SCRIPT_URL) {
    throw new Error('VITE_APPS_SCRIPT_URL belum dikonfigurasi di environment variable')
  }

  const response = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    throw new Error(`Request gagal dengan status ${response.status}`)
  }

  const result = await response.json()

  if (!result.success) {
    throw new Error(result.error || 'Terjadi kesalahan yang tidak diketahui')
  }

  return result.data
}

/**
 * Mengambil token sesi yang tersimpan di sessionStorage.
 */
export function ambilToken() {
  return sessionStorage.getItem(SESSION_STORAGE_KEY)
}

/**
 * Menyimpan token sesi baru ke sessionStorage.
 */
function simpanToken(token) {
  sessionStorage.setItem(SESSION_STORAGE_KEY, token)
}

/**
 * Menghapus token sesi, dipakai saat logout atau saat sesi kadaluarsa.
 */
export function hapusToken() {
  sessionStorage.removeItem(SESSION_STORAGE_KEY)
}

/**
 * Mengirim password ke Apps Script untuk otentikasi.
 * Jika berhasil, token sesi otomatis disimpan ke sessionStorage.
 */
export async function login(password) {
  const data = await kirimRequest({ action: 'login', password })
  simpanToken(data.token)
  return data.token
}

/**
 * Mengambil seluruh data dari sheet tertentu.
 * Nama sheet divalidasi ulang di sisi Apps Script lewat whitelist,
 * sehingga parameter ini tidak bisa dipakai untuk mengakses sheet lain.
 *
 * Catatan, endpoint doGet tetap dipakai untuk pembacaan data agar
 * konsisten dengan pola REST sederhana, dengan token dikirim
 * sebagai query parameter karena doGet tidak memiliki body request.
 */
export async function ambilDataSheet(namaSheet) {
  const token = ambilToken()

  if (!token) {
    throw new Error('Belum login, token tidak ditemukan')
  }

  const url = `${APPS_SCRIPT_URL}?token=${encodeURIComponent(token)}&sheet=${encodeURIComponent(namaSheet)}`
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Request gagal dengan status ${response.status}`)
  }

  const result = await response.json()

  if (!result.success) {
    if (result.statusCode === 401) {
      hapusToken()
    }
    throw new Error(result.error || 'Terjadi kesalahan yang tidak diketahui')
  }

  return result.data
}

/**
 * Mengirim satu baris data transaksi baru ke sheet tertentu.
 * Objek dataTransaksi harus memiliki key yang sesuai nama kolom
 * pada sheet tujuan, karena Apps Script memetakan berdasarkan header.
 */
export async function simpanTransaksi(namaSheet, dataTransaksi) {
  const token = ambilToken()

  if (!token) {
    throw new Error('Belum login, token tidak ditemukan')
  }

  try {
    return await kirimRequest({
      action: 'simpanTransaksi',
      token,
      sheet: namaSheet,
      data: dataTransaksi,
    })
  } catch (error) {
    if (error.message.includes('Sesi tidak valid')) {
      hapusToken()
    }
    throw error
  }
}