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
  simpanModal: vi.fn(),
  updateModal: vi.fn(),
}))

vi.mock('@/stores/authStore', () => ({
  useAuthStore: () => ({
    token: 'token-uji-123',
  }),
}))

import * as apiService from '@/services/apiService'
import {
  normalisasiAktif,
  normalisasiMataUang,
  normalisasiNamaBroker,
  useConfigFeeStore,
} from '@/stores/configFeeStore'
import {
  hitungRingkasanModalBroker,
  normalisasiPayloadModal,
  useModalBrokerStore,
} from '@/stores/modalBrokerStore'

const CONTOH_CONFIG_ASUMSI = [
  {
    id_config: 'cfg-1',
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
    catatan: 'Tarif asumsi pengujian',
  },
  {
    id_config: 'cfg-2',
    nama_broker: 'Triv',
    instrumen: 'Kripto',
    tipe_produk: 'Spot',
    mata_uang: 'IDR',
    tipe_fee: 'persen',
    fee_entry_rate: 0.21,
    fee_exit_rate: 0.21,
    fee_min: 0,
    pajak_jual_persen: 0,
    aktif: true,
    catatan: 'Tarif asumsi Spot IDR',
  },
  {
    id_config: 'cfg-3',
    nama_broker: 'Triv',
    instrumen: 'Kripto',
    tipe_produk: 'Futures',
    mata_uang: 'USDT',
    tipe_fee: 'persen',
    fee_entry_rate: 0.05,
    fee_exit_rate: 0.05,
    fee_min: 0,
    pajak_jual_persen: 0,
    aktif: 'true',
    catatan: 'Tarif asumsi Futures USDT',
  },
  {
    id_config: 'cfg-4',
    nama_broker: 'Broker Forex Uji',
    instrumen: 'Forex',
    tipe_produk: 'Standar',
    mata_uang: 'USD',
    tipe_fee: 'per_lot',
    fee_entry_rate: 0.1,
    fee_exit_rate: 0,
    fee_min: '',
    pajak_jual_persen: '',
    aktif: 'FALSE',
    catatan: 'Dinonaktifkan',
  },
]

describe('configFeeStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('menormalisasi boolean, string aktif, broker, dan USDT ke USD', () => {
    expect(normalisasiAktif(true)).toBe(true)
    expect(normalisasiAktif('TRUE')).toBe(true)
    expect(normalisasiAktif(' true ')).toBe(true)
    expect(normalisasiAktif(1)).toBe(true)
    expect(normalisasiAktif(false)).toBe(false)
    expect(normalisasiAktif('FALSE')).toBe(false)
    expect(normalisasiAktif('')).toBe(false)

    expect(normalisasiNamaBroker('  BRI Sekuritas  ')).toBe('bri sekuritas')
    expect(normalisasiMataUang('usdt')).toBe('USD')
    expect(normalisasiMataUang('idr')).toBe('IDR')
  })

  it('memuat konfigurasi, menormalisasi field, dan memfilter broker aktif', async () => {
    apiService.ambilDataSheet.mockResolvedValueOnce(CONTOH_CONFIG_ASUMSI)
    const store = useConfigFeeStore()

    await store.ambilDaftarConfig()

    expect(apiService.ambilDataSheet).toHaveBeenCalledWith(
      'Konfigurasi_Fee',
      'token-uji-123'
    )
    expect(store.sudahDimuat).toBe(true)
    expect(store.daftarConfig).toHaveLength(4)
    expect(store.daftarConfigAktif).toHaveLength(3)
    expect(store.ambilDaftarBroker('Saham')).toEqual(['BRI Sekuritas'])
    expect(store.ambilDaftarBroker('Kripto')).toEqual(['Triv'])
    expect(store.ambilDaftarBroker('Forex')).toEqual([])
    expect(store.ambilDaftarBroker('Forex', { hanyaAktif: false })).toEqual([
      'Broker Forex Uji',
    ])

    const cfgFutures = store.cariKonfigurasiFee({
      namaBroker: '  triv ',
      instrumen: 'kripto',
      tipeProduk: 'futures',
      mataUang: 'USDT',
    })
    expect(cfgFutures?.id_config).toBe('cfg-3')
    expect(cfgFutures?.mata_uang).toBe('USD')

    const cfgNonAktif = store.cariKonfigurasiFee({
      namaBroker: 'Broker Forex Uji',
      instrumen: 'Forex',
    })
    expect(cfgNonAktif).toBeNull()
  })

  it('mendeteksi duplikat aktif, nilai angka rusak, dan aktif tak dikenal tanpa crash', () => {
    const store = useConfigFeeStore()
    store.terapkanDaftarConfig([
      CONTOH_CONFIG_ASUMSI[0],
      {
        ...CONTOH_CONFIG_ASUMSI[0],
        id_config: 'cfg-duplikat',
        fee_entry_rate: 0.2,
      },
      {
        id_config: 'cfg-rusak',
        nama_broker: 'Broker Uji',
        instrumen: 'Kripto',
        tipe_produk: 'Spot',
        mata_uang: 'IDR',
        tipe_fee: 'persen',
        fee_entry_rate: 'abc',
        aktif: 'iya-mungkin',
      },
    ])

    expect(store.peringatanConfig.length).toBe(3)
    const dipilih = store.cariKonfigurasiFee({
      namaBroker: 'BRI Sekuritas',
      instrumen: 'Saham',
    })
    expect(dipilih?.id_config).toBe('cfg-1')
    expect(store.daftarConfig[2].fee_entry_rate).toBe(0)
    expect(store.daftarConfig[2].aktif).toBe(false)
  })

  it('menolak payload non-array dan melempar ulang error fetch (L14)', async () => {
    const store = useConfigFeeStore()
    expect(() => store.terapkanDaftarConfig(null)).toThrow()

    apiService.ambilDataSheet.mockRejectedValueOnce(new Error('Koneksi terputus'))
    await expect(store.ambilDaftarConfig()).rejects.toThrow('Koneksi terputus')
    expect(store.pesanError).toBe('Koneksi terputus')
  })
})

describe('normalisasiPayloadModal', () => {
  it('membulatkan IDR ke 0 desimal, USD ke 2 desimal, dan memetakan USDT ke USD', () => {
    const hasilIdr = normalisasiPayloadModal({
      tanggal: '2026-12-29',
      nama_broker: '  Triv  ',
      instrumen: 'kripto',
      mata_uang: 'IDR',
      tipe_mutasi: 'Deposit',
      nominal: '150500.6',
      biaya_admin: '',
      catatan: '  Top up rutin  ',
    })
    expect(hasilIdr).toEqual({
      tanggal: '2026-12-29',
      nama_broker: 'Triv',
      instrumen: 'Kripto',
      mata_uang: 'IDR',
      tipe_mutasi: 'Deposit',
      nominal: 150501,
      biaya_admin: 0,
      catatan: 'Top up rutin',
    })

    const hasilUsd = normalisasiPayloadModal({
      tanggal: '2026-12-29',
      nama_broker: 'Triv',
      instrumen: 'Kripto',
      mata_uang: 'USDT',
      tipe_mutasi: 'Withdraw',
      nominal: '100.126',
      biaya_admin: '1.5',
    })
    expect(hasilUsd.mata_uang).toBe('USD')
    expect(hasilUsd.nominal).toBe(100.13)
    expect(hasilUsd.biaya_admin).toBe(1.5)
  })

  it('menolak pelanggaran validasi instrumen, mata uang, Saldo_Awal, dan biaya_admin', () => {
    expect(() =>
      normalisasiPayloadModal({
        tanggal: '2026-02-29',
        nama_broker: 'BRI',
        instrumen: 'Saham',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 100000,
      })
    ).toThrow()

    expect(() =>
      normalisasiPayloadModal({
        tanggal: '2026-12-29',
        nama_broker: 'BRI',
        instrumen: 'Saham',
        mata_uang: 'USD',
        tipe_mutasi: 'Deposit',
        nominal: 100,
      })
    ).toThrow('Saham wajib memakai mata uang IDR')

    expect(() =>
      normalisasiPayloadModal({
        tanggal: '2026-12-29',
        nama_broker: 'Exness',
        instrumen: 'Forex',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 100000,
      })
    ).toThrow('Forex wajib memakai mata uang USD')

    expect(() =>
      normalisasiPayloadModal({
        tanggal: '2026-12-29',
        nama_broker: 'BRI',
        instrumen: 'Saham',
        mata_uang: 'IDR',
        tipe_mutasi: 'Saldo_Awal',
        nominal: 1000000,
        biaya_admin: 2500,
      })
    ).toThrow('Biaya admin hanya berlaku untuk tipe mutasi Deposit atau Withdraw')

    expect(() =>
      normalisasiPayloadModal({
        tanggal: '2026-12-29',
        nama_broker: 'BRI',
        instrumen: 'Saham',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 1000,
        biaya_admin: 2500,
      })
    ).toThrow('tidak boleh melebihi nominal deposit')

    expect(() =>
      normalisasiPayloadModal({
        tanggal: '2026-12-29',
        nama_broker: 'BRI',
        instrumen: 'Saham',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 0.4,
      })
    ).toThrow('setelah pembulatan harus lebih dari 0')
  })
})

describe('hitungRingkasanModalBroker', () => {
  it('menghitung mutasi Saldo_Awal, Deposit, Withdraw serta broker tanpa transaksi (L10)', () => {
    const { daftarKelompok } = hitungRingkasanModalBroker({
      daftarModal: [
        {
          nama_broker: 'bri sekuritas',
          instrumen: 'Saham',
          mata_uang: 'IDR',
          tipe_mutasi: 'Saldo_Awal',
          nominal: 5000000,
          biaya_admin: 9999,
        },
        {
          nama_broker: '  BRI Sekuritas ',
          instrumen: 'Saham',
          mata_uang: 'IDR',
          tipe_mutasi: 'Deposit',
          nominal: 1000000,
          biaya_admin: 2500,
        },
        {
          nama_broker: 'BRI Sekuritas',
          instrumen: 'Saham',
          mata_uang: 'IDR',
          tipe_mutasi: 'Withdraw',
          nominal: 500000,
          biaya_admin: 2500,
        },
      ],
      daftarConfig: CONTOH_CONFIG_ASUMSI,
    })

    expect(daftarKelompok).toHaveLength(1)
    expect(daftarKelompok[0]).toMatchObject({
      nama_broker: 'BRI Sekuritas',
      instrumen: 'Saham',
      mata_uang: 'IDR',
      saldoAwal: 5000000,
      totalDepositBersih: 997500,
      totalWithdrawTotal: 502500,
      totalBiayaAdmin: 5000,
      mutasiBersih: 5495000,
      saldoTerealisasi: 5495000,
      modalTerikatOpen: 0,
      kasTersedia: 5495000,
      jumlahMutasi: 3,
      jumlahOpen: 0,
      jumlahClosed: 0,
    })
  })

  it('tidak menghitung ganda fee_entry pada Kripto Spot Open (Net-from-Modal) dan memisahkan IDR vs USD', () => {
    const { daftarKelompok } = hitungRingkasanModalBroker({
      daftarModal: [
        {
          nama_broker: 'triv',
          instrumen: 'Kripto',
          mata_uang: 'IDR',
          tipe_mutasi: 'Deposit',
          nominal: 1000000,
          biaya_admin: 0,
        },
        {
          nama_broker: 'TRIV',
          instrumen: 'Kripto',
          mata_uang: 'USD',
          tipe_mutasi: 'Deposit',
          nominal: 200,
          biaya_admin: 0,
        },
      ],
      transaksiKripto: [
        {
          broker: 'Triv',
          tipe_produk: 'Spot',
          mata_uang: 'IDR',
          status: 'Open',
          modal_margin: 1000000,
          fee_entry: 2096,
        },
        {
          broker: 'Triv',
          tipe_produk: 'Futures',
          mata_uang: 'USDT',
          status: 'Open',
          modal_margin: 100,
          fee_entry: 0.5,
        },
      ],
      daftarConfig: CONTOH_CONFIG_ASUMSI,
    })

    expect(daftarKelompok).toHaveLength(2)

    const grupIdr = daftarKelompok.find((item) => item.mata_uang === 'IDR')
    expect(grupIdr).toMatchObject({
      nama_broker: 'Triv',
      saldoTerealisasi: 997904,
      modalTerikatOpen: 997904,
      kasTersedia: 0,
      totalFeeEntryOpen: 2096,
      jumlahOpen: 1,
    })

    const grupUsd = daftarKelompok.find((item) => item.mata_uang === 'USD')
    expect(grupUsd).toMatchObject({
      nama_broker: 'Triv',
      saldoTerealisasi: 199.5,
      modalTerikatOpen: 100,
      kasTersedia: 99.5,
      totalFeeEntryOpen: 0.5,
      jumlahOpen: 1,
    })
  })

  it('menghitung posisi Open dan Closed Saham serta Forex (modal_margin opsional dan presisi Decimal)', () => {
    const { daftarKelompok } = hitungRingkasanModalBroker({
      daftarModal: [
        {
          nama_broker: 'BRI Sekuritas',
          instrumen: 'Saham',
          mata_uang: 'IDR',
          tipe_mutasi: 'Deposit',
          nominal: 1000000,
          biaya_admin: 0,
        },
        {
          nama_broker: 'Broker FX',
          instrumen: 'Forex',
          mata_uang: 'USD',
          tipe_mutasi: 'Deposit',
          nominal: 0.1,
          biaya_admin: 0,
        },
        {
          nama_broker: 'Broker FX',
          instrumen: 'Forex',
          mata_uang: 'USD',
          tipe_mutasi: 'Deposit',
          nominal: 0.2,
          biaya_admin: 0,
        },
      ],
      transaksiSaham: [
        {
          broker: 'BRI Sekuritas',
          status: 'Open',
          modal_posisi: 500000,
          fee_entry: 750,
        },
        {
          broker: 'BRI Sekuritas',
          status: 'Closed',
          profit_loss_nominal: 45000,
        },
      ],
      transaksiForex: [
        {
          broker: 'Broker FX',
          status: 'Open',
          modal_margin: '',
          fee_entry: 0.05,
        },
        {
          broker: 'Broker FX',
          status: 'Closed',
          profit_loss_nominal: 0.07,
        },
      ],
    })

    const saham = daftarKelompok.find((item) => item.instrumen === 'Saham')
    expect(saham).toMatchObject({
      mata_uang: 'IDR',
      saldoTerealisasi: 1044250,
      modalTerikatOpen: 500000,
      kasTersedia: 544250,
      totalProfitLossTerealisasi: 45000,
      jumlahOpen: 1,
      jumlahClosed: 1,
    })

    const forex = daftarKelompok.find((item) => item.instrumen === 'Forex')
    expect(forex).toMatchObject({
      mata_uang: 'USD',
      mutasiBersih: 0.3,
      totalProfitLossTerealisasi: 0.07,
      totalFeeEntryOpen: 0.05,
      saldoTerealisasi: 0.32,
      modalTerikatOpen: 0,
      kasTersedia: 0.32,
    })
  })
})

describe('useModalBrokerStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('mengurutkan mutasi terbaru dengan tie-breaker timestamp_input dan membaca saldoAwal via ambilRingkasanBroker', async () => {
    apiService.ambilDataSheet.mockResolvedValueOnce([
      {
        id_modal: 'm-1',
        tanggal: '2026-12-28',
        nama_broker: 'BRI Sekuritas',
        instrumen: 'Saham',
        mata_uang: 'IDR',
        tipe_mutasi: 'Saldo_Awal',
        nominal: 2000000,
        biaya_admin: 0,
        timestamp_input: '2026-12-28T09:00:00+07:00',
      },
      {
        id_modal: 'm-2',
        tanggal: '2026-12-29',
        nama_broker: 'BRI Sekuritas',
        instrumen: 'Saham',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 500000,
        biaya_admin: 0,
        timestamp_input: '2026-12-29T08:00:00+07:00',
      },
      {
        id_modal: 'm-3',
        tanggal: '2026-12-29',
        nama_broker: 'BRI Sekuritas',
        instrumen: 'Saham',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 250000,
        biaya_admin: 0,
        timestamp_input: '2026-12-29T10:00:00+07:00',
      },
    ])

    const store = useModalBrokerStore()
    await store.ambilDaftarModal()

    expect(store.daftarModalTerurut.map((item) => item.id_modal)).toEqual([
      'm-3',
      'm-2',
      'm-1',
    ])
    // Memverifikasi normalisasi spasi serta huruf besar-kecil broker lewat kontrak kanonis
    expect(
      store.ambilRingkasanBroker({
        namaBroker: ' bri sekuritas ',
        instrumen: 'Saham',
      }).saldoAwal
    ).toBe(2000000)
  })

  it('membedakan hasil simpan sukses + reload sukses vs reload gagal (L14)', async () => {
    const store = useModalBrokerStore()

    apiService.simpanModal.mockResolvedValueOnce({ id_modal: 'm-baru-1' })
    apiService.ambilDataSheet.mockResolvedValueOnce([
      {
        id_modal: 'm-baru-1',
        tanggal: '2026-12-29',
        nama_broker: 'Triv',
        instrumen: 'Kripto',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 500000,
        biaya_admin: 2500,
      },
    ])

    const hasilSukses = await store.simpanMutasiModal({
      tanggal: '2026-12-29',
      nama_broker: 'Triv',
      instrumen: 'Kripto',
      mata_uang: 'IDR',
      tipe_mutasi: 'Deposit',
      nominal: 500000,
      biaya_admin: 2500,
    })

    expect(hasilSukses).toEqual({
      simpanBerhasil: true,
      reloadBerhasil: true,
      id_modal: 'm-baru-1',
      error: '',
      statusCode: 200,
    })
    expect(apiService.simpanModal).toHaveBeenCalledWith(
      {
        tanggal: '2026-12-29',
        nama_broker: 'Triv',
        instrumen: 'Kripto',
        mata_uang: 'IDR',
        tipe_mutasi: 'Deposit',
        nominal: 500000,
        biaya_admin: 2500,
        catatan: '',
      },
      'token-uji-123'
    )

    apiService.simpanModal.mockResolvedValueOnce({ id_modal: 'm-baru-2' })
    apiService.ambilDataSheet.mockRejectedValueOnce(new Error('Timeout server'))

    const hasilParsial = await store.simpanMutasiModal({
      tanggal: '2026-12-29',
      nama_broker: 'Triv',
      instrumen: 'Kripto',
      mata_uang: 'IDR',
      tipe_mutasi: 'Deposit',
      nominal: 200000,
      biaya_admin: 0,
    })

    expect(hasilParsial.simpanBerhasil).toBe(true)
    expect(hasilParsial.reloadBerhasil).toBe(false)
    expect(hasilParsial.id_modal).toBe('m-baru-2')
    expect(store.pesanError).toContain('tidak terjadi input ganda')
  })

  it('mengembalikan kegagalan rapi untuk validasi lokal, update, serta error API', async () => {
    const store = useModalBrokerStore()

    const gagalLokal = await store.simpanMutasiModal({
      tanggal: '2026-12-29',
      nama_broker: 'BRI',
      instrumen: 'Saham',
      mata_uang: 'IDR',
      tipe_mutasi: 'Saldo_Awal',
      nominal: 1000000,
      biaya_admin: 1000,
    })
    expect(gagalLokal.simpanBerhasil).toBe(false)
    expect(gagalLokal.statusCode).toBe(400)
    expect(apiService.simpanModal).not.toHaveBeenCalled()

    apiService.updateModal.mockResolvedValueOnce({ id_modal: 'm-edit' })
    apiService.ambilDataSheet.mockResolvedValueOnce([])
    const hasilUpdate = await store.updateMutasiModal('  m-edit ', {
      tanggal: '2026-12-29',
      nama_broker: 'Triv',
      instrumen: 'Kripto',
      mata_uang: 'USDT',
      tipe_mutasi: 'Withdraw',
      nominal: 50,
      biaya_admin: 1,
    })
    expect(hasilUpdate).toEqual({
      simpanBerhasil: true,
      reloadBerhasil: true,
      id_modal: 'm-edit',
      error: '',
      statusCode: 200,
    })
    expect(apiService.updateModal).toHaveBeenCalledWith(
      'm-edit',
      expect.objectContaining({ mata_uang: 'USD', nominal: 50, biaya_admin: 1 }),
      'token-uji-123'
    )

    apiService.simpanModal.mockRejectedValueOnce(new apiService.ApiError('Ditolak server', 429))
    const gagalApi = await store.simpanMutasiModal({
      tanggal: '2026-12-29',
      nama_broker: 'Triv',
      instrumen: 'Kripto',
      mata_uang: 'IDR',
      tipe_mutasi: 'Deposit',
      nominal: 100000,
    })
    expect(gagalApi).toEqual({
      simpanBerhasil: false,
      reloadBerhasil: false,
      id_modal: null,
      error: 'Ditolak server',
      statusCode: 429,
    })

    apiService.ambilDataSheet.mockRejectedValueOnce(new Error('Sheet gagal'))
    await expect(store.ambilDaftarModal()).rejects.toThrow('Sheet gagal')
    expect(store.pesanError).toBe('Sheet gagal')
  })
})