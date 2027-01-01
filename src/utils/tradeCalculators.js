import Decimal from 'decimal.js'
import {
  DECIMAL_PLACES,
  keDecimal,
  keDecimalOpsional,
  hitungRiskRewardRatio,
  formatKeAngka,
} from '@/utils/decimalHelper'

const MODE_MARGIN_VALID = ['Isolated', 'Cross']

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

function validasiStatus(status) {
  if (status !== 'Open' && status !== 'Closed') {
    throw new Error(`Status transaksi harus Open atau Closed, diterima: ${status}`)
  }
  return status
}

function validasiArahBebas(arah) {
  if (arah !== 'Long' && arah !== 'Short') {
    throw new Error(`Arah posisi tidak dikenali: ${arah}`)
  }
  return arah
}

function normalisasiMataUangKripto(mataUang) {
  if (typeof mataUang !== 'string' || mataUang.trim().length === 0) {
    throw new Error('Mata uang kripto wajib diisi')
  }
  const kode = mataUang.trim().toUpperCase()
  if (kode === 'USDT' || kode === 'USD') {
    return 'USD'
  }
  if (kode === 'IDR') {
    return 'IDR'
  }
  throw new Error(`Mata uang kripto harus IDR, USD, atau USDT, diterima: ${mataUang}`)
}

function hitungKomponenFeePersen(nilaiBasis, ratePersen, feeMin, pajakPersen) {
  const basis = keDecimal(nilaiBasis, 'Nilai transaksi')
  const rate = keDecimalOpsional(ratePersen, 0, 'Tarif fee')
  const minimum = keDecimalOpsional(feeMin, 0, 'Fee minimum')
  const pajakRate = keDecimalOpsional(pajakPersen, 0, 'Tarif pajak jual')

  if (rate.lt(0)) {
    throw new Error('Tarif fee tidak boleh negatif')
  }
  if (minimum.lt(0)) {
    throw new Error('Fee minimum tidak boleh negatif')
  }
  if (pajakRate.lt(0)) {
    throw new Error('Tarif pajak jual tidak boleh negatif')
  }

  if (basis.lte(0)) {
    return {
      komisi: new Decimal(0),
      pajak: new Decimal(0),
      total: new Decimal(0),
    }
  }

  let komisi = basis.times(rate).dividedBy(100)
  if (minimum.gt(0) && komisi.lt(minimum)) {
    komisi = minimum
  }

  const pajak = basis.times(pajakRate).dividedBy(100)

  return {
    komisi,
    pajak,
    total: komisi.plus(pajak),
  }
}

/**
 * Mengembalikan daftar peringatan non-pemblokir apabila posisi Stop Loss atau
 * Take Profit berada di luar pola standar (contoh: trailing stop atau breakeven).
 */
export function periksaPeringatanSlTp(arah, hargaEntry, stopLoss, takeProfit) {
  validasiArahBebas(arah)
  const entry = keDecimal(hargaEntry, 'Harga entry')
  const sl = keDecimal(stopLoss, 'Stop loss')
  const tp = keDecimal(takeProfit, 'Take profit')
  const peringatan = []

  if (arah === 'Long') {
    if (sl.gt(entry)) {
      peringatan.push(
        'Stop loss berada di atas harga entry (skenario trailing stop), sehingga RRR ditampilkan 0.'
      )
    } else if (sl.eq(entry)) {
      peringatan.push(
        'Stop loss sama dengan harga entry (breakeven), sehingga RRR ditampilkan 0.'
      )
    }

    if (tp.lte(entry)) {
      peringatan.push(
        'Take profit berada di bawah atau sama dengan harga entry, sehingga RRR ditampilkan 0.'
      )
    }
  } else {
    if (sl.lt(entry)) {
      peringatan.push(
        'Stop loss berada di bawah harga entry (skenario trailing stop), sehingga RRR ditampilkan 0.'
      )
    } else if (sl.eq(entry)) {
      peringatan.push(
        'Stop loss sama dengan harga entry (breakeven), sehingga RRR ditampilkan 0.'
      )
    }

    if (tp.gte(entry)) {
      peringatan.push(
        'Take profit berada di atas atau sama dengan harga entry, sehingga RRR ditampilkan 0.'
      )
    }
  }

  return peringatan
}

/**
 * Menentukan fraksi harga BEI berdasarkan rentang harga reguler.
 * Pengaktifan toggle Papan Pemantauan Khusus (FCA) memaksa fraksi menjadi Rp1.
 */
export function ambilFraksiBEI(harga, papanPemantauanKhusus = false) {
  if (papanPemantauanKhusus === true) {
    return 1
  }
  const nilai = keDecimal(harga, 'Harga saham')
  if (nilai.lt(200)) return 1
  if (nilai.lt(500)) return 2
  if (nilai.lt(2000)) return 5
  if (nilai.lt(5000)) return 10
  return 25
}

/**
 * Memvalidasi harga saham agar berupa bilangan bulat positif yang habis dibagi
 * fraksi resmi BEI (atau kelipatan Rp1 saat toggle Papan Pemantauan Khusus aktif).
 */
export function validasiHargaBEI(harga, papanPemantauanKhusus = false, label = 'Harga') {
  let nilai
  try {
    nilai = keDecimal(harga, label)
  } catch (error) {
    return {
      valid: false,
      fraksi: null,
      pesan: error.message,
    }
  }

  if (nilai.lte(0) || !nilai.isInteger()) {
    return {
      valid: false,
      fraksi: null,
      pesan: `${label} saham harus berupa bilangan bulat lebih dari 0`,
    }
  }

  const fraksi = ambilFraksiBEI(nilai, papanPemantauanKhusus === true)
  if (!nilai.mod(fraksi).isZero()) {
    return {
      valid: false,
      fraksi,
      pesan: `${label} saham harus sesuai fraksi BEI (kelipatan Rp${fraksi})`,
    }
  }

  return {
    valid: true,
    fraksi,
    pesan: '',
  }
}

/**
 * Menghitung parameter penuh transaksi Saham BEI (khusus Long, 1 lot = 100 lembar).
 * Seluruh nominal Rupiah dibulatkan ke 0 desimal agar selaras dengan rekening sekuritas
 * serta validasi backend Code.gs.
 */
export function hitungTransaksiSaham(input = {}) {
  const arah = input.arah ?? 'Long'
  if (arah !== 'Long') {
    throw new Error('Transaksi saham reguler hanya mendukung arah Long')
  }

  const status = validasiStatus(input.status ?? 'Closed')
  const papanKhusus = input.papan_pemantauan_khusus === true

  const lotDecimal = keDecimal(input.lot, 'Lot saham')
  if (lotDecimal.lte(0) || !lotDecimal.isInteger()) {
    throw new Error('Lot saham harus berupa bilangan bulat lebih dari 0')
  }

  const hasilEntry = validasiHargaBEI(input.harga_entry, papanKhusus, 'Harga entry')
  if (!hasilEntry.valid) throw new Error(hasilEntry.pesan)

  const hasilSl = validasiHargaBEI(input.stop_loss, papanKhusus, 'Stop loss')
  if (!hasilSl.valid) throw new Error(hasilSl.pesan)

  const hasilTp = validasiHargaBEI(input.take_profit, papanKhusus, 'Take profit')
  if (!hasilTp.valid) throw new Error(hasilTp.pesan)

  const hargaEntry = keDecimal(input.harga_entry, 'Harga entry')
  const stopLoss = keDecimal(input.stop_loss, 'Stop loss')
  const takeProfit = keDecimal(input.take_profit, 'Take profit')

  const feeEntryRate = keDecimalOpsional(input.fee_entry_rate, 0, 'Tarif fee entry')
  const feeExitRate = keDecimalOpsional(input.fee_exit_rate, 0, 'Tarif fee exit')
  const feeMin = keDecimalOpsional(input.fee_min, 0, 'Fee minimum')
  const pajakJualRate = keDecimalOpsional(input.pajak_jual_persen, 0, 'Tarif pajak jual')

  if (feeEntryRate.lt(0) || feeExitRate.lt(0) || feeMin.lt(0) || pajakJualRate.lt(0)) {
    throw new Error('Tarif fee, fee minimum, dan pajak jual tidak boleh negatif')
  }

  const jumlahLembar = lotDecimal.times(100)
  const modalPosisiDecimal = jumlahLembar.times(hargaEntry)
  const modalPosisi = formatKeAngka(modalPosisiDecimal, DECIMAL_PLACES.rupiah)

  let feeEntryDecimal
  if (!isKosong(input.fee_entry_override)) {
    feeEntryDecimal = keDecimal(input.fee_entry_override, 'Fee entry override')
    if (feeEntryDecimal.lt(0)) {
      throw new Error('Fee entry tidak boleh negatif')
    }
  } else {
    feeEntryDecimal = hitungKomponenFeePersen(modalPosisiDecimal, feeEntryRate, feeMin, 0).total
  }
  const feeEntry = formatKeAngka(feeEntryDecimal, DECIMAL_PLACES.rupiah)

  const rrrDecimal = hitungRiskRewardRatio('Long', hargaEntry, stopLoss, takeProfit)
  const peringatan = periksaPeringatanSlTp('Long', hargaEntry, stopLoss, takeProfit)

  const hasil = {
    arah: 'Long',
    lot: formatKeAngka(lotDecimal, 0),
    papan_pemantauan_khusus: papanKhusus,
    modal_posisi: modalPosisi,
    fee_entry_rate_snapshot: formatKeAngka(feeEntryRate, 4),
    fee_exit_rate_snapshot: formatKeAngka(feeExitRate, 4),
    pajak_jual_snapshot: formatKeAngka(pajakJualRate, 4),
    fee_entry: feeEntry,
    fee_exit: null,
    komisi_jual: null,
    pajak_jual: null,
    profit_loss_nominal: null,
    profit_loss_persen: null,
    risk_reward_ratio: formatKeAngka(rrrDecimal, 2),
    status,
    peringatan,
  }

  if (status === 'Closed') {
    const validExit = validasiHargaBEI(input.harga_exit, papanKhusus, 'Harga exit')
    if (!validExit.valid) throw new Error(validExit.pesan)

    const hargaExit = keDecimal(input.harga_exit, 'Harga exit')
    const nilaiJual = jumlahLembar.times(hargaExit)

    let feeExit
    let komisiJual = null
    let pajakJual = null

    if (!isKosong(input.fee_exit_override)) {
      const feeExitOverride = keDecimal(input.fee_exit_override, 'Fee exit override')
      if (feeExitOverride.lt(0)) {
        throw new Error('Fee exit tidak boleh negatif')
      }
      feeExit = formatKeAngka(feeExitOverride, DECIMAL_PLACES.rupiah)
    } else {
      const komponen = hitungKomponenFeePersen(nilaiJual, feeExitRate, feeMin, pajakJualRate)
      komisiJual = formatKeAngka(komisiJualDecimal(komponen.komisi), DECIMAL_PLACES.rupiah)
      pajakJual = formatKeAngka(komponen.pajak, DECIMAL_PLACES.rupiah)
      feeExit = formatKeAngka(komponen.total, DECIMAL_PLACES.rupiah)
    }

    const totalFee = new Decimal(feeEntry).plus(new Decimal(feeExit))
    const pnlDecimal = hargaExit.minus(hargaEntry).times(jumlahLembar).minus(totalFee)
    const pnlPersenDecimal = modalPosisiDecimal.gt(0)
      ? pnlDecimal.dividedBy(modalPosisiDecimal).times(100)
      : new Decimal(0)

    hasil.komisi_jual = komisiJual
    hasil.pajak_jual = pajakJual
    hasil.fee_exit = feeExit
    hasil.profit_loss_nominal = formatKeAngka(pnlDecimal, DECIMAL_PLACES.rupiah)
    hasil.profit_loss_persen = formatKeAngka(pnlPersenDecimal, 2)
  }

  return hasil
}

function komisiJualDecimal(nilai) {
  return nilai
}

/**
 * Menghitung parameter transaksi Kripto untuk Spot (Net-from-Modal, khusus Long,
 * IDR atau USD/USDT) dan Futures (USD, Long/Short, basis nilai nosional dan ROE).
 * Pembulatan jumlah_koin dilakukan sebelum menghitung PnL agar preview form dan
 * nilai yang tersimpan ke Google Sheet tidak pernah berbeda.
 */
export function hitungTransaksiKripto(input = {}) {
  const tipeProduk = input.tipe_produk ?? 'Spot'
  if (tipeProduk !== 'Spot' && tipeProduk !== 'Futures') {
    throw new Error(`Tipe produk kripto harus Spot atau Futures, diterima: ${tipeProduk}`)
  }

  const isSpot = tipeProduk === 'Spot'
  const status = validasiStatus(input.status ?? 'Closed')
  const mataUang = normalisasiMataUangKripto(input.mata_uang ?? (isSpot ? 'IDR' : 'USD'))
  const desimalNominal = mataUang === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd

  if (!isSpot && mataUang !== 'USD') {
    throw new Error('Kripto Futures hanya mendukung mata uang USD atau USDT')
  }

  const arah = isSpot ? (input.arah ?? 'Long') : validasiArahBebas(input.arah ?? 'Long')
  if (isSpot && arah !== 'Long') {
    throw new Error('Kripto Spot hanya mendukung arah Long')
  }

  const leverage = isSpot
    ? new Decimal(1)
    : keDecimal(input.leverage, 'Leverage Kripto Futures')
  if (leverage.lte(0)) {
    throw new Error('Leverage Kripto Futures harus lebih dari 0')
  }

  let modeMargin = ''
  if (!isSpot && !isKosong(input.mode_margin)) {
    const modeBersih = String(input.mode_margin).trim()
    if (!MODE_MARGIN_VALID.includes(modeBersih)) {
      throw new Error('Mode margin harus Isolated, Cross, atau kosong')
    }
    modeMargin = modeBersih
  }

  const modalMargin = keDecimal(input.modal_margin, 'Modal atau margin')
  if (modalMargin.lte(0)) {
    throw new Error('Modal atau margin harus lebih dari 0')
  }

  const hargaEntry = keDecimal(input.harga_entry, 'Harga entry')
  const stopLoss = keDecimal(input.stop_loss, 'Stop loss')
  const takeProfit = keDecimal(input.take_profit, 'Take profit')
  if (hargaEntry.lte(0) || stopLoss.lte(0) || takeProfit.lte(0)) {
    throw new Error('Harga entry, stop loss, dan take profit harus lebih dari 0')
  }

  let hargaLikuidasi = null
  if (!isSpot && !isKosong(input.harga_likuidasi)) {
    const liq = keDecimal(input.harga_likuidasi, 'Harga likuidasi')
    if (liq.lte(0)) {
      throw new Error('Harga likuidasi harus lebih dari 0')
    }
    hargaLikuidasi = formatKeAngka(liq, DECIMAL_PLACES.kripto)
  }

  const feeEntryRate = keDecimalOpsional(input.fee_entry_rate, 0, 'Tarif fee entry')
  const feeExitRate = keDecimalOpsional(input.fee_exit_rate, 0, 'Tarif fee exit')
  const feeMin = keDecimalOpsional(input.fee_min, 0, 'Fee minimum')
  const pajakJualRate = keDecimalOpsional(input.pajak_jual_persen, 0, 'Tarif pajak jual')

  if (feeEntryRate.lt(0) || feeExitRate.lt(0) || feeMin.lt(0) || pajakJualRate.lt(0)) {
    throw new Error('Tarif fee, fee minimum, dan pajak jual tidak boleh negatif')
  }

  let fundingFee = 0
  if (!isSpot && !isKosong(input.funding_fee)) {
    fundingFee = formatKeAngka(
      keDecimal(input.funding_fee, 'Funding fee'),
      DECIMAL_PLACES.usd
    )
  }

  let feeEntry
  let nilaiBasisEntry
  let jumlahKoin

  if (isSpot) {
    // Model Net-from-Modal inklusif: nilai_aset_bersih + fee_entry tepat sama dengan modal
    if (!isKosong(input.fee_entry_override)) {
      const feeOverride = keDecimal(input.fee_entry_override, 'Fee entry override')
      if (feeOverride.lt(0)) {
        throw new Error('Fee entry tidak boleh negatif')
      }
      feeEntry = formatKeAngka(feeOverride, desimalNominal)
    } else {
      const pembagi = new Decimal(1).plus(feeEntryRate.dividedBy(100))
      const asetAwal = modalMargin.dividedBy(pembagi)
      let feeAwal = modalMargin.minus(asetAwal)
      if (feeMin.gt(0) && feeAwal.lt(feeMin)) {
        feeAwal = feeMin
      }
      feeEntry = formatKeAngka(feeAwal, desimalNominal)
    }

    const feeEntryDecimal = new Decimal(feeEntry)
    if (feeEntryDecimal.gte(modalMargin)) {
      throw new Error('Fee entry tidak boleh sama dengan atau melebihi modal')
    }

    nilaiBasisEntry = modalMargin.minus(feeEntryDecimal)
  } else {
    nilaiBasisEntry = modalMargin.times(leverage)
  }

  if (!isKosong(input.jumlah_koin_override)) {
    const koinOverride = keDecimal(input.jumlah_koin_override, 'Jumlah koin override')
    if (koinOverride.lte(0)) {
      throw new Error('Jumlah koin harus lebih dari 0')
    }
    jumlahKoin = formatKeAngka(koinOverride, DECIMAL_PLACES.kripto)
  } else {
    const koinMentah = nilaiBasisEntry.dividedBy(hargaEntry)
    jumlahKoin = formatKeAngka(koinMentah, DECIMAL_PLACES.kripto)
  }

  const jumlahKoinDecimal = new Decimal(jumlahKoin)
  if (jumlahKoinDecimal.lte(0)) {
    throw new Error('Jumlah koin hasil kalkulasi terlalu kecil setelah pembulatan 8 desimal')
  }

  if (!isSpot) {
    // Fee Futures dihitung dari nilai nosional posisi aktual, bukan dari margin semata
    const nosionalEntryAktual = jumlahKoinDecimal.times(hargaEntry)
    if (!isKosong(input.fee_entry_override)) {
      const feeOverride = keDecimal(input.fee_entry_override, 'Fee entry override')
      if (feeOverride.lt(0)) {
        throw new Error('Fee entry tidak boleh negatif')
      }
      feeEntry = formatKeAngka(feeOverride, desimalNominal)
    } else {
      const komponen = hitungKomponenFeePersen(nosionalEntryAktual, feeEntryRate, feeMin, 0)
      feeEntry = formatKeAngka(komponen.total, desimalNominal)
    }
    nilaiBasisEntry = nosionalEntryAktual
  }

  const rrrDecimal = hitungRiskRewardRatio(arah, hargaEntry, stopLoss, takeProfit)
  const peringatan = periksaPeringatanSlTp(arah, hargaEntry, stopLoss, takeProfit)

  const hasil = {
    tipe_produk: tipeProduk,
    mata_uang: mataUang,
    arah,
    modal_margin: formatKeAngka(modalMargin, desimalNominal),
    leverage: isSpot ? 1 : formatKeAngka(leverage, 2),
    mode_margin: modeMargin,
    harga_likuidasi: hargaLikuidasi,
    jumlah_koin: jumlahKoin,
    nilai_aset_bersih_entry: formatKeAngka(nilaiBasisEntry, desimalNominal),
    fee_entry_rate_snapshot: formatKeAngka(feeEntryRate, 4),
    fee_exit_rate_snapshot: formatKeAngka(feeExitRate, 4),
    fee_entry: feeEntry,
    fee_exit: null,
    funding_fee: fundingFee,
    profit_loss_nominal: null,
    profit_loss_persen: null,
    roe_persen: null,
    risk_reward_ratio: formatKeAngka(rrrDecimal, 2),
    status,
    peringatan,
  }

  if (status === 'Closed') {
    const hargaExit = keDecimal(input.harga_exit, 'Harga exit')
    if (hargaExit.lte(0)) {
      throw new Error('Harga exit harus lebih dari 0')
    }

    const nilaiJualKotor = jumlahKoinDecimal.times(hargaExit)
    let feeExit

    if (!isKosong(input.fee_exit_override)) {
      const feeExitOverride = keDecimal(input.fee_exit_override, 'Fee exit override')
      if (feeExitOverride.lt(0)) {
        throw new Error('Fee exit tidak boleh negatif')
      }
      feeExit = formatKeAngka(feeExitOverride, desimalNominal)
    } else {
      const komponenExit = hitungKomponenFeePersen(
        nilaiJualKotor,
        feeExitRate,
        feeMin,
        pajakJualRate
      )
      feeExit = formatKeAngka(komponenExit.total, desimalNominal)
    }

    const feeExitDecimal = new Decimal(feeExit)

    if (isSpot) {
      const pnlSpot = nilaiJualKotor.minus(feeExitDecimal).minus(modalMargin)
      const persenSpot = pnlSpot.dividedBy(modalMargin).times(100)

      hasil.fee_exit = feeExit
      hasil.profit_loss_nominal = formatKeAngka(pnlSpot, desimalNominal)
      hasil.profit_loss_persen = formatKeAngka(persenSpot, 2)
    } else {
      const selisihHarga = arah === 'Long'
        ? hargaExit.minus(hargaEntry)
        : hargaEntry.minus(hargaExit)
      const pnlFutures = selisihHarga
        .times(jumlahKoinDecimal)
        .minus(new Decimal(feeEntry))
        .minus(feeExitDecimal)
        .plus(new Decimal(fundingFee))
      const persenHarga = selisihHarga.dividedBy(hargaEntry).times(100)
      const roePersen = pnlFutures.dividedBy(modalMargin).times(100)

      hasil.fee_exit = feeExit
      hasil.profit_loss_nominal = formatKeAngka(pnlFutures, desimalNominal)
      hasil.profit_loss_persen = formatKeAngka(persenHarga, 2)
      hasil.roe_persen = formatKeAngka(roePersen, 2)
    }
  }

  return hasil
}

/**
 * Menentukan ukuran kontrak standar, ukuran 1 pip, serta jenis konversi ke USD
 * berdasarkan simbol pasangan Forex atau logam mulia.
 */
export function ambilSpesifikasiPairForex(pair) {
  if (typeof pair !== 'string' || pair.trim().length === 0) {
    throw new Error('Pair forex wajib diisi')
  }
  const pairBersih = pair.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (pairBersih.length === 0) {
    throw new Error('Pair forex tidak valid')
  }

  let contractSize = 100000
  let pipSize = 0.0001

  if (pairBersih.startsWith('XAU')) {
    contractSize = 100
    pipSize = 0.01
  } else if (pairBersih.startsWith('XAG')) {
    contractSize = 5000
    pipSize = 0.001
  } else if (pairBersih.endsWith('JPY')) {
    pipSize = 0.01
  }

  let tipeKonversi = 'CROSS'
  if (pairBersih.endsWith('USD')) {
    tipeKonversi = 'QUOTE_USD'
  } else if (pairBersih.startsWith('USD')) {
    tipeKonversi = 'BASE_USD'
  }

  return {
    pairBersih,
    contractSize,
    pipSize,
    tipeKonversi,
  }
}

/**
 * Menghitung parameter transaksi Forex berbasis akun USD.
 * Fee per lot bersifat round-turn dan langsung dibebankan penuh pada fee_entry
 * (dapat ditimpa melalui fee_entry_override) sehingga fee_exit selalu bernilai 0.
 * Parameter pip_value merujuk pada nilai USD per pip untuk keseluruhan ukuran lot
 * posisi yang dibuka.
 */
export function hitungTransaksiForex(input = {}) {
  const spec = ambilSpesifikasiPairForex(input.pair)
  const arah = validasiArahBebas(input.arah ?? 'Long')
  const status = validasiStatus(input.status ?? 'Closed')

  const lotDecimal = keDecimal(input.lot, 'Lot forex')
  if (lotDecimal.lte(0)) {
    throw new Error('Lot forex harus lebih dari 0')
  }
  const lot = formatKeAngka(lotDecimal, 2)
  const lotFinal = new Decimal(lot)
  if (lotFinal.lte(0)) {
    throw new Error('Lot forex setelah pembulatan 2 desimal harus lebih dari 0')
  }

  const contractSizeDecimal = isKosong(input.contract_size)
    ? new Decimal(spec.contractSize)
    : keDecimal(input.contract_size, 'Contract size')
  if (contractSizeDecimal.lte(0)) {
    throw new Error('Contract size harus lebih dari 0')
  }

  let kursKonversiUsd = null
  if (!isKosong(input.kurs_konversi_usd)) {
    const kurs = keDecimal(input.kurs_konversi_usd, 'Kurs konversi USD')
    if (kurs.lte(0)) {
      throw new Error('Kurs konversi USD harus lebih dari 0')
    }
    kursKonversiUsd = kurs.toNumber()
  }

  let modalMargin = null
  if (!isKosong(input.modal_margin)) {
    const margin = keDecimal(input.modal_margin, 'Modal margin')
    if (margin.lte(0)) {
      throw new Error('Modal margin harus lebih dari 0')
    }
    modalMargin = formatKeAngka(margin, DECIMAL_PLACES.usd)
    if (new Decimal(modalMargin).lte(0)) {
      throw new Error('Modal margin setelah pembulatan 2 desimal harus lebih dari 0')
    }
  }

  let pipValue = null
  if (!isKosong(input.pip_value)) {
    const nilaiPip = keDecimal(input.pip_value, 'Pip value')
    if (nilaiPip.lte(0)) {
      throw new Error('Pip value harus lebih dari 0')
    }
    pipValue = formatKeAngka(nilaiPip, DECIMAL_PLACES.usd)
    if (new Decimal(pipValue).lte(0)) {
      throw new Error('Pip value setelah pembulatan 2 desimal harus lebih dari 0')
    }
  }

  const hargaEntry = keDecimal(input.harga_entry, 'Harga entry')
  const stopLoss = keDecimal(input.stop_loss, 'Stop loss')
  const takeProfit = keDecimal(input.take_profit, 'Take profit')
  if (hargaEntry.lte(0) || stopLoss.lte(0) || takeProfit.lte(0)) {
    throw new Error('Harga entry, stop loss, dan take profit harus lebih dari 0')
  }

  const feePerLot = keDecimalOpsional(input.fee_per_lot, 0, 'Fee per lot')
  if (feePerLot.lt(0)) {
    throw new Error('Fee per lot tidak boleh negatif')
  }

  let feeEntry
  if (!isKosong(input.fee_entry_override)) {
    const feeOverride = keDecimal(input.fee_entry_override, 'Fee entry override')
    if (feeOverride.lt(0)) {
      throw new Error('Fee entry tidak boleh negatif')
    }
    feeEntry = formatKeAngka(feeOverride, DECIMAL_PLACES.usd)
  } else {
    feeEntry = formatKeAngka(lotFinal.times(feePerLot), DECIMAL_PLACES.usd)
  }
  const swap = formatKeAngka(
    keDecimalOpsional(input.swap, 0, 'Swap'),
    DECIMAL_PLACES.usd
  )

  const rrrDecimal = hitungRiskRewardRatio(arah, hargaEntry, stopLoss, takeProfit)
  const peringatan = periksaPeringatanSlTp(arah, hargaEntry, stopLoss, takeProfit)

  const hasil = {
    pair: spec.pairBersih,
    arah,
    mata_uang: 'USD',
    lot,
    contract_size: formatKeAngka(contractSizeDecimal, 4),
    tipe_konversi: spec.tipeKonversi,
    pip_size: spec.pipSize,
    kurs_konversi_usd: kursKonversiUsd,
    modal_margin: modalMargin,
    harga_entry: formatKeAngka(hargaEntry, DECIMAL_PLACES.forex),
    stop_loss: formatKeAngka(stopLoss, DECIMAL_PLACES.forex),
    take_profit: formatKeAngka(takeProfit, DECIMAL_PLACES.forex),
    harga_exit: null,
    fee_per_lot_snapshot: formatKeAngka(feePerLot, 4),
    fee_entry: feeEntry,
    fee_exit: 0,
    swap,
    pip_value: pipValue,
    jumlah_pips: null,
    profit_loss_nominal: null,
    profit_loss_persen: null,
    risk_reward_ratio: formatKeAngka(rrrDecimal, 2),
    status,
    peringatan,
  }

  if (status === 'Closed') {
    const hargaExit = keDecimal(input.harga_exit, 'Harga exit')
    if (hargaExit.lte(0)) {
      throw new Error('Harga exit harus lebih dari 0')
    }

    const selisihHarga = arah === 'Long'
      ? hargaExit.minus(hargaEntry)
      : hargaEntry.minus(hargaExit)
    const jumlahPipsDecimal = selisihHarga.dividedBy(new Decimal(spec.pipSize))

    let grossUsd
    if (kursKonversiUsd !== null) {
      grossUsd = selisihHarga
        .times(lotFinal)
        .times(contractSizeDecimal)
        .times(new Decimal(kursKonversiUsd))
    } else if (spec.tipeKonversi === 'QUOTE_USD') {
      grossUsd = selisihHarga.times(lotFinal).times(contractSizeDecimal)
    } else if (spec.tipeKonversi === 'BASE_USD') {
      grossUsd = selisihHarga.times(lotFinal).times(contractSizeDecimal).dividedBy(hargaExit)
    } else if (pipValue !== null) {
      grossUsd = jumlahPipsDecimal.times(new Decimal(pipValue))
    } else {
      throw new Error('Cross pair non-USD memerlukan kurs konversi USD atau pip value')
    }

    const pnlDecimal = grossUsd.minus(new Decimal(feeEntry)).plus(new Decimal(swap))
    const pnlFinal = formatKeAngka(pnlDecimal, DECIMAL_PLACES.usd)

    hasil.harga_exit = formatKeAngka(hargaExit, DECIMAL_PLACES.forex)
    hasil.jumlah_pips = formatKeAngka(jumlahPipsDecimal, 1)
    hasil.profit_loss_nominal = pnlFinal

    if (modalMargin !== null) {
      const persen = new Decimal(pnlFinal).dividedBy(new Decimal(modalMargin)).times(100)
      hasil.profit_loss_persen = formatKeAngka(persen, 2)
    }
  }

  return hasil
}

/**
 * Menghitung ringkasan performa dan modal terikat dari sekumpulan transaksi
 * menggunakan aritmetika Decimal. Realized PnL dan win rate hanya menghitung
 * transaksi berstatus Closed.
 */
export function hitungRingkasanPerforma(daftarTransaksi, opsi = {}) {
  const mataUang = (typeof opsi.mataUang === 'string' && opsi.mataUang.trim().length > 0
    ? opsi.mataUang.trim()
    : 'IDR'
  ).toUpperCase()
  const desimalNominal = mataUang === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd

  if (!Array.isArray(daftarTransaksi) || daftarTransaksi.length === 0) {
    return {
      totalTransaksi: 0,
      jumlahOpen: 0,
      jumlahClosed: 0,
      jumlahMenang: 0,
      jumlahKalah: 0,
      jumlahImpas: 0,
      totalProfitLoss: 0,
      winRate: 0,
      totalFeeEntryOpen: 0,
      totalModalTerikatOpen: 0,
    }
  }

  let jumlahOpen = 0
  let jumlahClosed = 0
  let jumlahClosedValid = 0
  let jumlahMenang = 0
  let jumlahKalah = 0
  let jumlahImpas = 0
  let totalPnlDecimal = new Decimal(0)
  let totalFeeEntryOpenDecimal = new Decimal(0)
  let totalModalTerikatOpenDecimal = new Decimal(0)

  for (const transaksi of daftarTransaksi) {
    if (!transaksi || typeof transaksi !== 'object') {
      continue
    }

    if (transaksi.status === 'Open') {
      jumlahOpen += 1
      const feeEntryDecimal = keDecimalOpsional(transaksi.fee_entry, 0, 'Fee entry')
      totalFeeEntryOpenDecimal = totalFeeEntryOpenDecimal.plus(feeEntryDecimal)

      const nilaiModal = !isKosong(transaksi.modal_posisi)
        ? transaksi.modal_posisi
        : transaksi.modal_margin
      if (!isKosong(nilaiModal)) {
        const modalDecimal = keDecimalOpsional(nilaiModal, 0, 'Modal posisi')
        const isKriptoSpot =
          isKosong(transaksi.modal_posisi) &&
          String(transaksi.tipe_produk ?? '').trim().toLowerCase() === 'spot'

        if (isKriptoSpot) {
          // Net-from-Modal: modal_margin sudah mencakup fee_entry inklusif
          const nilaiAsetBersih = modalDecimal.minus(feeEntryDecimal)
          totalModalTerikatOpenDecimal = totalModalTerikatOpenDecimal.plus(
            nilaiAsetBersih.lt(0) ? new Decimal(0) : nilaiAsetBersih
          )
        } else {
          totalModalTerikatOpenDecimal = totalModalTerikatOpenDecimal.plus(modalDecimal)
        }
      }
      continue
    }

    if (transaksi.status === 'Closed') {
      jumlahClosed += 1
      if (isKosong(transaksi.profit_loss_nominal)) {
        continue
      }
      const pnl = keDecimal(transaksi.profit_loss_nominal, 'Profit/loss nominal')
      totalPnlDecimal = totalPnlDecimal.plus(pnl)
      jumlahClosedValid += 1

      if (pnl.gt(0)) {
        jumlahMenang += 1
      } else if (pnl.lt(0)) {
        jumlahKalah += 1
      } else {
        jumlahImpas += 1
      }
    }
  }

  const winRateDecimal = jumlahClosedValid > 0
    ? new Decimal(jumlahMenang).dividedBy(jumlahClosedValid).times(100)
    : new Decimal(0)

  return {
    totalTransaksi: daftarTransaksi.length,
    jumlahOpen,
    jumlahClosed,
    jumlahMenang,
    jumlahKalah,
    jumlahImpas,
    totalProfitLoss: formatKeAngka(totalPnlDecimal, desimalNominal),
    winRate: formatKeAngka(winRateDecimal, 2),
    totalFeeEntryOpen: formatKeAngka(totalFeeEntryOpenDecimal, desimalNominal),
    totalModalTerikatOpen: formatKeAngka(totalModalTerikatOpenDecimal, desimalNominal),
  }
}