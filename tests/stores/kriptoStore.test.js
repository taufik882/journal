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
  ambilDataSheet: vi.fn(),
  simpanTransaksi: vi.fn(),
  updateTransaksi: vi.fn(),
}))

vi.mock('@/stores/authStore', () => ({
  useAuthStore: () => ({
    token: 'token-uji-kripto',
  }),
}))

import * as apiService from '@/services/apiService'
import { useConfigFeeStore } from '@/stores/configFeeStore'
import { bangunPayloadKripto, useKriptoStore } from '@/stores/kriptoStore'
import { hitungRingkasanPerforma } from '@/utils/tradeCalculators'

describe('hitungRingkasanPerforma untuk Kripto Spot Net-from-Modal', () => {
  it('tidak menghitung ganda fee_entry pada modal terikat posisi Open Kripto Spot', () => {
    const hasil = hitungRingkasanPerforma(
      [
        {
          tipe_produk: 'Spot',
          status: 'Open',
          modal_margin: 1002000,
          fee_entry: 2000,
        },
        {
          tipe_produk: 'Futures',
          status: 'Open',
          modal_margin: 100,
          fee_entry: 0.5,
        },
      ],
      { mataUang: 'USD' }
    )

    expect(hasil.jumlahOpen).toBe(2)
    expect(hasil.totalFeeEntryOpen).toBe(2000.5)
    expect(hasil.totalModalTerikatOpen).toBe(1000100)
  })

  it('membatasi modal terikat Spot ke 0 bila fee_entry melebihi modal_margin', () => {
    const hasil = hitungRingkasanPerforma(
      [
        {
          tipe_produk: 'Spot',
          status: 'Open',
          modal_margin: 500,
          fee_entry: 1000,
        },
      ],
      { mataUang: 'IDR' }
    )

    expect(hasil.totalFeeEntryOpen).toBe(1000)
    expect(hasil.totalModalTerikatOpen).toBe(0)
  })

  it('tetap mempertahankan modal_posisi penuh untuk transaksi Saham Open', () => {
    const hasil = hitungRingkasanPerforma(
      [
        {
          status: 'Open',
          modal_posisi: 9000000,
          fee_entry: 13500,
        },
      ],
      { mataUang: 'IDR' }
    )

    expect(hasil.totalFeeEntryOpen).toBe(13500)
    expect(hasil.totalModalTerikatOpen).toBe(9000000)
  })
})

describe('bangunPayloadKripto', () => {
  it('menghitung Kripto Spot IDR Closed dengan model Net-from-Modal eksak', () => {
    const { payload, peringatan } = bangunPayloadKripto({
      tanggal: '2026-12-30',
      koin: 'btc',
      broker: 'Exchange Lokal',
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      arah: 'Long',
      status: 'Closed',
      modal_margin: 1002000,
      harga_entry: 1000000000,
      stop_loss: 950000000,
      take_profit: 1100000000,
      harga_exit: 1100000000,
      fee_entry_rate: 0.2,
      fee_exit_rate: 0.2,
      fee_min: 0,
      pajak_jual_persen: 0,
      catatan: 'Akumulasi spot',
    })

    expect(peringatan).toEqual([])
    expect(payload.koin).toBe('BTC')
    expect(payload.leverage).toBe(1)
    expect(payload.mode_margin).toBe('')
    expect(payload.harga_likuidasi).toBeNull()
    expect(payload.funding_fee).toBe(0)
    expect(payload.fee_entry).toBe(2000)
    expect(payload.jumlah_koin).toBe(0.001)
    expect(payload.fee_exit).toBe(2200)
    expect(payload.profit_loss_nominal).toBe(95800)
    expect(payload.profit_loss_persen).toBe(9.56)
    expect(payload.roe_persen).toBeNull()
    expect(payload.risk_reward_ratio).toBe(2)
  })

  it('menormalkan USDT ke USD dan mendukung pajak_jual_persen pada Spot USD', () => {
    const { payload } = bangunPayloadKripto({
      tanggal: '2026-12-30',
      koin: 'eth',
      broker: 'Exchange Global',
      tipe_produk: 'Spot',
      mata_uang: 'USDT',
      arah: 'Long',
      status: 'Closed',
      modal_margin: 100.1,
      harga_entry: 50000,
      stop_loss: 45000,
      take_profit: 60000,
      harga_exit: 60000,
      fee_entry_rate: 0.1,
      fee_exit_rate: 0.1,
      pajak_jual_persen: 0.15,
    })

    expect(payload.mata_uang).toBe('USD')
    expect(payload.fee_entry).toBe(0.1)
    expect(payload.jumlah_koin).toBe(0.002)
    expect(payload.fee_exit).toBe(0.3)
    expect(payload.profit_loss_nominal).toBe(19.6)
    expect(payload.profit_loss_persen).toBe(19.58)
  })

  it('menghormati override manual fee_entry bernilai 0 dan jumlah_koin_override', () => {
    const hasilNol = bangunPayloadKripto({
      tanggal: '2026-12-30',
      koin: 'BTC',
      broker: 'Exchange Lokal',
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      status: 'Open',
      modal_margin: 1000000,
      harga_entry: 1000000000,
      stop_loss: 950000000,
      take_profit: 1100000000,
      fee_entry_rate: 0.2,
      fee_entry_override: 0,
    })

    expect(hasilNol.payload.fee_entry).toBe(0)
    expect(hasilNol.payload.jumlah_koin).toBe(0.001)
    expect(hasilNol.payload.harga_exit).toBeNull()
    expect(hasilNol.payload.fee_exit).toBeNull()
    expect(hasilNol.payload.profit_loss_nominal).toBeNull()

    const hasilKoin = bangunPayloadKripto({
      tanggal: '2026-12-30',
      koin: 'BTC',
      broker: 'Exchange Lokal',
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      status: 'Open',
      modal_margin: 1002000,
      harga_entry: 1000000000,
      stop_loss: 950000000,
      take_profit: 1100000000,
      fee_entry_rate: 0.2,
      jumlah_koin_override: 0.00125,
    })

    expect(hasilKoin.payload.fee_entry).toBe(2000)
    expect(hasilKoin.payload.jumlah_koin).toBe(0.00125)
  })

  it('menghitung Kripto Futures USD Long dan Short dengan funding_fee dan ROE', () => {
    const hasilLong = bangunPayloadKripto({
      tanggal: '2026-12-30',
      koin: 'BTC',
      broker: 'Exchange Futures',
      tipe_produk: 'Futures',
      mata_uang: 'USDT',
      arah: 'Long',
      status: 'Closed',
      modal_margin: 100,
      leverage: 10,
      mode_margin: 'Isolated',
      harga_entry: 50000,
      stop_loss: 49000,
      take_profit: 52000,
      harga_exit: 52000,
      harga_likuidasi: 45500,
      fee_entry_rate: 0.05,
      fee_exit_rate: 0.05,
      funding_fee: -0.25,
    })

    expect(hasilLong.payload.mata_uang).toBe('USD')
    expect(hasilLong.payload.jumlah_koin).toBe(0.02)
    expect(hasilLong.payload.fee_entry).toBe(0.5)
    expect(hasilLong.payload.fee_exit).toBe(0.52)
    expect(hasilLong.payload.funding_fee).toBe(-0.25)
    expect(hasilLong.payload.profit_loss_nominal).toBe(38.73)
    expect(hasilLong.payload.profit_loss_persen).toBe(4)
    expect(hasilLong.payload.roe_persen).toBe(38.73)
    expect(hasilLong.payload.risk_reward_ratio).toBe(2)

    const hasilShort = bangunPayloadKripto({
      tanggal: '2026-12-30',
      koin: 'ETH',
      broker: 'Exchange Futures',
      tipe_produk: 'Futures',
      mata_uang: 'USD',
      arah: 'Short',
      status: 'Closed',
      modal_margin: 200,
      leverage: 5,
      mode_margin: 'Cross',
      harga_entry: 2000,
      stop_loss: 2100,
      take_profit: 1800,
      harga_exit: 1900,
      fee_entry_rate: 0.04,
      fee_exit_rate: 0.04,
      funding_fee: 0.5,
    })

    expect(hasilShort.payload.jumlah_koin).toBe(0.5)
    expect(hasilShort.payload.fee_entry).toBe(0.4)
    expect(hasilShort.payload.fee_exit).toBe(0.38)
    expect(hasilShort.payload.profit_loss_nominal).toBe(49.72)
    expect(hasilShort.payload.profit_loss_persen).toBe(5)
    expect(hasilShort.payload.roe_persen).toBe(24.86)
  })

  it('menyimpan harga_likuidasi dan funding_fee pada posisi Futures Open dan mengembalikan warning SL/TP', () => {
    const { payload, peringatan } = bangunPayloadKripto({
      tanggal: '2026-12-30',
      koin: 'ETH',
      broker: 'Exchange Futures',
      tipe_produk: 'Futures',
      mata_uang: 'USD',
      arah: 'Short',
      status: 'Open',
      modal_margin: 200,
      leverage: 5,
      mode_margin: 'Isolated',
      harga_entry: 2000,
      stop_loss: 1950,
      take_profit: 1800,
      harga_likuidasi: 2350,
      funding_fee: -0.15,
      fee_entry_rate: 0.05,
    })

    expect(payload.harga_likuidasi).toBe(2350)
    expect(payload.funding_fee).toBe(-0.15)
    expect(payload.harga_exit).toBeNull()
    expect(payload.fee_exit).toBeNull()
    expect(payload.profit_loss_nominal).toBeNull()
    expect(payload.roe_persen).toBeNull()
    expect(payload.risk_reward_ratio).toBe(0)
    expect(peringatan.length).toBeGreaterThan(0)
  })

  it('menolak Spot Short, Futures IDR, serta angka terlalu kecil setelah pembulatan', () => {
    expect(() =>
      bangunPayloadKripto({
        tanggal: '2026-12-30',
        koin: 'BTC',
        broker: 'Exchange Lokal',
        tipe_produk: 'Spot',
        mata_uang: 'IDR',
        arah: 'Short',
        modal_margin: 1000000,
        harga_entry: 1000000000,
        stop_loss: 950000000,
        take_profit: 1100000000,
        harga_exit: 1100000000,
      })
    ).toThrow(/Long/i)

    expect(() =>
      bangunPayloadKripto({
        tanggal: '2026-12-30',
        koin: 'BTC',
        broker: 'Exchange Futures',
        tipe_produk: 'Futures',
        mata_uang: 'IDR',
        arah: 'Long',
        leverage: 5,
        modal_margin: 1000000,
        harga_entry: 1000000000,
        stop_loss: 950000000,
        take_profit: 1100000000,
        harga_exit: 1100000000,
      })
    ).toThrow(/USD/i)

    expect(() =>
      bangunPayloadKripto({
        tanggal: '2026-12-30',
        koin: 'MEME',
        broker: 'Exchange Global',
        tipe_produk: 'Spot',
        mata_uang: 'USD',
        status: 'Open',
        modal_margin: 0.001,
        harga_entry: 1,
        stop_loss: 0.9,
        take_profit: 1.1,
      })
    ).toThrow(/pembulatan/i)
  })

  it('tidak mencampur config aktif bila tarif eksplisit dikirim oleh form', () => {
    const cariConfig = vi.fn(() => ({
      fee_entry_rate: 0.25,
      fee_exit_rate: 0.25,
      fee_min: 5000,
      pajak_jual_persen: 0.5,
    }))

    const { payload } = bangunPayloadKripto(
      {
        tanggal: '2026-12-30',
        koin: 'BTC',
        broker: 'Exchange Lokal',
        tipe_produk: 'Spot',
        mata_uang: 'IDR',
        status: 'Closed',
        modal_margin: 1002000,
        harga_entry: 1000000000,
        stop_loss: 950000000,
        take_profit: 1100000000,
        harga_exit: 1100000000,
        fee_entry_rate: 0.2,
        fee_exit_rate: 0.2,
      },
      { cariConfig }
    )

    expect(cariConfig).not.toHaveBeenCalled()
    expect(payload.fee_entry).toBe(2000)
    expect(payload.fee_exit).toBe(2200)
  })
})

describe('useKriptoStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('memakai Konfigurasi_Fee otomatis saat menyimpan dan menangani gagal reload L14', async () => {
    const configStore = useConfigFeeStore()
    configStore.terapkanDaftarConfig([
      {
        id_config: 'cfg-1',
        nama_broker: 'Exchange Lokal',
        instrumen: 'Kripto',
        tipe_produk: 'Spot',
        mata_uang: 'IDR',
        tipe_fee: 'persen',
        fee_entry_rate: 0.2,
        fee_exit_rate: 0.2,
        fee_min: 0,
        pajak_jual_persen: 0,
        aktif: true,
        catatan: '',
      },
    ])

    apiService.simpanTransaksi.mockResolvedValueOnce({ id_transaksi: 'kr-001' })
    apiService.ambilDataSheet.mockRejectedValueOnce(new Error('Timeout jaringan'))

    const store = useKriptoStore()
    const hasil = await store.simpanTransaksiBaru({
      tanggal: '2026-12-30',
      koin: 'BTC',
      broker: 'Exchange Lokal',
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      status: 'Open',
      modal_margin: 1002000,
      harga_entry: 1000000000,
      stop_loss: 950000000,
      take_profit: 1100000000,
    })

    expect(apiService.simpanTransaksi).toHaveBeenCalledWith(
      'Transaksi_Kripto',
      expect.objectContaining({
        fee_entry_rate_snapshot: 0.2,
        fee_exit_rate_snapshot: 0.2,
        fee_entry: 2000,
        jumlah_koin: 0.001,
      }),
      'token-uji-kripto'
    )
    expect(hasil.simpanBerhasil).toBe(true)
    expect(hasil.reloadBerhasil).toBe(false)
    expect(hasil.id_transaksi).toBe('kr-001')
    expect(hasil.error).toContain('Muat Ulang')
  })

  it('melempar ulang error pada ambilDaftarTransaksi (L6)', async () => {
    apiService.ambilDataSheet.mockRejectedValueOnce(new Error('Server gagal'))

    const store = useKriptoStore()
    await expect(store.ambilDaftarTransaksi()).rejects.toThrow('Server gagal')
    expect(store.pesanError).toBe('Server gagal')
  })

  it('menolak updateTransaksiKripto tanpa ID dan memanggil API dengan urutan benar', async () => {
    const store = useKriptoStore()
    const gagalId = await store.updateTransaksiKripto('', {})
    expect(gagalId.simpanBerhasil).toBe(false)
    expect(apiService.updateTransaksi).not.toHaveBeenCalled()

    apiService.updateTransaksi.mockResolvedValueOnce({ id_transaksi: 'kr-10' })
    apiService.ambilDataSheet.mockResolvedValueOnce([])

    const hasil = await store.updateTransaksiKripto('kr-10', {
      tanggal: '2026-12-30',
      koin: 'ETH',
      broker: 'Exchange Futures',
      tipe_produk: 'Futures',
      mata_uang: 'USD',
      arah: 'Long',
      status: 'Open',
      modal_margin: 100,
      leverage: 10,
      mode_margin: 'Isolated',
      harga_entry: 2000,
      stop_loss: 1900,
      take_profit: 2200,
      fee_entry_rate: 0.05,
    })

    expect(hasil.simpanBerhasil).toBe(true)
    expect(hasil.reloadBerhasil).toBe(true)
    expect(apiService.updateTransaksi).toHaveBeenCalledWith(
      'Transaksi_Kripto',
      'kr-10',
      expect.objectContaining({
        tipe_produk: 'Futures',
        mata_uang: 'USD',
        fee_entry: 0.5,
      }),
      'token-uji-kripto'
    )
  })

  it('memisahkan ringkasan Spot IDR, Spot USD, Futures USD dan melaporkan data rusak', () => {
    const store = useKriptoStore()
    store.terapkanDaftarTransaksi([
      {
        id_transaksi: 's-idr-1',
        tanggal: '2026-12-28',
        koin: 'BTC',
        broker: 'Lokal',
        tipe_produk: 'spot',
        mata_uang: 'idr',
        status: 'Open',
        modal_margin: 1002000,
        fee_entry: 2000,
      },
      {
        id_transaksi: 's-idr-2',
        tanggal: '2026-12-29',
        koin: 'ETH',
        broker: 'Lokal',
        tipe_produk: 'Spot',
        mata_uang: 'IDR',
        status: 'Closed',
        profit_loss_nominal: 95800,
      },
      {
        id_transaksi: 's-usd-1',
        tanggal: '2026-12-29',
        koin: 'SOL',
        broker: 'Global',
        tipe_produk: 'Spot',
        mata_uang: 'USDT',
        status: 'Closed',
        profit_loss_nominal: 19.6,
      },
      {
        id_transaksi: 'f-usd-1',
        tanggal: '2026-12-30',
        koin: 'BTC',
        broker: 'Global',
        tipe_produk: 'Futures',
        mata_uang: 'USD',
        status: 'Closed',
        funding_fee: -0.25,
        profit_loss_nominal: 38.73,
      },
      {
        id_transaksi: 'f-usd-2',
        tanggal: '2026-12-30',
        koin: 'ETH',
        broker: 'Global',
        tipe_produk: 'Futures',
        mata_uang: 'USDT',
        status: 'Closed',
        funding_fee: 0.5,
        profit_loss_nominal: -10,
      },
      {
        id_transaksi: 'rusak-1',
        tanggal: '2026-12-30',
        koin: 'DOGE',
        broker: 'Global',
        tipe_produk: 'Margin',
        mata_uang: 'USD',
        status: 'Closed',
        profit_loss_nominal: 5,
      },
      {
        id_transaksi: 'rusak-2',
        tanggal: '2026-12-30',
        koin: 'ADA',
        broker: 'Lokal',
        tipe_produk: 'Spot',
        mata_uang: 'IDR',
        status: 'Closed',
        profit_loss_nominal: 'bukan-angka',
      },
    ])

    expect(store.ringkasanSpotIdr.totalModalTerikatOpen).toBe(1000000)
    expect(store.ringkasanSpotIdr.totalFeeEntryOpen).toBe(2000)
    expect(store.ringkasanSpotIdr.totalProfitLoss).toBe(95800)
    expect(store.ringkasanSpotIdr.winRate).toBe(100)

    expect(store.ringkasanSpotUsd.totalProfitLoss).toBe(19.6)
    expect(store.ringkasanSpotUsd.jumlahClosed).toBe(1)

    expect(store.ringkasanFuturesUsd.totalProfitLoss).toBe(28.73)
    expect(store.ringkasanFuturesUsd.winRate).toBe(50)
    expect(store.totalFundingFeeClosedFutures).toBe(0.25)

    expect(store.peringatanData.length).toBe(2)
    expect(store.daftarTransaksiTerurut[0].tanggal).toBe('2026-12-30')
    expect(store.ambilTransaksiById('s-usd-1')?.mata_uang).toBe('USD')
  })
})