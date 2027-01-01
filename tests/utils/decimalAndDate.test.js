import { describe, it, expect } from 'vitest'
import Decimal from 'decimal.js'
import {
  isTanggalValid,
  ambilTanggalHariIniLokal,
  normalisasiTanggalString,
  formatTanggalTampilan,
  urutkanTerbaru,
} from '@/utils/dateHelper'
import {
  DECIMAL_PLACES,
  keDecimal,
  keDecimalOpsional,
  hitungProfitLong,
  hitungProfitShort,
  hitungProfitLoss,
  hitungProfitPersen,
  hitungRiskRewardRatio,
  hitungEstimasiJumlahKoin,
  formatKeAngka,
  formatMataUang,
} from '@/utils/decimalHelper'

function rapikanSpasi(teks) {
  return teks.replace(/\s+/g, ' ').trim()
}

describe('dateHelper', () => {
  it('mengembalikan tanggal lokal WIB pada rentang 00:00 sampai 06:59 WIB', () => {
    expect(ambilTanggalHariIniLokal(new Date('2026-12-28T16:59:59.000Z'))).toBe('2026-12-28')
    expect(ambilTanggalHariIniLokal(new Date('2026-12-28T17:00:00.000Z'))).toBe('2026-12-29')
    expect(ambilTanggalHariIniLokal(new Date('2026-12-28T23:59:59.000Z'))).toBe('2026-12-29')
    expect(ambilTanggalHariIniLokal(new Date('2026-12-29T17:00:00.000Z'))).toBe('2026-12-30')
  })

  it('memvalidasi tanggal kalender YYYY-MM-DD secara akurat', () => {
    expect(isTanggalValid('2026-12-29')).toBe(true)
    expect(isTanggalValid('2024-02-29')).toBe(true)
    expect(isTanggalValid('2026-02-29')).toBe(false)
    expect(isTanggalValid('2026-02-31')).toBe(false)
    expect(isTanggalValid('2026-13-01')).toBe(false)
    expect(isTanggalValid('29-12-2026')).toBe(false)
    expect(isTanggalValid('')).toBe(false)
    expect(isTanggalValid(null)).toBe(false)
  })

  it('menormalisasi berbagai format tanggal dari form dan Google Sheets', () => {
    expect(normalisasiTanggalString('2026-12-29')).toBe('2026-12-29')
    expect(normalisasiTanggalString('2026-12-28T17:00:00.000Z')).toBe('2026-12-29')
    expect(normalisasiTanggalString('2026-12-29T01:30:00+07:00')).toBe('2026-12-29')
    expect(normalisasiTanggalString(new Date('2026-12-28T18:00:00.000Z'))).toBe('2026-12-29')
    expect(normalisasiTanggalString('2026-02-31')).toBe('')
    expect(normalisasiTanggalString('bukan-tanggal')).toBe('')
    expect(normalisasiTanggalString(null)).toBe('')
  })

  it('memformat tampilan tanggal ringkas Indonesia secara konsisten', () => {
    expect(formatTanggalTampilan('2026-12-29')).toBe('29 Des 2026')
    expect(formatTanggalTampilan('2026-05-03')).toBe('3 Mei 2026')
    expect(formatTanggalTampilan('2026-12-28T17:30:00.000Z')).toBe('29 Des 2026')
    expect(formatTanggalTampilan('')).toBe('-')
  })

  it('mengurutkan data dari terbaru dengan tie-breaker timestamp_input tanpa mutasi', () => {
    const sumber = [
      { id: 'lama', tanggal: '2026-12-28', timestamp_input: '2026-12-28T10:00:00+07:00' },
      { id: 'kosong', tanggal: '', timestamp_input: '' },
      { id: 'seri-awal', tanggal: '2026-12-29', timestamp_input: '2026-12-29T09:00:00+07:00' },
      { id: 'seri-akhir', tanggal: '2026-12-29', timestamp_input: '2026-12-29T02:30:00.000Z' },
    ]

    const hasil = urutkanTerbaru(sumber)
    expect(hasil.map((item) => item.id)).toEqual(['seri-akhir', 'seri-awal', 'lama', 'kosong'])
    expect(sumber[0].id).toBe('lama')
    expect(urutkanTerbaru(null)).toEqual([])
  })
})

describe('decimalHelper', () => {
  it('menyimpan konfigurasi desimal standar sesuai keputusan bisnis', () => {
    expect(DECIMAL_PLACES).toEqual({
      saham: 0,
      forex: 5,
      kripto: 8,
      rupiah: 0,
      usd: 2,
    })
  })

  it('menjaga validasi ketat pada keDecimal dan fallback aman pada keDecimalOpsional', () => {
    expect(keDecimal(' 123.45 ').toString()).toBe('123.45')
    expect(keDecimal(new Decimal('10.5')).toString()).toBe('10.5')
    expect(() => keDecimal('')).toThrow()
    expect(() => keDecimal(null)).toThrow()
    expect(() => keDecimal(undefined)).toThrow()
    expect(() => keDecimal(Number.NaN)).toThrow()
    expect(() => keDecimal(Number.POSITIVE_INFINITY)).toThrow()
    expect(() => keDecimal('abc')).toThrow()
    expect(() => keDecimal(true)).toThrow()

    expect(keDecimalOpsional('').toNumber()).toBe(0)
    expect(keDecimalOpsional('   ').toNumber()).toBe(0)
    expect(keDecimalOpsional(null, 5).toNumber()).toBe(5)
    expect(keDecimalOpsional(undefined).toNumber()).toBe(0)
    expect(() => keDecimalOpsional('abc')).toThrow()
  })

  it('menghitung profit/loss Long dan Short secara presisi dengan normalisasi fee kosong', () => {
    expect(hitungProfitLong(1000, 1100, 500, 750, 825).toNumber()).toBe(48425)
    expect(hitungProfitShort(1.105, 1.1, 100000, 10, 0).toNumber()).toBe(490)
    expect(hitungProfitLoss('Long', 0.1, 0.3, 1, '', null).toNumber()).toBe(0.2)
    expect(() => hitungProfitLoss('Hold', 100, 110, 1, 0, 0)).toThrow('Arah posisi tidak dikenali')
  })

  it('menghitung persentase profit terhadap modal posisi dan menjaga pembagian nol', () => {
    expect(hitungProfitPersen(48425, 1000, 500).toNumber()).toBe(9.685)
    expect(hitungProfitPersen(100, 0, 10).toNumber()).toBe(0)
  })

  it('menghitung RRR dan mengembalikan 0 pada trailing stop atau target terbalik', () => {
    expect(hitungRiskRewardRatio('Long', 1000, 950, 1150).toNumber()).toBe(3)
    expect(hitungRiskRewardRatio('Short', 1.1, 1.102, 1.095).toNumber()).toBe(2.5)
    expect(hitungRiskRewardRatio('Long', 1000, 1020, 1150).toNumber()).toBe(0)
    expect(hitungRiskRewardRatio('Long', 1000, 950, 980).toNumber()).toBe(0)
    expect(hitungRiskRewardRatio('Short', 1000, 990, 900).toNumber()).toBe(0)
    expect(hitungRiskRewardRatio('Short', 1000, 1050, 1020).toNumber()).toBe(0)
    expect(() => hitungRiskRewardRatio('Netral', 100, 90, 110)).toThrow()
  })

  it('menghitung estimasi jumlah koin dan menolak harga entry nol atau negatif', () => {
    expect(hitungEstimasiJumlahKoin(1000000, 500000000).toNumber()).toBe(0.002)
    expect(() => hitungEstimasiJumlahKoin(1000000, 0)).toThrow('Harga entry harus lebih dari 0')
    expect(() => hitungEstimasiJumlahKoin(1000000, -100)).toThrow('Harga entry harus lebih dari 0')
    expect(() => hitungEstimasiJumlahKoin(-500, 1000)).toThrow('Nominal modal tidak boleh negatif')
  })

  it('membulatkan HALF_UP dan menghilangkan tanda minus nol pada formatKeAngka', () => {
    expect(formatKeAngka(new Decimal('1234.5'), 0)).toBe(1235)
    expect(formatKeAngka(new Decimal('1.005'), 2)).toBe(1.01)
    expect(Object.is(formatKeAngka(new Decimal('-0.001'), 2), 0)).toBe(true)
  })

  it('memformat IDR bulat 0 desimal, USD 2 desimal, dan menangani nilai kosong dengan aman', () => {
    expect(rapikanSpasi(formatMataUang(1500000.6, 'IDR'))).toBe('Rp 1.500.001')
    expect(rapikanSpasi(formatMataUang(-0.2, 'IDR'))).toBe('Rp 0')
    expect(formatMataUang(new Decimal('1500.255'), 'USD')).toBe('$1,500.26')
    expect(formatMataUang(-0.001, 'USD')).toBe('$0.00')
    expect(formatMataUang(null, 'IDR')).toBe('-')
    expect(formatMataUang('', 'USD')).toBe('-')
    expect(formatMataUang(Number.NaN, 'IDR')).toBe('-')
  })
})