import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  NAMA_SHEET,
  ApiError,
  setUnauthorizedHandler,
  resetUnauthorizedHandler,
  ambilAppsScriptUrl,
  loginKeServer,
  logoutDariServer,
  ambilDataSheet,
  ambilDataBatch,
  simpanTransaksi,
  updateTransaksi,
  simpanModal,
  updateModal,
} from '@/services/apiService'

const URL_UJI = 'https://script.google.com/macros/s/contoh-deployment/exec'

function buatResponsTeks(teks, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: vi.fn().mockResolvedValue(teks),
  }
}

function buatResponsJson(objek, status = 200) {
  return buatResponsTeks(JSON.stringify(objek), status)
}

beforeEach(() => {
  vi.stubEnv('VITE_APPS_SCRIPT_URL', URL_UJI)
})

afterEach(() => {
  resetUnauthorizedHandler()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('validasi VITE_APPS_SCRIPT_URL', () => {
  it('menerima URL HTTPS valid maupun HTTP localhost untuk uji lokal', () => {
    expect(ambilAppsScriptUrl()).toBe(URL_UJI)

    vi.stubEnv('VITE_APPS_SCRIPT_URL', 'http://localhost:3000/exec')
    expect(ambilAppsScriptUrl()).toBe('http://localhost:3000/exec')
  })

  it('menolak URL kosong, format rusak, atau protokol tidak aman', () => {
    vi.stubEnv('VITE_APPS_SCRIPT_URL', '')
    expect(() => ambilAppsScriptUrl()).toThrow(ApiError)

    vi.stubEnv('VITE_APPS_SCRIPT_URL', '   ')
    expect(() => ambilAppsScriptUrl()).toThrow('belum diatur')

    vi.stubEnv('VITE_APPS_SCRIPT_URL', 'bukan-url')
    expect(() => ambilAppsScriptUrl()).toThrow('tidak valid')

    vi.stubEnv('VITE_APPS_SCRIPT_URL', 'http://contoh.com/exec')
    expect(() => ambilAppsScriptUrl()).toThrow('HTTPS')
  })
})

describe('loginKeServer dan logoutDariServer', () => {
  it('mengirim POST text/plain untuk login dan mengembalikan token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      buatResponsJson({ success: true, data: { token: 'tok-123' }, error: null, statusCode: 200 })
    )
    vi.stubGlobal('fetch', fetchMock)

    const hasil = await loginKeServer('rahasia')
    expect(hasil).toEqual({ token: 'tok-123' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(URL_UJI)
    expect(init.method).toBe('POST')
    expect(init.headers['Content-Type']).toBe('text/plain;charset=utf-8')
    expect(JSON.parse(init.body)).toEqual({ action: 'login', password: 'rahasia' })
  })

  it('tidak memicu unauthorizedHandler saat login salah (401) maupun logout menerima 401', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        buatResponsJson({ success: false, data: null, error: 'Password salah', statusCode: 401 })
      )
    )

    await expect(loginKeServer('salah')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 401,
      message: 'Password salah',
    })
    await expect(logoutDariServer('tok-lama')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 401,
    })

    expect(handler).not.toHaveBeenCalled()
  })

  it('menolak respons login sukses yang tidak menyertakan token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        buatResponsJson({ success: true, data: {}, error: null, statusCode: 200 })
      )
    )

    await expect(loginKeServer('rahasia')).rejects.toMatchObject({
      statusCode: 502,
    })
  })
})

describe('endpoint data POST bertoken', () => {
  it('mengirim token dalam body POST untuk ambilDataSheet dan ambilDataBatch', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        buatResponsJson({ success: true, data: [{ id_transaksi: '1' }], error: null, statusCode: 200 })
      )
      .mockResolvedValueOnce(
        buatResponsJson({
          success: true,
          data: { [NAMA_SHEET.SAHAM]: [], [NAMA_SHEET.CONFIG_FEE]: [] },
          error: null,
          statusCode: 200,
        })
      )
      .mockResolvedValueOnce(
        buatResponsJson({ success: true, data: {}, error: null, statusCode: 200 })
      )
    vi.stubGlobal('fetch', fetchMock)

    const baris = await ambilDataSheet(NAMA_SHEET.SAHAM, 'tok-abc')
    expect(baris).toHaveLength(1)
    expect(fetchMock.mock.calls[0][0]).not.toContain('tok-abc')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      action: 'ambilDataSheet',
      sheet: NAMA_SHEET.SAHAM,
      token: 'tok-abc',
    })

    await ambilDataBatch([NAMA_SHEET.SAHAM, NAMA_SHEET.CONFIG_FEE], 'tok-abc')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      action: 'ambilDataBatch',
      token: 'tok-abc',
      sheets: [NAMA_SHEET.SAHAM, NAMA_SHEET.CONFIG_FEE],
    })

    await ambilDataBatch(undefined, 'tok-abc')
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      action: 'ambilDataBatch',
      token: 'tok-abc',
    })
  })

  it('menyusun payload simpan/update transaksi dan modal sesuai kontrak Code.gs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      buatResponsJson({ success: true, data: { ok: true }, error: null, statusCode: 200 })
    )
    vi.stubGlobal('fetch', fetchMock)

    await simpanTransaksi(NAMA_SHEET.SAHAM, { ticker: 'BBCA' }, 'tok-1')
    await updateTransaksi(NAMA_SHEET.SAHAM, 'tx-99', { ticker: 'BBRI' }, 'tok-1')
    await simpanModal({ nama_broker: 'BRI Sekuritas' }, 'tok-1')
    await updateModal('md-55', { nominal: 5000000 }, 'tok-1')

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      action: 'simpanTransaksi',
      sheet: NAMA_SHEET.SAHAM,
      data: { ticker: 'BBCA' },
      token: 'tok-1',
    })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      action: 'updateTransaksi',
      sheet: NAMA_SHEET.SAHAM,
      id: 'tx-99',
      data: { ticker: 'BBRI' },
      token: 'tok-1',
    })
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      action: 'simpanModal',
      data: { nama_broker: 'BRI Sekuritas' },
      token: 'tok-1',
    })
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({
      action: 'updateModal',
      id: 'md-55',
      data: { nominal: 5000000 },
      token: 'tok-1',
    })
  })

  it('memvalidasi argumen lokal dan bentuk data balikan dari server', async () => {
    await expect(ambilDataSheet('', 'tok-1')).rejects.toMatchObject({ statusCode: 400 })
    await expect(ambilDataSheet(NAMA_SHEET.SAHAM, '')).rejects.toMatchObject({ statusCode: 401 })
    await expect(ambilDataBatch([], 'tok-1')).rejects.toMatchObject({ statusCode: 400 })

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        buatResponsJson({ success: true, data: { salah: true }, error: null, statusCode: 200 })
      )
    )
    await expect(ambilDataSheet(NAMA_SHEET.SAHAM, 'tok-1')).rejects.toMatchObject({
      statusCode: 502,
    })
  })
})

describe('penanganan error, 401 reaktif, dan timeout', () => {
  it('memicu unauthorizedHandler pada 401 terautentikasi meski handler ikut melempar error', async () => {
    const handler = vi.fn(() => {
      throw new Error('gangguan internal handler')
    })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setUnauthorizedHandler(handler)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        buatResponsJson({
          success: false,
          data: null,
          error: 'Sesi tidak valid atau telah kadaluarsa',
          statusCode: 401,
        })
      )
    )

    await expect(ambilDataSheet(NAMA_SHEET.SAHAM, 'tok-kadaluarsa')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 401,
    })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('menangani respons HTML non-JSON dan body kosong dengan aman', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(buatResponsTeks('<html>Error Apps Script</html>', 200))
        .mockResolvedValueOnce(buatResponsTeks('', 200))
    )

    await expect(ambilDataSheet(NAMA_SHEET.SAHAM, 'tok-1')).rejects.toMatchObject({
      statusCode: 200,
      code: 'INVALID_JSON',
    })
    await expect(ambilDataSheet(NAMA_SHEET.SAHAM, 'tok-1')).rejects.toMatchObject({
      statusCode: 200,
      code: 'EMPTY_RESPONSE',
    })
  })

  it('membatalkan request lewat AbortController saat melewati timeout', async () => {
    vi.useFakeTimers()

    const fetchMock = vi.fn((_url, init) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted')
          err.name = 'AbortError'
          reject(err)
        })
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const permintaan = ambilDataSheet(NAMA_SHEET.SAHAM, 'tok-1', { timeoutMs: 50 })
    const ekspektasi = expect(permintaan).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 408,
      code: 'TIMEOUT',
    })

    await vi.advanceTimersByTimeAsync(50)
    await ekspektasi
  })

  it('membungkus kegagalan jaringan menjadi ApiError berstatus 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(ambilDataSheet(NAMA_SHEET.SAHAM, 'tok-1')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 0,
      code: 'NETWORK_ERROR',
    })
  })
})