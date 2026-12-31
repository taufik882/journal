import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/services/apiService', () => ({
  NAMA_SHEET: {
    SAHAM: 'Transaksi_Saham',
    KRIPTO: 'Transaksi_Kripto',
    FOREX: 'Transaksi_Forex',
    MODAL: 'Modal_Broker',
    CONFIG_FEE: 'Konfigurasi_Fee',
  },
  ApiError: class ApiError extends Error {
    constructor(message, statusCode = 500) {
      super(message)
      this.name = 'ApiError'
      this.statusCode = statusCode
    }
  },
  ambilDataSheet: vi.fn(),
  simpanTransaksi: vi.fn(),
  updateTransaksi: vi.fn(),
}))

vi.mock('@/stores/authStore', () => ({
  useAuthStore: () => ({
    token: 'token-uji-saham',
  }),
}))

import * as apiService from '@/services/apiService'
import { useConfigFeeStore } from '@/stores/configFeeStore'
import {
  bangunPayloadTransaksiSaham,
  useSahamStore,
} from '@/stores/sahamStore'

const CONTOH_CONFIG_SAHAM = [
  {
    id_config: 'cfg-s1',
    nama_broker: 'BRI Sekuritas',
    instrumen: 'Saham',
    tipe_produk: 'Reguler',
    mata_uang: 'IDR',
    tipe_fee: 'persen',
    fee_entry_rate: 0.15,
    fee_exit_rate: 0.15,
    fee_min: 0,
    pajak_jual_persen: 0.1,
    aktif: 'TRUE',
    catatan: 'Tarif asumsi pengujian dengan pajak jual terpisah',
  },
  {
    id_config: 'cfg-s2',
    nama_broker: 'Sekuritas All-In',
    instrumen: 'Saham',
    tipe_produk: 'Reguler',
    mata_uang: 'IDR',
    tipe_fee: 'persen',
    fee_entry_rate: 0.15,
    fee_exit_rate: 0.25,
    fee_min: 0,
    pajak_jual_persen: 0,
    aktif: true,
    catatan: 'Tarif asumsi all-in tanpa pajak jual terpisah',
  },
  {
    id_config: 'cfg-s3',
    nama_broker: 'Sekuritas Fee Min',
    instrumen: 'Saham',
    tipe_produk: 'Reguler',
    mata_uang: 'IDR',
    tipe_fee: 'persen',
    fee_entry_rate: 0.15,
    fee_exit_rate: 0.15,
    fee_min: 5000,
    pajak_jual_persen: 0.1,
    aktif: true,
    catatan: 'Tarif asumsi dengan komisi minimum',
  },
  {
    id_config: 'cfg-s4',
    nama_broker: 'Sekuritas Lama',
    instrumen: 'Saham',
    tipe_produk: 'Reguler',
    mata_uang: 'IDR',
    tipe_fee: 'persen',
    fee_entry_rate: 0.2,
    fee_exit_rate: 0.2,
    fee_min: 0,
    pajak_jual_persen: 0.1,
    aktif: 'FALSE',
    catatan: 'Dinonaktifkan untuk uji edit historis',
  },
]

describe('bangunPayloadTransaksiSaham', () => {
  it('menghitung Closed reguler 1 lot = 100 lembar dan memisahkan field UI dari payload 21 kolom', () => {
    const hasil = bangunPayloadTransaksiSaham(
      {
        tanggal: '2026-12-30',
        ticker: '  bbca ',
        broker: '  bri sekuritas ',
        arah: 'Long',
        lot: 10,
        harga_entry: '9000',
        stop_loss: 8750,
        take_profit: 9500,
        harga_exit: 9400,
        papan_pemantauan_khusus: false,
        status: 'Closed',
        catatan: '  Breakout volume  ',
      },
      { configFee: CONTOH_CONFIG_SAHAM[0] }
    )

    expect(hasil.payload).toEqual({
      tanggal: '2026-12-30',
      ticker: 'BBCA',
      broker: 'BRI Sekuritas',
      arah: 'Long',
      lot: 10,
      harga_entry: 9000,
      stop_loss: 8750,
      take_profit: 9500,
      harga_exit: 9400,
      papan_pemantauan_khusus: false,
      modal_posisi: 9000000,
      fee_entry_rate_snapshot: 0.15,
      fee_exit_rate_snapshot: 0.15,
      pajak_jual_snapshot: 0.1,
      fee_entry: 13500,
      fee_exit: 23500,
      profit_loss_nominal: 363000,
      profit_loss_persen: 4.03,
      risk_reward_ratio: 2,
      status: 'Closed',
      catatan: 'Breakout volume',
    })
    expect(Object.keys(hasil.payload)).toHaveLength(21)
    expect(hasil.payload).not.toHaveProperty('komisi_jual')
    expect(hasil.payload).not.toHaveProperty('pajak_jual')
    expect(hasil.payload).not.toHaveProperty('peringatan')
    expect(hasil.hasilKalkulasi.komisi_jual).toBe(14100)
    expect(hasil.hasilKalkulasi.pajak_jual).toBe(9400)
    expect(hasil.peringatan).toEqual([])
  })

  it('mendukung tarif all-in dan fee_min pada komisi sebelum pajak jual', () => {
    const hasilAllIn = bangunPayloadTransaksiSaham(
      {
        tanggal: '2026-12-30',
        ticker: 'BBCA',
        broker: 'Sekuritas All-In',
        lot: 10,
        harga_entry: 9000,
        stop_loss: 8750,
        take_profit: 9500,
        harga_exit: 9400,
        status: 'Closed',
      },
      { configFee: CONTOH_CONFIG_SAHAM[1] }
    )
    expect(hasilAllIn.hasilKalkulasi.komisi_jual).toBe(23500)
    expect(hasilAllIn.hasilKalkulasi.pajak_jual).toBe(0)
    expect(hasilAllIn.payload.fee_exit).toBe(23500)
    expect(hasilAllIn.payload.profit_loss_nominal).toBe(363000)

    const hasilFeeMin = bangunPayloadTransaksiSaham(
      {
        tanggal: '2026-12-30',
        ticker: 'TLKM',
        broker: 'Sekuritas Fee Min',
        lot: 2,
        harga_entry: 1000,
        stop_loss: 950,
        take_profit: 1150,
        harga_exit: 1100,
        status: 'Closed',
      },
      { configFee: CONTOH_CONFIG_SAHAM[2] }
    )
    expect(hasilFeeMin.payload.modal_posisi).toBe(200000)
    expect(hasilFeeMin.payload.fee_entry).toBe(5000)
    expect(hasilFeeMin.hasilKalkulasi.komisi_jual).toBe(5000)
    expect(hasilFeeMin.hasilKalkulasi.pajak_jual).toBe(220)
    expect(hasilFeeMin.payload.fee_exit).toBe(5220)
    expect(hasilFeeMin.payload.profit_loss_nominal).toBe(9780)
    expect(hasilFeeMin.payload.profit_loss_persen).toBe(4.89)
    expect(hasilFeeMin.payload.risk_reward_ratio).toBe(3)
  })

  it('mendukung status Open dengan FCA fraksi Rp1, override angka 0, dan peringatan SL/TP non-pemblokir', () => {
    const hasilOpen = bangunPayloadTransaksiSaham(
      {
        tanggal: '2026-12-30',
        ticker: 'GOTO',
        broker: 'BRI Sekuritas',
        lot: 5,
        harga_entry: 353,
        stop_loss: 341,
        take_profit: 377,
        papan_pemantauan_khusus: true,
        status: 'Open',
      },
      { configFee: CONTOH_CONFIG_SAHAM[0] }
    )

    expect(hasilOpen.payload.papan_pemantauan_khusus).toBe(true)
    expect(hasilOpen.payload.modal_posisi).toBe(176500)
    expect(hasilOpen.payload.fee_entry).toBe(265)
    expect(hasilOpen.payload.harga_exit).toBeNull()
    expect(hasilOpen.payload.fee_exit).toBeNull()
    expect(hasilOpen.payload.profit_loss_nominal).toBeNull()
    expect(hasilOpen.payload.profit_loss_persen).toBeNull()
    expect(hasilOpen.payload.risk_reward_ratio).toBe(2)

    const hasilOverrideNol = bangunPayloadTransaksiSaham(
      {
        tanggal: '2026-12-30',
        ticker: 'BBRI',
        broker: 'BRI Sekuritas',
        lot: 1,
        harga_entry: 1000,
        stop_loss: 1000,
        take_profit: 1100,
        harga_exit: 1050,
        status: 'Closed',
        fee_entry_override: 0,
        fee_exit_override: 0,
      },
      { configFee: CONTOH_CONFIG_SAHAM[0] }
    )
    expect(hasilOverrideNol.payload.fee_entry).toBe(0)
    expect(hasilOverrideNol.payload.fee_exit).toBe(0)
    expect(hasilOverrideNol.payload.profit_loss_nominal).toBe(5000)
    expect(hasilOverrideNol.payload.profit_loss_persen).toBe(5)
    expect(hasilOverrideNol.payload.risk_reward_ratio).toBe(0)
    expect(hasilOverrideNol.peringatan.length).toBeGreaterThan(0)
  })

  it('menolak arah Short, tanggal invalid, fraksi BEI salah, boolean rusak, lot pecahan, dan catatan non-teks', () => {
    const dasar = {
      tanggal: '2026-12-30',
      ticker: 'BBCA',
      broker: 'BRI Sekuritas',
      lot: 1,
      harga_entry: 1000,
      stop_loss: 950,
      take_profit: 1100,
      status: 'Open',
    }

    expect(() => bangunPayloadTransaksiSaham({ ...dasar, arah: 'Short' })).toThrow('Long')
    expect(() => bangunPayloadTransaksiSaham({ ...dasar, tanggal: '2026-02-29' })).toThrow('YYYY-MM-DD')
    expect(() =>
      bangunPayloadTransaksiSaham({ ...dasar, harga_entry: 353, papan_pemantauan_khusus: false })
    ).toThrow('fraksi BEI')
    expect(() =>
      bangunPayloadTransaksiSaham({ ...dasar, papan_pemantauan_khusus: 'TRUE' })
    ).toThrow('boolean')
    expect(() => bangunPayloadTransaksiSaham({ ...dasar, lot: 1.5 })).toThrow('bilangan bulat')
    expect(() => bangunPayloadTransaksiSaham({ ...dasar, catatan: 123 })).toThrow('teks')
  })
})

describe('useSahamStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    const configFeeStore = useConfigFeeStore()
    configFeeStore.terapkanDaftarConfig(CONTOH_CONFIG_SAHAM)
  })

  it('memuat data dengan token, menormalisasi boolean FCA, mengurutkan terbaru, dan melempar ulang error fetch', async () => {
    apiService.ambilDataSheet.mockResolvedValueOnce([
      {
        id_transaksi: 'tx-1',
        tanggal: '2026-12-28',
        ticker: 'bbca',
        broker: 'BRI Sekuritas',
        arah: 'Long',
        papan_pemantauan_khusus: 'FALSE',
        status: 'Closed',
        profit_loss_nominal: 100000,
        timestamp_input: '2026-12-28T09:00:00+07:00',
      },
      {
        id_transaksi: 'tx-2',
        tanggal: '2026-12-30',
        ticker: 'goto',
        broker: 'BRI Sekuritas',
        arah: 'Long',
        papan_pemantauan_khusus: 'TRUE',
        status: 'Open',
        modal_posisi: 500000,
        fee_entry: 750,
        timestamp_input: '2026-12-30T08:00:00+07:00',
      },
      {
        id_transaksi: 'tx-3',
        tanggal: '2026-12-30',
        ticker: 'tlkm',
        broker: 'BRI Sekuritas',
        arah: 'Long',
        papan_pemantauan_khusus: true,
        status: 'Closed',
        profit_loss_nominal: -50000,
        timestamp_input: '2026-12-30T10:00:00+07:00',
      },
    ])

    const store = useSahamStore()
    await store.ambilDaftarTransaksi()

    expect(apiService.ambilDataSheet).toHaveBeenCalledWith(
      'Transaksi_Saham',
      'token-uji-saham'
    )
    expect(store.sudahDimuat).toBe(true)
    expect(store.daftarTransaksiTerurut.map((item) => item.id_transaksi)).toEqual([
      'tx-3',
      'tx-2',
      'tx-1',
    ])
    expect(store.daftarTransaksiOpen).toHaveLength(1)
    expect(store.daftarTransaksiOpen[0].ticker).toBe('GOTO')
    expect(store.daftarTransaksiOpen[0].papan_pemantauan_khusus).toBe(true)
    expect(store.daftarTransaksiClosed).toHaveLength(2)
    expect(store.ambilTransaksiById('  tx-2 ')?.ticker).toBe('GOTO')

    expect(() => store.terapkanDaftarTransaksi(null)).toThrow()

    apiService.ambilDataSheet.mockRejectedValueOnce(new Error('Koneksi terputus'))
    await expect(store.ambilDaftarTransaksi()).rejects.toThrow('Koneksi terputus')
    expect(store.pesanError).toBe('Koneksi terputus')
  })

  it('menghitung ringkasan performa tanpa crash saat terdapat sel angka rusak di Sheet (L13)', () => {
    const store = useSahamStore()
    store.terapkanDaftarTransaksi([
      {
        id_transaksi: 'tx-1',
        tanggal: '2026-12-28',
        ticker: 'BBCA',
        status: 'Closed',
        profit_loss_nominal: 100000,
      },
      {
        id_transaksi: 'tx-2',
        tanggal: '2026-12-29',
        ticker: 'TLKM',
        status: 'Closed',
        profit_loss_nominal: -50000,
      },
      {
        id_transaksi: 'tx-3',
        tanggal: '2026-12-30',
        ticker: 'ASII',
        status: 'Closed',
        profit_loss_nominal: 'rusak-abc',
      },
      {
        id_transaksi: 'tx-4',
        tanggal: '2026-12-30',
        ticker: 'BBRI',
        status: 'Open',
        modal_posisi: 500000,
        fee_entry: 'nan-xyz',
      },
      {
        id_transaksi: 'tx-5',
        tanggal: '2026-12-30',
        ticker: 'BMRI',
        status: 'Open',
        modal_posisi: 'teks-rusak',
        fee_entry: 1500,
      },
    ])

    expect(store.ringkasanPerforma).toEqual({
      totalTransaksi: 5,
      jumlahOpen: 2,
      jumlahClosed: 3,
      jumlahMenang: 1,
      jumlahKalah: 1,
      jumlahImpas: 0,
      totalProfitLoss: 50000,
      winRate: 50,
      totalFeeEntryOpen: 1500,
      totalModalTerikatOpen: 500000,
    })
    expect(store.totalProfitLoss).toBe(50000)
    expect(store.winRate).toBe(50)
    expect(store.peringatanData).toHaveLength(3)
  })

  it('membedakan hasil simpan sukses penuh, reload gagal (L14), validasi lokal, dan error API', async () => {
    const store = useSahamStore()
    const inputValid = {
      tanggal: '2026-12-30',
      ticker: 'bbca',
      broker: 'BRI Sekuritas',
      lot: 10,
      harga_entry: 9000,
      stop_loss: 8750,
      take_profit: 9500,
      harga_exit: 9400,
      status: 'Closed',
    }

    apiService.simpanTransaksi.mockResolvedValueOnce({ id_transaksi: 'tx-baru-1' })
    apiService.ambilDataSheet.mockResolvedValueOnce([
      { id_transaksi: 'tx-baru-1', ticker: 'BBCA', status: 'Closed', profit_loss_nominal: 363000 },
    ])

    const hasilSukses = await store.simpanTransaksiBaru(inputValid)
    expect(hasilSukses).toEqual({
      simpanBerhasil: true,
      reloadBerhasil: true,
      id_transaksi: 'tx-baru-1',
      error: '',
      statusCode: 200,
      peringatan: [],
    })
    expect(apiService.simpanTransaksi).toHaveBeenCalledWith(
      'Transaksi_Saham',
      expect.objectContaining({
        ticker: 'BBCA',
        modal_posisi: 9000000,
        profit_loss_nominal: 363000,
      }),
      'token-uji-saham'
    )

    apiService.simpanTransaksi.mockResolvedValueOnce({ id_transaksi: 'tx-baru-2' })
    apiService.ambilDataSheet.mockRejectedValueOnce(new Error('Timeout server'))

    const hasilParsial = await store.simpanTransaksiBaru(inputValid)
    expect(hasilParsial.simpanBerhasil).toBe(true)
    expect(hasilParsial.reloadBerhasil).toBe(false)
    expect(hasilParsial.id_transaksi).toBe('tx-baru-2')
    expect(store.pesanError).toContain('tidak terjadi input ganda')

    apiService.simpanTransaksi.mockClear()
    const gagalLokal = await store.simpanTransaksiBaru({ ...inputValid, arah: 'Short' })
    expect(gagalLokal.simpanBerhasil).toBe(false)
    expect(gagalLokal.statusCode).toBe(400)
    expect(apiService.simpanTransaksi).not.toHaveBeenCalled()

    apiService.simpanTransaksi.mockRejectedValueOnce(new apiService.ApiError('Server sibuk', 429))
    const gagalApi = await store.simpanTransaksiBaru(inputValid)
    expect(gagalApi).toEqual({
      simpanBerhasil: false,
      reloadBerhasil: false,
      id_transaksi: null,
      error: 'Server sibuk',
      statusCode: 429,
      peringatan: [],
    })
  })

  it('mempertahankan snapshot tarif lama saat menutup posisi Open serta mendukung broker non-aktif', async () => {
    const store = useSahamStore()
    const configFeeStore = useConfigFeeStore()

    store.terapkanDaftarTransaksi([
      {
        id_transaksi: 'tx-open-1',
        tanggal: '2026-12-20',
        ticker: 'BBCA',
        broker: 'BRI Sekuritas',
        arah: 'Long',
        lot: 10,
        harga_entry: 9000,
        stop_loss: 8750,
        take_profit: 9500,
        papan_pemantauan_khusus: false,
        fee_entry_rate_snapshot: 0.15,
        fee_exit_rate_snapshot: 0.15,
        pajak_jual_snapshot: 0.1,
        status: 'Open',
      },
    ])

    // Simulasi perubahan tarif di tab Konfigurasi_Fee setelah transaksi dibuka
    configFeeStore.terapkanDaftarConfig([
      {
        ...CONTOH_CONFIG_SAHAM[0],
        fee_entry_rate: 0.19,
        fee_exit_rate: 0.29,
        pajak_jual_persen: 0.2,
      },
      CONTOH_CONFIG_SAHAM[3],
    ])

    apiService.updateTransaksi.mockResolvedValueOnce({ id_transaksi: 'tx-open-1' })
    apiService.ambilDataSheet.mockResolvedValueOnce([])

    const hasilTutup = await store.updateTransaksiSaham('  tx-open-1 ', {
      tanggal: '2026-12-20',
      ticker: 'BBCA',
      broker: 'BRI Sekuritas',
      lot: 10,
      harga_entry: 9000,
      stop_loss: 8750,
      take_profit: 9500,
      harga_exit: 9400,
      papan_pemantauan_khusus: false,
      status: 'Closed',
    })

    expect(hasilTutup.simpanBerhasil).toBe(true)
    expect(apiService.updateTransaksi).toHaveBeenCalledWith(
      'Transaksi_Saham',
      'tx-open-1',
      expect.objectContaining({
        fee_entry_rate_snapshot: 0.15,
        fee_exit_rate_snapshot: 0.15,
        pajak_jual_snapshot: 0.1,
        fee_entry: 13500,
        fee_exit: 23500,
        profit_loss_nominal: 363000,
      }),
      'token-uji-saham'
    )

    // Uji edit transaksi dengan tarif baru eksplisit pada broker non-aktif
    apiService.updateTransaksi.mockResolvedValueOnce({ id_transaksi: 'tx-lama-1' })
    apiService.ambilDataSheet.mockResolvedValueOnce([])
    const hasilNonAktif = await store.updateTransaksiSaham('tx-lama-1', {
      tanggal: '2026-12-10',
      ticker: 'TLKM',
      broker: 'Sekuritas Lama',
      lot: 1,
      harga_entry: 1000,
      stop_loss: 950,
      take_profit: 1100,
      harga_exit: 1100,
      fee_entry_rate: 0.2,
      fee_exit_rate: 0.2,
      pajak_jual_persen: 0.1,
      status: 'Closed',
    })
    expect(hasilNonAktif.simpanBerhasil).toBe(true)

    const idKosong = await store.updateTransaksiSaham('   ', {})
    expect(idKosong.simpanBerhasil).toBe(false)
    expect(idKosong.statusCode).toBe(400)
  })
})