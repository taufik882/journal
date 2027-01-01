import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const apiMocks = vi.hoisted(() => ({
  ambilDataSheet: vi.fn(),
  simpanTransaksi: vi.fn(),
  updateTransaksi: vi.fn(),
}))

vi.mock('@/services/apiService', () => ({
  NAMA_SHEET: {
    SAHAM: 'Transaksi_Saham',
    KRIPTO: 'Transaksi_Kripto',
    FOREX: 'Transaksi_Forex',
    MODAL: 'Modal_Broker',
    CONFIG_FEE: 'Konfigurasi_Fee',
  },
  ambilDataSheet: apiMocks.ambilDataSheet,
  simpanTransaksi: apiMocks.simpanTransaksi,
  updateTransaksi: apiMocks.updateTransaksi,
}))

vi.mock('@/stores/authStore', () => ({
  useAuthStore: () => ({ token: 'token-uji' }),
}))

import { useConfigFeeStore } from '@/stores/configFeeStore'
import {
  ambilTarifFeeForexDariConfig,
  bangunPayloadForex,
  useForexStore,
} from '@/stores/forexStore'

describe('forexStore dan kalkulasi transaksi Forex', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  describe('ambilTarifFeeForexDariConfig', () => {
    it('menjumlahkan tarif per_lot entry dan exit secara tepat menggunakan Decimal', () => {
      const tunggal = ambilTarifFeeForexDariConfig({
        tipe_fee: 'per_lot',
        fee_entry_rate: 7,
        fee_exit_rate: 0,
      })
      expect(tunggal).toEqual({ feePerLot: 7, feeEntryFlat: null, peringatan: [] })

      const terpisah = ambilTarifFeeForexDariConfig({
        tipe_fee: 'per_lot',
        fee_entry_rate: 3.5,
        fee_exit_rate: 3.5,
      })
      expect(terpisah).toEqual({ feePerLot: 7, feeEntryFlat: null, peringatan: [] })
    })

    it('memetakan tipe_fee flat ke feeEntryFlat dan memberi peringatan untuk tipe persen', () => {
      const flat = ambilTarifFeeForexDariConfig({
        tipe_fee: 'flat',
        fee_entry_rate: 5,
        fee_exit_rate: 0,
      })
      expect(flat).toEqual({ feePerLot: 0, feeEntryFlat: 5, peringatan: [] })

      const persen = ambilTarifFeeForexDariConfig({
        tipe_fee: 'persen',
        fee_entry_rate: 0.1,
        fee_exit_rate: 0,
      })
      expect(persen.feePerLot).toBe(0)
      expect(persen.feeEntryFlat).toBeNull()
      expect(persen.peringatan.length).toBe(1)
    })

    it('menolak tarif negatif pada Konfigurasi_Fee', () => {
      expect(() =>
        ambilTarifFeeForexDariConfig({
          tipe_fee: 'per_lot',
          fee_entry_rate: -2,
          fee_exit_rate: 0,
        })
      ).toThrow('tidak boleh negatif')
    })
  })

  describe('ambilDaftarTransaksi', () => {
    it('menormalisasi tanggal, pair, dan broker serta mengurutkan terbaru terlebih dahulu', async () => {
      apiMocks.ambilDataSheet.mockResolvedValue([
        {
          id_transaksi: 'fx-1',
          tanggal: '2026-12-20T00:00:00+07:00',
          pair: ' eurusd ',
          broker: ' Exness ',
          mata_uang: 'usd',
          status: 'Closed',
          profit_loss_nominal: 15,
          timestamp_input: '2026-12-20T10:00:00+07:00',
        },
        {
          id_transaksi: 'fx-2',
          tanggal: '2026-12-28',
          pair: 'xauusd',
          broker: 'IC Markets',
          mata_uang: '',
          status: 'Open',
          timestamp_input: '2026-12-28T09:00:00+07:00',
        },
      ])

      const store = useForexStore()
      await store.ambilDaftarTransaksi()

      expect(apiMocks.ambilDataSheet).toHaveBeenCalledWith('Transaksi_Forex', 'token-uji')
      expect(store.sudahDimuat).toBe(true)
      expect(store.daftarTransaksiTerurut.map((item) => item.id_transaksi)).toEqual([
        'fx-2',
        'fx-1',
      ])
      expect(store.daftarTransaksiTerurut[1].tanggal).toBe('2026-12-20')
      expect(store.daftarTransaksiTerurut[1].pair).toBe('EURUSD')
      expect(store.daftarTransaksiTerurut[1].broker).toBe('Exness')
      expect(store.daftarTransaksiTerurut[0].mata_uang).toBe('USD')
    })

    it('melempar ulang error fetch dan menyimpan pesanError (L6)', async () => {
      apiMocks.ambilDataSheet.mockRejectedValue(new Error('Koneksi terputus'))
      const store = useForexStore()

      await expect(store.ambilDaftarTransaksi()).rejects.toThrow('Koneksi terputus')
      expect(store.pesanError).toBe('Koneksi terputus')
      expect(store.sedangMemuat).toBe(false)
    })
  })

  describe('simpanTransaksiBaru dan kalkulasi pair', () => {
    it('menghitung QUOTE_USD (EURUSD) dengan fee config, swap negatif, dan modal_margin', async () => {
      const configStore = useConfigFeeStore()
      configStore.terapkanDaftarConfig([
        {
          id_config: 'cfg-1',
          nama_broker: 'IC Markets',
          instrumen: 'Forex',
          tipe_produk: 'Standar',
          mata_uang: 'USD',
          tipe_fee: 'per_lot',
          fee_entry_rate: 7,
          fee_exit_rate: 0,
          aktif: true,
        },
      ])

      apiMocks.simpanTransaksi.mockResolvedValue({ id_transaksi: 'fx-new-1' })
      apiMocks.ambilDataSheet.mockResolvedValue([])

      const store = useForexStore()
      const hasil = await store.simpanTransaksiBaru({
        tanggal: '2026-12-30',
        pair: 'eur/usd',
        broker: 'IC Markets',
        arah: 'Long',
        status: 'Closed',
        lot: 0.1,
        harga_entry: 1.1,
        stop_loss: 1.095,
        take_profit: 1.11,
        harga_exit: 1.105,
        swap: -1.5,
        modal_margin: 100,
        catatan: 'Breakout sesi London',
      })

      expect(hasil.simpanBerhasil).toBe(true)
      expect(hasil.reloadBerhasil).toBe(true)
      expect(hasil.id_transaksi).toBe('fx-new-1')
      expect(apiMocks.simpanTransaksi).toHaveBeenCalledWith(
        'Transaksi_Forex',
        expect.objectContaining({
          pair: 'EURUSD',
          mata_uang: 'USD',
          contract_size: 100000,
          fee_per_lot_snapshot: 7,
          fee_entry: 0.7,
          fee_exit: 0,
          swap: -1.5,
          modal_margin: 100,
          profit_loss_nominal: 47.8,
          profit_loss_persen: 47.8,
          risk_reward_ratio: 2,
          status: 'Closed',
        }),
        'token-uji'
      )
    })

    it('menghitung BASE_USD (USDJPY Short) dan mendukung override fee_entry menjadi 0', async () => {
      const configStore = useConfigFeeStore()
      configStore.terapkanDaftarConfig([
        {
          nama_broker: 'Exness',
          instrumen: 'Forex',
          tipe_produk: 'Standar',
          mata_uang: 'USD',
          tipe_fee: 'per_lot',
          fee_entry_rate: 7,
          fee_exit_rate: 0,
          aktif: true,
        },
      ])

      apiMocks.simpanTransaksi.mockResolvedValue({ id_transaksi: 'fx-jpy' })
      apiMocks.ambilDataSheet.mockResolvedValue([])

      const store = useForexStore()
      const hasil = await store.simpanTransaksiBaru({
        tanggal: '2026-12-30',
        pair: 'USDJPY',
        broker: 'Exness',
        arah: 'Short',
        status: 'Closed',
        lot: 0.5,
        harga_entry: 150,
        stop_loss: 150.5,
        take_profit: 148,
        harga_exit: 149,
        fee_entry_override: 0,
      })

      expect(hasil.simpanBerhasil).toBe(true)
      expect(hasil.payload.fee_per_lot_snapshot).toBe(7)
      expect(hasil.payload.fee_entry).toBe(0)
      expect(hasil.payload.profit_loss_nominal).toBe(335.57)
      expect(hasil.payload.profit_loss_persen).toBe('')
      expect(hasil.payload.risk_reward_ratio).toBe(4)
    })

    it('menolak cross pair tanpa kurs_konversi_usd atau pip_value dan mendukung keduanya', () => {
      const dasar = {
        tanggal: '2026-12-30',
        pair: 'GBPJPY',
        broker: 'Exness',
        arah: 'Long',
        status: 'Closed',
        lot: 0.1,
        harga_entry: 190,
        stop_loss: 189.5,
        take_profit: 191.5,
        harga_exit: 191,
      }

      expect(() => bangunPayloadForex(dasar)).toThrow('kurs konversi USD atau pip value')

      const denganKurs = bangunPayloadForex({ ...dasar, kurs_konversi_usd: 0.0065 })
      expect(denganKurs.payload.profit_loss_nominal).toBe(65)

      const denganPip = bangunPayloadForex({ ...dasar, pip_value: 0.65 })
      expect(denganPip.payload.profit_loss_nominal).toBe(65)
    })

    it('memakai contract_size default 100 untuk XAUUSD dan mendukung swap positif', () => {
      const hasil = bangunPayloadForex({
        tanggal: '2026-12-30',
        pair: 'XAUUSD',
        broker: 'Exness',
        arah: 'Long',
        status: 'Closed',
        lot: 0.1,
        harga_entry: 2600,
        stop_loss: 2595,
        take_profit: 2615,
        harga_exit: 2610,
        fee_per_lot: 5,
        swap: 2,
      })

      expect(hasil.payload.contract_size).toBe(100)
      expect(hasil.payload.fee_entry).toBe(0.5)
      expect(hasil.payload.profit_loss_nominal).toBe(101.5)
    })

    it('menerapkan fee flat dari Konfigurasi_Fee saat tanpa override manual', async () => {
      const configStore = useConfigFeeStore()
      configStore.terapkanDaftarConfig([
        {
          nama_broker: 'Broker Flat',
          instrumen: 'Forex',
          tipe_produk: 'Standar',
          mata_uang: 'USD',
          tipe_fee: 'flat',
          fee_entry_rate: 5,
          fee_exit_rate: 0,
          aktif: true,
        },
      ])

      apiMocks.simpanTransaksi.mockResolvedValue({ id_transaksi: 'fx-flat' })
      apiMocks.ambilDataSheet.mockResolvedValue([])

      const store = useForexStore()
      const hasil = await store.simpanTransaksiBaru({
        tanggal: '2026-12-30',
        pair: 'EURUSD',
        broker: 'Broker Flat',
        arah: 'Long',
        status: 'Closed',
        lot: 0.2,
        harga_entry: 1.1,
        stop_loss: 1.098,
        take_profit: 1.104,
        harga_exit: 1.102,
      })

      expect(hasil.payload.fee_per_lot_snapshot).toBe(0)
      expect(hasil.payload.fee_entry).toBe(5)
      expect(hasil.payload.profit_loss_nominal).toBe(35)
    })

    it('mengosongkan kolom exit untuk posisi Open namun langsung mencatat fee_entry', () => {
      const hasil = bangunPayloadForex({
        tanggal: '2026-12-30',
        pair: 'EURUSD',
        broker: 'IC Markets',
        arah: 'Long',
        status: 'Open',
        lot: 0.2,
        harga_entry: 1.1,
        stop_loss: 1.095,
        take_profit: 1.11,
        fee_per_lot: 7,
      })

      expect(hasil.payload.status).toBe('Open')
      expect(hasil.payload.fee_entry).toBe(1.4)
      expect(hasil.payload.harga_exit).toBe('')
      expect(hasil.payload.fee_exit).toBe('')
      expect(hasil.payload.profit_loss_nominal).toBe('')
      expect(hasil.payload.profit_loss_persen).toBe('')
    })

    it('menolak mata uang non-USD serta pembulatan modal_margin atau pip_value ke 0', async () => {
      const store = useForexStore()
      const hasilIdr = await store.simpanTransaksiBaru({
        tanggal: '2026-12-30',
        pair: 'EURUSD',
        broker: 'Exness',
        mata_uang: 'IDR',
        lot: 0.1,
        harga_entry: 1.1,
        stop_loss: 1.09,
        take_profit: 1.12,
        harga_exit: 1.11,
      })

      expect(hasilIdr.simpanBerhasil).toBe(false)
      expect(hasilIdr.statusCode).toBe(400)
      expect(apiMocks.simpanTransaksi).not.toHaveBeenCalled()

      expect(() =>
        bangunPayloadForex({
          tanggal: '2026-12-30',
          pair: 'EURUSD',
          broker: 'Exness',
          status: 'Open',
          lot: 0.1,
          harga_entry: 1.1,
          stop_loss: 1.09,
          take_profit: 1.12,
          modal_margin: 0.001,
        })
      ).toThrow('setelah pembulatan 2 desimal')

      expect(() =>
        bangunPayloadForex({
          tanggal: '2026-12-30',
          pair: 'EURUSD',
          broker: 'Exness',
          status: 'Open',
          lot: 0.1,
          harga_entry: 1.1,
          stop_loss: 1.09,
          take_profit: 1.12,
          pip_value: 0.001,
        })
      ).toThrow('setelah pembulatan 2 desimal')
    })

    it('tetap menyimpan skenario trailing stop SL/TP dengan warning non-pemblokir', async () => {
      apiMocks.simpanTransaksi.mockResolvedValue({ id_transaksi: 'fx-trail' })
      apiMocks.ambilDataSheet.mockResolvedValue([])

      const store = useForexStore()
      const hasil = await store.simpanTransaksiBaru({
        tanggal: '2026-12-30',
        pair: 'EURUSD',
        broker: 'Exness',
        arah: 'Long',
        status: 'Open',
        lot: 0.1,
        harga_entry: 1.1,
        stop_loss: 1.102,
        take_profit: 1.115,
      })

      expect(hasil.simpanBerhasil).toBe(true)
      expect(hasil.payload.risk_reward_ratio).toBe(0)
      expect(hasil.peringatan.length).toBeGreaterThan(0)
    })

    it('memisahkan kegagalan reload setelah simpan berhasil (L14)', async () => {
      apiMocks.simpanTransaksi.mockResolvedValue({ id_transaksi: 'fx-ok' })
      apiMocks.ambilDataSheet.mockRejectedValue(new Error('Timeout jaringan'))

      const store = useForexStore()
      const hasil = await store.simpanTransaksiBaru({
        tanggal: '2026-12-30',
        pair: 'EURUSD',
        broker: 'Exness',
        arah: 'Long',
        status: 'Open',
        lot: 0.1,
        harga_entry: 1.1,
        stop_loss: 1.09,
        take_profit: 1.12,
      })

      expect(hasil.simpanBerhasil).toBe(true)
      expect(hasil.reloadBerhasil).toBe(false)
      expect(hasil.id_transaksi).toBe('fx-ok')
      expect(hasil.error).toContain('gagal memuat ulang data terbaru')
      expect(store.sedangMenyimpan).toBe(false)
    })

    it('tidak memanggil reload bila penyimpanan gagal', async () => {
      apiMocks.simpanTransaksi.mockRejectedValue(new Error('Validasi server gagal'))
      const store = useForexStore()

      const hasil = await store.simpanTransaksiBaru({
        tanggal: '2026-12-30',
        pair: 'EURUSD',
        broker: 'Exness',
        arah: 'Long',
        status: 'Open',
        lot: 0.1,
        harga_entry: 1.1,
        stop_loss: 1.09,
        take_profit: 1.12,
      })

      expect(hasil.simpanBerhasil).toBe(false)
      expect(hasil.reloadBerhasil).toBe(false)
      expect(apiMocks.ambilDataSheet).not.toHaveBeenCalled()
    })
  })

  describe('updateTransaksiForex dan ambilTransaksiById', () => {
    it('menolak ID kosong dan mempertahankan snapshot fee_per_lot 0 saat menutup posisi', async () => {
      const configStore = useConfigFeeStore()
      configStore.terapkanDaftarConfig([
        {
          nama_broker: 'Exness',
          instrumen: 'Forex',
          tipe_produk: 'Standar',
          mata_uang: 'USD',
          tipe_fee: 'per_lot',
          fee_entry_rate: 7,
          fee_exit_rate: 0,
          aktif: true,
        },
      ])

      const store = useForexStore()
      const gagalId = await store.updateTransaksiForex('', {})
      expect(gagalId.simpanBerhasil).toBe(false)
      expect(apiMocks.updateTransaksi).not.toHaveBeenCalled()

      store.terapkanDaftarTransaksi([
        { id_transaksi: 'fx-open-1', tanggal: '2026-12-29', pair: 'EURUSD', broker: 'Exness' },
      ])
      expect(store.ambilTransaksiById('fx-open-1')?.pair).toBe('EURUSD')
      expect(store.ambilTransaksiById('tidak-ada')).toBeNull()

      apiMocks.updateTransaksi.mockResolvedValue({ id_transaksi: 'fx-open-1' })
      apiMocks.ambilDataSheet.mockResolvedValue([])

      const hasil = await store.updateTransaksiForex('fx-open-1', {
        tanggal: '2026-12-29',
        pair: 'EURUSD',
        broker: 'Exness',
        arah: 'Long',
        status: 'Closed',
        lot: 0.1,
        harga_entry: 1.1,
        stop_loss: 1.095,
        take_profit: 1.11,
        harga_exit: 1.105,
        fee_per_lot: 0,
      })

      expect(hasil.simpanBerhasil).toBe(true)
      expect(apiMocks.updateTransaksi).toHaveBeenCalledWith(
        'Transaksi_Forex',
        'fx-open-1',
        expect.objectContaining({
          fee_per_lot_snapshot: 0,
          fee_entry: 0,
          profit_loss_nominal: 50,
        }),
        'token-uji'
      )
    })
  })

  describe('ringkasanPerforma, totalSwapClosed, dan peringatanData', () => {
    it('memisahkan Open dan Closed, menghitung swap, serta bertahan dari baris korup', () => {
      const store = useForexStore()
      store.terapkanDaftarTransaksi([
        {
          id_transaksi: '1',
          pair: 'EURUSD',
          status: 'Closed',
          mata_uang: 'USD',
          profit_loss_nominal: 47.8,
          swap: -1.5,
        },
        {
          id_transaksi: '2',
          pair: 'GBPUSD',
          status: 'Closed',
          mata_uang: 'USD',
          profit_loss_nominal: -20,
          swap: 2.5,
        },
        {
          id_transaksi: '3',
          pair: 'AUDUSD',
          status: 'Closed',
          mata_uang: 'USD',
          profit_loss_nominal: 0,
          swap: 0,
        },
        {
          id_transaksi: '4',
          pair: 'XAUUSD',
          status: 'Open',
          mata_uang: 'USD',
          fee_entry: 1.4,
          modal_margin: 200,
        },
        {
          id_transaksi: '5',
          pair: 'USDJPY',
          status: 'Open',
          mata_uang: 'USD',
          fee_entry: 0.7,
          modal_margin: '',
        },
        {
          id_transaksi: '6',
          pair: 'USDCAD',
          status: 'Closed',
          mata_uang: 'USD',
          profit_loss_nominal: 'rusak',
          swap: 'abc',
        },
        {
          id_transaksi: '7',
          pair: 'NZDUSD',
          status: 'Batal',
          mata_uang: 'USD',
        },
      ])

      expect(store.ringkasanPerforma.jumlahClosed).toBe(4)
      expect(store.ringkasanPerforma.jumlahMenang).toBe(1)
      expect(store.ringkasanPerforma.jumlahKalah).toBe(1)
      expect(store.ringkasanPerforma.jumlahImpas).toBe(1)
      expect(store.ringkasanPerforma.winRate).toBe(33.33)
      expect(store.totalProfitLoss).toBe(27.8)
      expect(store.winRate).toBe(33.33)
      expect(store.totalSwapClosed).toBe(1)
      expect(store.ringkasanPerforma.jumlahOpen).toBe(2)
      expect(store.ringkasanPerforma.totalFeeEntryOpen).toBe(2.1)
      expect(store.ringkasanPerforma.totalModalTerikatOpen).toBe(200)
      expect(store.peringatanData.length).toBe(3)
    })
  })
})