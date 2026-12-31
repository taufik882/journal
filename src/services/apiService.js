/**
 * Nama tab Google Sheet yang selaras dengan daftar ALLOWED_SHEETS pada Code.gs.
 */
export const NAMA_SHEET = {
  SAHAM: 'Transaksi_Saham',
  KRIPTO: 'Transaksi_Kripto',
  FOREX: 'Transaksi_Forex',
  MODAL: 'Modal_Broker',
  CONFIG_FEE: 'Konfigurasi_Fee',
}

export const DEFAULT_TIMEOUT_MS = 25000

let unauthorizedHandler = null

/**
 * Kesalahan terstruktur untuk seluruh komunikasi dengan Google Apps Script.
 * Menyimpan statusCode agar store maupun UI dapat membedakan 401, 408, 429, dan 5xx.
 */
export class ApiError extends Error {
  constructor(message, statusCode = 500, options = {}) {
    super(message)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = options.code ?? null
  }
}

function isPlainObject(nilai) {
  return Boolean(nilai) && typeof nilai === 'object' && !Array.isArray(nilai)
}

function isNonEmptyString(nilai) {
  return typeof nilai === 'string' && nilai.trim().length > 0
}

/**
 * Mendaftarkan callback global saat endpoint terautentikasi menerima status 401.
 * Mengirim null akan mencabut handler (berguna saat pembersihan pengujian).
 */
export function setUnauthorizedHandler(handler) {
  if (handler !== null && typeof handler !== 'function') {
    throw new Error('Handler unauthorized harus berupa fungsi atau null')
  }
  unauthorizedHandler = handler
}

export function resetUnauthorizedHandler() {
  unauthorizedHandler = null
}

/**
 * Memvalidasi URL Web App Google Apps Script dari environment variable.
 * Protokol http hanya diizinkan pada localhost/127.0.0.1 untuk keperluan pengujian lokal.
 */
export function ambilAppsScriptUrl() {
  const rawUrl = import.meta.env.VITE_APPS_SCRIPT_URL
  if (!isNonEmptyString(rawUrl)) {
    throw new ApiError(
      'Konfigurasi VITE_APPS_SCRIPT_URL belum diatur',
      500,
      { code: 'MISSING_URL' }
    )
  }

  const urlBersih = rawUrl.trim()
  let parsed
  try {
    parsed = new URL(urlBersih)
  } catch {
    throw new ApiError(
      'Format VITE_APPS_SCRIPT_URL tidak valid',
      500,
      { code: 'INVALID_URL' }
    )
  }

  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')

  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new ApiError(
      'VITE_APPS_SCRIPT_URL wajib menggunakan protokol HTTPS',
      500,
      { code: 'INSECURE_URL' }
    )
  }

  return urlBersih
}

function ekstrakStatusCode(parsed, httpStatus) {
  const angka = Number(parsed?.statusCode)
  if (Number.isInteger(angka) && angka >= 100 && angka <= 599) {
    return angka
  }
  return Number.isInteger(httpStatus) && httpStatus >= 100 ? httpStatus : 500
}

function panggilUnauthorizedAman(pesan, statusCode) {
  if (typeof unauthorizedHandler !== 'function') {
    return
  }
  try {
    unauthorizedHandler(pesan, statusCode)
  } catch (err) {
    console.warn('Handler unauthorized mengalami kesalahan:', err)
  }
}

/**
 * Transport inti POST ke Google Apps Script menggunakan Content-Type text/plain
 * guna menghindari CORS preflight OPTIONS yang tidak ditangani Web App Apps Script.
 */
export async function kirimRequestPost(payload, opsi = {}) {
  if (!isPlainObject(payload) || !isNonEmptyString(payload.action)) {
    throw new ApiError('Payload permintaan wajib berisi action yang valid', 400)
  }

  const url = ambilAppsScriptUrl()
  const timeoutMs =
    typeof opsi.timeoutMs === 'number' && opsi.timeoutMs > 0
      ? opsi.timeoutMs
      : DEFAULT_TIMEOUT_MS
  const picuUnauthorized = opsi.picuUnauthorized !== false

  const controller = new AbortController()
  const timerId = setTimeout(() => {
    controller.abort()
  }, timeoutMs)

  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new ApiError(
        'Permintaan melebihi batas waktu tunggu server. Periksa koneksi lalu coba kembali.',
        408,
        { code: 'TIMEOUT' }
      )
    }
    throw new ApiError(
      'Gagal terhubung ke server. Periksa koneksi internet dan status deployment.',
      0,
      { code: 'NETWORK_ERROR' }
    )
  } finally {
    clearTimeout(timerId)
  }

  let rawText = ''
  try {
    rawText = await response.text()
  } catch {
    throw new ApiError('Gagal membaca respons dari server', response.status || 502)
  }

  if (!isNonEmptyString(rawText)) {
    throw new ApiError('Respons server kosong', response.status || 502, {
      code: 'EMPTY_RESPONSE',
    })
  }

  let parsed
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new ApiError(
      'Respons server bukan format JSON yang valid. Periksa URL dan izin deployment Apps Script.',
      response.status || 502,
      { code: 'INVALID_JSON' }
    )
  }

  if (!isPlainObject(parsed)) {
    throw new ApiError('Struktur respons JSON server tidak valid', response.status || 502, {
      code: 'INVALID_ENVELOPE',
    })
  }

  const statusCode = ekstrakStatusCode(parsed, response.status)

  if (parsed.success !== true) {
    const pesan = isNonEmptyString(parsed.error)
      ? parsed.error.trim()
      : 'Permintaan ke server gagal diproses'

    if (statusCode === 401 && picuUnauthorized) {
      panggilUnauthorizedAman(pesan, statusCode)
    }

    throw new ApiError(pesan, statusCode)
  }

  if (!response.ok) {
    throw new ApiError('Server mengembalikan status HTTP gagal', response.status)
  }

  return parsed.data
}

function pastikanToken(token) {
  if (!isNonEmptyString(token)) {
    throw new ApiError('Token sesi tidak tersedia, silakan masuk kembali', 401, {
      code: 'MISSING_TOKEN',
    })
  }
  return token.trim()
}

export async function loginKeServer(password, opsi = {}) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new ApiError('Password wajib diisi', 400)
  }

  const data = await kirimRequestPost(
    {
      action: 'login',
      password,
    },
    {
      ...opsi,
      picuUnauthorized: false,
    }
  )

  if (!isPlainObject(data) || !isNonEmptyString(data.token)) {
    throw new ApiError('Server tidak mengembalikan token sesi yang valid', 502)
  }

  return { token: data.token.trim() }
}

export async function logoutDariServer(token, opsi = {}) {
  const tokenBersih = pastikanToken(token)
  return kirimRequestPost(
    {
      action: 'logout',
      token: tokenBersih,
    },
    {
      timeoutMs: 5000,
      ...opsi,
      picuUnauthorized: false,
    }
  )
}

export async function ambilDataSheet(sheetName, token, opsi = {}) {
  if (!isNonEmptyString(sheetName)) {
    throw new ApiError('Nama sheet wajib diisi', 400)
  }
  const tokenBersih = pastikanToken(token)

  const data = await kirimRequestPost(
    {
      action: 'ambilDataSheet',
      sheet: sheetName.trim(),
      token: tokenBersih,
    },
    opsi
  )

  if (!Array.isArray(data)) {
    throw new ApiError('Format data sheet dari server tidak sesuai', 502)
  }

  return data
}

export async function ambilDataBatch(daftarSheet, token, opsi = {}) {
  const tokenBersih = pastikanToken(token)
  const payload = {
    action: 'ambilDataBatch',
    token: tokenBersih,
  }

  if (daftarSheet !== undefined && daftarSheet !== null) {
    if (!Array.isArray(daftarSheet) || daftarSheet.length === 0) {
      throw new ApiError('Daftar sheet batch harus berupa array tidak kosong', 400)
    }
    const bersih = daftarSheet.map((nama) => {
      if (!isNonEmptyString(nama)) {
        throw new ApiError('Terdapat nama sheet kosong pada permintaan batch', 400)
      }
      return nama.trim()
    })
    payload.sheets = bersih
  }

  const data = await kirimRequestPost(payload, opsi)
  if (!isPlainObject(data)) {
    throw new ApiError('Format data batch dari server tidak sesuai', 502)
  }

  return data
}

export async function simpanTransaksi(sheetName, dataTransaksi, token, opsi = {}) {
  if (!isNonEmptyString(sheetName)) {
    throw new ApiError('Nama sheet transaksi wajib diisi', 400)
  }
  if (!isPlainObject(dataTransaksi)) {
    throw new ApiError('Data transaksi harus berupa objek', 400)
  }
  const tokenBersih = pastikanToken(token)

  return kirimRequestPost(
    {
      action: 'simpanTransaksi',
      sheet: sheetName.trim(),
      data: dataTransaksi,
      token: tokenBersih,
    },
    opsi
  )
}

export async function updateTransaksi(sheetName, idTransaksi, dataTransaksi, token, opsi = {}) {
  if (!isNonEmptyString(sheetName)) {
    throw new ApiError('Nama sheet transaksi wajib diisi', 400)
  }
  if (!isNonEmptyString(idTransaksi)) {
    throw new ApiError('ID transaksi wajib diisi', 400)
  }
  if (!isPlainObject(dataTransaksi)) {
    throw new ApiError('Data pembaruan transaksi harus berupa objek', 400)
  }
  const tokenBersih = pastikanToken(token)

  return kirimRequestPost(
    {
      action: 'updateTransaksi',
      sheet: sheetName.trim(),
      id: idTransaksi.trim(),
      data: dataTransaksi,
      token: tokenBersih,
    },
    opsi
  )
}

export async function simpanModal(dataModal, token, opsi = {}) {
  if (!isPlainObject(dataModal)) {
    throw new ApiError('Data mutasi modal harus berupa objek', 400)
  }
  const tokenBersih = pastikanToken(token)

  return kirimRequestPost(
    {
      action: 'simpanModal',
      data: dataModal,
      token: tokenBersih,
    },
    opsi
  )
}

export async function updateModal(idModal, dataModal, token, opsi = {}) {
  if (!isNonEmptyString(idModal)) {
    throw new ApiError('ID mutasi modal wajib diisi', 400)
  }
  if (!isPlainObject(dataModal)) {
    throw new ApiError('Data pembaruan mutasi modal harus berupa objek', 400)
  }
  const tokenBersih = pastikanToken(token)

  return kirimRequestPost(
    {
      action: 'updateModal',
      id: idModal.trim(),
      data: dataModal,
      token: tokenBersih,
    },
    opsi
  )
}