import Decimal from 'decimal.js'

/**
 * Konfigurasi presisi global Decimal.js.
 * Precision 20 dipilih agar cukup menampung kalkulasi kripto
 * yang memerlukan hingga 8 desimal tanpa kehilangan akurasi
 * saat dikalikan dengan nominal Rupiah yang bisa mencapai jutaan.
 */
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP })

/**
 * Jumlah desimal standar untuk masing masing instrumen.
 * Dipakai konsisten di seluruh aplikasi agar tidak ada perbedaan
 * pembulatan antara form input dan tampilan dashboard.
 */
export const DECIMAL_PLACES = {
  saham: 2,
  forex: 5,
  kripto: 8,
  rupiah: 2,
}

/**
 * Menghitung profit atau loss nominal untuk posisi Long.
 * Rumus: (harga exit dikurangi harga entry) dikali jumlah posisi,
 * dikurangi fee entry dan fee exit.
 */
export function hitungProfitLong(hargaEntry, hargaExit, jumlahPosisi, feeEntry, feeExit) {
  const entry = new Decimal(hargaEntry)
  const exit = new Decimal(hargaExit)
  const jumlah = new Decimal(jumlahPosisi)
  const fee = new Decimal(feeEntry).plus(feeExit)

  return exit.minus(entry).times(jumlah).minus(fee)
}

/**
 * Menghitung profit atau loss nominal untuk posisi Short.
 * Rumus kebalikan dari Long, karena profit didapat saat harga turun.
 */
export function hitungProfitShort(hargaEntry, hargaExit, jumlahPosisi, feeEntry, feeExit) {
  const entry = new Decimal(hargaEntry)
  const exit = new Decimal(hargaExit)
  const jumlah = new Decimal(jumlahPosisi)
  const fee = new Decimal(feeEntry).plus(feeExit)

  return entry.minus(exit).times(jumlah).minus(fee)
}

/**
 * Fungsi pembungkus yang memilih rumus sesuai arah posisi.
 * Dipakai langsung oleh komponen form dan dashboard.
 */
export function hitungProfitLoss(arah, hargaEntry, hargaExit, jumlahPosisi, feeEntry, feeExit) {
  const params = [hargaEntry, hargaExit, jumlahPosisi, feeEntry, feeExit]

  if (arah === 'Long') {
    return hitungProfitLong(...params)
  }

  if (arah === 'Short') {
    return hitungProfitShort(...params)
  }

  throw new Error(`Arah posisi tidak dikenali: ${arah}`)
}

/**
 * Menghitung profit atau loss dalam bentuk persentase terhadap modal
 * yang dipakai pada posisi tersebut (bukan terhadap total saldo broker).
 * Modal posisi dihitung dari harga entry dikali jumlah posisi.
 */
export function hitungProfitPersen(profitNominal, hargaEntry, jumlahPosisi) {
  const modalPosisi = new Decimal(hargaEntry).times(jumlahPosisi)

  if (modalPosisi.isZero()) {
    return new Decimal(0)
  }

  return new Decimal(profitNominal).dividedBy(modalPosisi).times(100)
}

/**
 * Menghitung Risk to Reward Ratio.
 * Risk adalah jarak entry ke stop loss, reward adalah jarak entry ke take profit.
 * Hasil dinyatakan dalam bentuk rasio, misalnya 2.5 berarti 1 banding 2.5.
 */
export function hitungRiskRewardRatio(arah, hargaEntry, stopLoss, takeProfit) {
  const entry = new Decimal(hargaEntry)
  const sl = new Decimal(stopLoss)
  const tp = new Decimal(takeProfit)

  let risk
  let reward

  if (arah === 'Long') {
    risk = entry.minus(sl)
    reward = tp.minus(entry)
  } else if (arah === 'Short') {
    risk = sl.minus(entry)
    reward = entry.minus(tp)
  } else {
    throw new Error(`Arah posisi tidak dikenali: ${arah}`)
  }

  if (risk.isZero() || risk.isNegative()) {
    return new Decimal(0)
  }

  return reward.dividedBy(risk)
}

/**
 * Menghitung estimasi jumlah koin untuk instrumen Kripto,
 * dari nominal Rupiah yang diinput dibagi harga entry per koin.
 */
export function hitungEstimasiJumlahKoin(nominalRupiah, hargaEntry) {
  const nominal = new Decimal(nominalRupiah)
  const entry = new Decimal(hargaEntry)

  if (entry.isZero()) {
    return new Decimal(0)
  }

  return nominal.dividedBy(entry)
}

/**
 * Membulatkan sebuah nilai Decimal ke jumlah desimal tertentu
 * dan mengembalikannya sebagai Number biasa, siap dikirim ke Apps Script.
 * Konversi ke Number dilakukan di titik paling akhir, setelah seluruh
 * kalkulasi presisi selesai, bukan di tengah proses perhitungan.
 */
export function formatKeAngka(nilaiDecimal, jumlahDesimal) {
  return new Decimal(nilaiDecimal).toDecimalPlaces(jumlahDesimal).toNumber()
}

/**
 * Memformat nilai numerik menjadi string mata uang untuk ditampilkan
 * di UI, misalnya "Rp 1.500.000" atau "$1,500.00".
 */
export function formatMataUang(nilai, mataUang = 'IDR') {
  const formatter = new Intl.NumberFormat(mataUang === 'IDR' ? 'id-ID' : 'en-US', {
    style: 'currency',
    currency: mataUang,
    minimumFractionDigits: mataUang === 'IDR' ? 0 : 2,
    maximumFractionDigits: mataUang === 'IDR' ? 0 : 2,
  })

  return formatter.format(nilai)
}