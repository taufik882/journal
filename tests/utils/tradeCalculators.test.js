import { describe, it, expect } from 'vitest'
import {
  periksaPeringatanSlTp,
  ambilFraksiBEI,
  validasiHargaBEI,
  hitungTransaksiSaham,
  hitungTransaksiKripto,
  ambilSpesifikasiPairForex,
  hitungTransaksiForex,
  hitungRingkasanPerforma,
} from '@/utils/tradeCalculators'

describe('aturan fraksi harga BEI dan peringatan SL/TP', () => {
  it('menerapkan lima tingkat fraksi reguler BEI dan toggle Papan Pemantauan Khusus', () => {
    expect(ambilFraksiBEI(1)).toBe(1)
    expect(ambilFraksiBEI(199)).toBe(1)
    expect(ambilFraksiBEI(200)).toBe(2)
    expect(ambilFraksiBEI(498)).toBe(2)
    expect(ambilFraksiBEI(500)).toBe(5)
    expect(ambilFraksiBEI(1995)).toBe(5)
    expect(ambilFraksiBEI(2000)).toBe(10)
    expect(ambilFraksiBEI(4990)).toBe(10)
    expect(ambilFraksiBEI(5000)).toBe(25)
    expect(ambilFraksiBEI(5010, true)).toBe(1)
  })

  it('memvalidasi kelipatan fraksi BEI serta menolak pecahan atau nol', () => {
    expect(validasiHargaBEI(199, false).valid).toBe(true)
    expect(validasiHargaBEI(201, false).valid).toBe(false)
    expect(validasiHargaBEI(499, false).valid).toBe(false)
    expect(validasiHargaBEI(1996, false).valid).toBe(false)
    expect(validasiHargaBEI(4995, false).valid).toBe(false)
    expect(validasiHargaBEI(5010, false).valid).toBe(false)
    expect(validasiHargaBEI(5010, true).valid).toBe(true)
    expect(validasiHargaBEI(50.5, true).valid).toBe(false)
    expect(validasiHargaBEI(0, true).valid).toBe(false)
  })

  it('menghasilkan peringatan non-pemblokir untuk trailing stop, breakeven, dan TP terbalik', () => {
    expect(periksaPeringatanSlTp('Long', 1000, 950, 1100)).toEqual([])
    expect(periksaPeringatanSlTp('Short', 1000, 1050, 900)).toEqual([])
    expect(periksaPeringatanSlTp('Long', 1000, 1020, 1100).length).toBe(1)
    expect(periksaPeringatanSlTp('Long', 1000, 1000, 1100).length).toBe(1)
    expect(periksaPeringatanSlTp('Long', 1000, 950, 980).length).toBe(1)
    expect(periksaPeringatanSlTp('Short', 1000, 980, 900).length).toBe(1)
    expect(periksaPeringatanSlTp('Short', 1000, 1000, 900).length).toBe(1)
    expect(periksaPeringatanSlTp('Short', 1000, 1050, 1020).length).toBe(1)
  })
})

describe('hitungTransaksiSaham', () => {
  it('menghitung pengali 100 lembar, pajak jual terpisah, dan tarif all-in secara identik', () => {
    const terpisah = hitungTransaksiSaham({
      lot: 10,
      harga_entry: 1000,
      harga_exit: 1100,
      stop_loss: 950,
      take_profit: 1150,
      fee_entry_rate: 0.15,
      fee_exit_rate: 0.15,
      pajak_jual_persen: 0.1,
      fee_min: 0,
      status: 'Closed',
    })

    const allIn = hitungTransaksiSaham({
      lot: 10,
      harga_entry: 1000,
      harga_exit: 1100,
      stop_loss: 950,
      take_profit: 1150,
      fee_entry_rate: 0.15,
      fee_exit_rate: 0.25,
      pajak_jual_persen: 0,
      fee_min: 0,
      status: 'Closed',
    })

    expect(terpisah.modal_posisi).toBe(1000000)
    expect(terpisah.fee_entry).toBe(1500)
    expect(terpisah.komisi_jual).toBe(1650)
    expect(terpisah.pajak_jual).toBe(1100)
    expect(terpisah.fee_exit).toBe(2750)
    expect(terpisah.profit_loss_nominal).toBe(95750)
    expect(terpisah.profit_loss_persen).toBe(9.58)
    expect(terpisah.risk_reward_ratio).toBe(3)
    expect(terpisah.peringatan).toEqual([])

    expect(allIn.komisi_jual).toBe(2750)
    expect(allIn.pajak_jual).toBe(0)
    expect(allIn.fee_exit).toBe(2750)
    expect(allIn.profit_loss_nominal).toBe(95750)
  })

  it('menerapkan fee_min pada komisi broker serta menghormati override angka 0', () => {
    const denganFeeMin = hitungTransaksiSaham({
      lot: 1,
      harga_entry: 500,
      harga_exit: 500,
      stop_loss: 490,
      take_profit: 520,
      fee_entry_rate: 0.15,
      fee_exit_rate: 0.15,
      pajak_jual_persen: 0.1,
      fee_min: 5000,
      status: 'Closed',
    })

    expect(denganFeeMin.fee_entry).toBe(5000)
    expect(denganFeeMin.komisi_jual).toBe(5000)
    expect(denganFeeMin.pajak_jual).toBe(50)
    expect(denganFeeMin.fee_exit).toBe(5050)
    expect(denganFeeMin.profit_loss_nominal).toBe(-10050)

    const denganOverride = hitungTransaksiSaham({
      lot: 2,
      harga_entry: 1000,
      harga_exit: 1050,
      stop_loss: 950,
      take_profit: 1100,
      fee_entry_rate: 0.15,
      fee_exit_rate: 0.15,
      fee_entry_override: 0,
      fee_exit_override: 1000,
      status: 'Closed',
    })

    expect(denganOverride.fee_entry).toBe(0)
    expect(denganOverride.fee_exit).toBe(1000)
    expect(denganOverride.komisi_jual).toBeNull()
    expect(denganOverride.pajak_jual).toBeNull()
    expect(denganOverride.profit_loss_nominal).toBe(9000)
  })

  it('mendukung status Open, trailing stop, toggle fraksi Rp1, dan menolak Short atau lot pecahan', () => {
    const open = hitungTransaksiSaham({
      lot: 5,
      harga_entry: 5010,
      stop_loss: 5020,
      take_profit: 5200,
      papan_pemantauan_khusus: true,
      fee_entry_rate: 0.15,
      status: 'Open',
    })

    expect(open.modal_posisi).toBe(2505000)
    expect(open.fee_entry).toBe(3758)
    expect(open.fee_exit).toBeNull()
    expect(open.profit_loss_nominal).toBeNull()
    expect(open.profit_loss_persen).toBeNull()
    expect(open.risk_reward_ratio).toBe(0)
    expect(open.peringatan.length).toBe(1)

    expect(() => hitungTransaksiSaham({
      arah: 'Short',
      lot: 1,
      harga_entry: 1000,
      stop_loss: 1050,
      take_profit: 900,
      status: 'Open',
    })).toThrow('Long')

    expect(() => hitungTransaksiSaham({
      lot: 1.5,
      harga_entry: 1000,
      stop_loss: 950,
      take_profit: 1100,
      status: 'Open',
    })).toThrow('bilangan bulat')
  })
})

describe('hitungTransaksiKripto', () => {
  it('menghitung Spot IDR dengan model inklusif Net-from-Modal dan pembulatan bulat', () => {
    const hasil = hitungTransaksiKripto({
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      arah: 'Long',
      modal_margin: 1000000,
      harga_entry: 1000000000,
      harga_exit: 1100000000,
      stop_loss: 950000000,
      take_profit: 1200000000,
      fee_entry_rate: 0.25,
      fee_exit_rate: 0.25,
      status: 'Closed',
    })

    expect(hasil.fee_entry).toBe(2494)
    expect(hasil.nilai_aset_bersih_entry).toBe(997506)
    expect(hasil.jumlah_koin).toBe(0.00099751)
    expect(hasil.fee_exit).toBe(2743)
    expect(hasil.profit_loss_nominal).toBe(94518)
    expect(hasil.profit_loss_persen).toBe(9.45)
    expect(hasil.roe_persen).toBeNull()
    expect(hasil.leverage).toBe(1)
  })

  it('menyamakan USDT dengan USD serta mendukung override fee dan jumlah koin pada Spot', () => {
    const usd = hitungTransaksiKripto({
      tipe_produk: 'Spot',
      mata_uang: 'USDT',
      arah: 'Long',
      modal_margin: 1000,
      harga_entry: 50000,
      harga_exit: 55000,
      stop_loss: 48000,
      take_profit: 58000,
      fee_entry_rate: 0.1,
      fee_exit_rate: 0.1,
      status: 'Closed',
    })

    expect(usd.mata_uang).toBe('USD')
    expect(usd.fee_entry).toBe(1)
    expect(usd.jumlah_koin).toBe(0.01998)
    expect(usd.fee_exit).toBe(1.1)
    expect(usd.profit_loss_nominal).toBe(97.8)
    expect(usd.profit_loss_persen).toBe(9.78)

    const override = hitungTransaksiKripto({
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      modal_margin: 1000000,
      harga_entry: 1000000000,
      stop_loss: 950000000,
      take_profit: 1100000000,
      fee_entry_override: 2000,
      jumlah_koin_override: 0.00099,
      status: 'Open',
    })

    expect(override.fee_entry).toBe(2000)
    expect(override.nilai_aset_bersih_entry).toBe(998000)
    expect(override.jumlah_koin).toBe(0.00099)
    expect(override.profit_loss_nominal).toBeNull()
  })

  it('menghitung Futures Long dan Short berbasis nosional, funding fee, dan ROE terhadap margin', () => {
    const long = hitungTransaksiKripto({
      tipe_produk: 'Futures',
      mata_uang: 'USD',
      arah: 'Long',
      modal_margin: 100,
      leverage: 10,
      mode_margin: 'Isolated',
      harga_entry: 50000,
      harga_exit: 52000,
      stop_loss: 49000,
      take_profit: 53000,
      harga_likuidasi: 45500,
      fee_entry_rate: 0.05,
      fee_exit_rate: 0.05,
      funding_fee: -0.5,
      status: 'Closed',
    })

    expect(long.jumlah_koin).toBe(0.02)
    expect(long.fee_entry).toBe(0.5)
    expect(long.fee_exit).toBe(0.52)
    expect(long.profit_loss_nominal).toBe(38.48)
    expect(long.profit_loss_persen).toBe(4)
    expect(long.roe_persen).toBe(38.48)
    expect(long.risk_reward_ratio).toBe(3)

    const short = hitungTransaksiKripto({
      tipe_produk: 'Futures',
      mata_uang: 'USDT',
      arah: 'Short',
      modal_margin: 200,
      leverage: 5,
      mode_margin: 'Cross',
      harga_entry: 2000,
      harga_exit: 1900,
      stop_loss: 2050,
      take_profit: 1850,
      fee_entry_rate: 0.04,
      fee_exit_rate: 0.04,
      funding_fee: 1.2,
      status: 'Closed',
    })

    expect(short.mata_uang).toBe('USD')
    expect(short.jumlah_koin).toBe(0.5)
    expect(short.fee_entry).toBe(0.4)
    expect(short.fee_exit).toBe(0.38)
    expect(short.profit_loss_nominal).toBe(50.42)
    expect(short.profit_loss_persen).toBe(5)
    expect(short.roe_persen).toBe(25.21)
  })

  it('menolak Spot Short, Futures IDR, dan fee Spot yang menghabiskan seluruh modal', () => {
    expect(() => hitungTransaksiKripto({
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      arah: 'Short',
      modal_margin: 100000,
      harga_entry: 10000,
      stop_loss: 11000,
      take_profit: 9000,
      status: 'Open',
    })).toThrow('Long')

    expect(() => hitungTransaksiKripto({
      tipe_produk: 'Futures',
      mata_uang: 'IDR',
      arah: 'Long',
      modal_margin: 100000,
      leverage: 5,
      harga_entry: 10000,
      stop_loss: 9000,
      take_profit: 12000,
      status: 'Open',
    })).toThrow('USD')

    expect(() => hitungTransaksiKripto({
      tipe_produk: 'Spot',
      mata_uang: 'IDR',
      modal_margin: 10000,
      fee_entry_override: 10000,
      harga_entry: 1000,
      stop_loss: 900,
      take_profit: 1200,
      status: 'Open',
    })).toThrow('melebihi modal')
  })
})

describe('hitungTransaksiForex', () => {
  it('mengenali spesifikasi pair standar, JPY, dan logam mulia', () => {
    expect(ambilSpesifikasiPairForex('eur/usd')).toEqual({
      pairBersih: 'EURUSD',
      contractSize: 100000,
      pipSize: 0.0001,
      tipeKonversi: 'QUOTE_USD',
    })
    expect(ambilSpesifikasiPairForex('USDJPY').tipeKonversi).toBe('BASE_USD')
    expect(ambilSpesifikasiPairForex('USDJPY').pipSize).toBe(0.01)
    expect(ambilSpesifikasiPairForex('XAUUSD').contractSize).toBe(100)
    expect(ambilSpesifikasiPairForex('XAGUSD').contractSize).toBe(5000)
    expect(ambilSpesifikasiPairForex('EURJPY').tipeKonversi).toBe('CROSS')
  })

  it('menghitung QUOTE_USD, BASE_USD, XAUUSD, fee round-turn penuh di awal, dan swap', () => {
    const eurUsd = hitungTransaksiForex({
      pair: 'EURUSD',
      arah: 'Long',
      lot: 0.5,
      harga_entry: 1.1,
      harga_exit: 1.105,
      stop_loss: 1.098,
      take_profit: 1.106,
      fee_per_lot: 0.1,
      swap: -1.5,
      modal_margin: 550,
      status: 'Closed',
    })

    expect(eurUsd.fee_entry).toBe(0.05)
    expect(eurUsd.fee_exit).toBe(0)
    expect(eurUsd.jumlah_pips).toBe(50)
    expect(eurUsd.profit_loss_nominal).toBe(248.45)
    expect(eurUsd.profit_loss_persen).toBe(45.17)
    expect(eurUsd.risk_reward_ratio).toBe(3)

    const usdJpy = hitungTransaksiForex({
      pair: 'USDJPY',
      arah: 'Long',
      lot: 1,
      harga_entry: 150,
      harga_exit: 151,
      stop_loss: 149.5,
      take_profit: 151.5,
      fee_per_lot: 0.1,
      swap: 2,
      status: 'Closed',
    })

    expect(usdJpy.jumlah_pips).toBe(100)
    expect(usdJpy.profit_loss_nominal).toBe(664.15)
    expect(usdJpy.profit_loss_persen).toBeNull()

    const xauUsd = hitungTransaksiForex({
      pair: 'XAUUSD',
      arah: 'Short',
      lot: 0.1,
      harga_entry: 2650,
      harga_exit: 2630,
      stop_loss: 2660,
      take_profit: 2620,
      fee_per_lot: 0.1,
      status: 'Closed',
    })

    expect(xauUsd.fee_entry).toBe(0.01)
    expect(xauUsd.jumlah_pips).toBe(2000)
    expect(xauUsd.profit_loss_nominal).toBe(199.99)
  })

  it('menangani cross pair non-USD lewat kurs konversi atau pip value serta override contract size', () => {
    expect(() => hitungTransaksiForex({
      pair: 'EURJPY',
      arah: 'Long',
      lot: 0.2,
      harga_entry: 160,
      harga_exit: 161,
      stop_loss: 159,
      take_profit: 162,
      status: 'Closed',
    })).toThrow('kurs konversi USD atau pip value')

    const lewatKurs = hitungTransaksiForex({
      pair: 'EURJPY',
      arah: 'Long',
      lot: 0.2,
      harga_entry: 160,
      harga_exit: 161,
      stop_loss: 159,
      take_profit: 162,
      kurs_konversi_usd: 0.0066,
      fee_per_lot: 0,
      status: 'Closed',
    })
    expect(lewatKurs.profit_loss_nominal).toBe(132)

    const lewatPip = hitungTransaksiForex({
      pair: 'EURJPY',
      arah: 'Long',
      lot: 0.2,
      harga_entry: 160,
      harga_exit: 161,
      stop_loss: 159,
      take_profit: 162,
      pip_value: 1.3,
      fee_per_lot: 0,
      status: 'Closed',
    })
    expect(lewatPip.profit_loss_nominal).toBe(130)

    const akunCent = hitungTransaksiForex({
      pair: 'EURUSD',
      arah: 'Long',
      lot: 1,
      contract_size: 1000,
      harga_entry: 1.1,
      harga_exit: 1.11,
      stop_loss: 1.09,
      take_profit: 1.12,
      fee_per_lot: 0,
      status: 'Closed',
    })
    expect(akunCent.profit_loss_nominal).toBe(10)
  })
})

describe('hitungRingkasanPerforma', () => {
  it('menghitung agregasi Decimal khusus Closed serta melacak modal dan fee Open', () => {
    const ringkasan = hitungRingkasanPerforma(
      [
        { status: 'Closed', profit_loss_nominal: 0.1 },
        { status: 'Closed', profit_loss_nominal: 0.2 },
        { status: 'Closed', profit_loss_nominal: -0.05 },
        { status: 'Closed', profit_loss_nominal: 0 },
        { status: 'Open', modal_margin: 100, fee_entry: 0.5 },
        { status: 'Open', modal_posisi: 50, fee_entry: 0.25 },
      ],
      { mataUang: 'USD' }
    )

    expect(ringkasan).toEqual({
      totalTransaksi: 6,
      jumlahOpen: 2,
      jumlahClosed: 4,
      jumlahMenang: 2,
      jumlahKalah: 1,
      jumlahImpas: 1,
      totalProfitLoss: 0.25,
      winRate: 50,
      totalFeeEntryOpen: 0.75,
      totalModalTerikatOpen: 150,
    })

    expect(hitungRingkasanPerforma([]).winRate).toBe(0)
    expect(hitungRingkasanPerforma(null).totalTransaksi).toBe(0)
  })
})