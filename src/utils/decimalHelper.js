import Decimal from 'decimal.js'

/**
 * Konfigurasi presisi global Decimal.js.
 * Precision 20 cukup menampung kalkulasi kripto hingga 8 desimal
 * saat dikalikan nominal Rupiah maupun nilai nosional besar tanpa hilang akurasi.
 */
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP })

/**
 * Standar jumlah desimal lintas aplikasi:
 * saham dan rupiah dibulatkan ke bilangan bulat sesuai aturan BEI dan saldo lokal,
 * sedangkan usd disimpan 2 desimal, forex 5 desimal, dan kripto 8 desimal.
 */
export const DECIMAL_PLACES = {
  saham: 0,
  forex: 5,
  kripto: 8,
  rupiah: 0,
  usd: 2,
}

/**
 * Mengonversi nilai numerik wajib menjadi objek Decimal secara ketat.
 * Menolak null, undefined, string kosong, boolean, NaN, Infinity, serta teks non-angka.
 */
export function keDecimal(nilai, namaField = 'Nilai') {
  if (nilai instanceof Decimal) {
    if (!nilai.isFinite()) {
      throw new Error(`${namaField} harus berupa angka hingga (finite)`)
    }
    return nilai
  }

  if (nilai === null || nilai === undefined || typeof nilai === 'boolean') {
    throw new Error(`${namaField} wajib berupa angka yang valid`)
  }

  if (typeof nilai === 'number') {
    if (!Number.isFinite(nilai)) {
      throw new Error(`${namaField} harus berupa angka hingga (finite)`)
    }
    return new Decimal(nilai)
  }

  if (typeof nilai === 'string') {
    const bersih = nilai.trim()
    if (bersih.length === 0) {
      throw new Error(`${namaField} wajib diisi`)
    }
    try {
      const hasil = new Decimal(bersih)
      if (!hasil.isFinite()) {
        throw new Error(`${namaField} harus berupa angka hingga (finite)`)
      }
      return hasil
    } catch {
      throw new Error(`${namaField} bukan format angka yang valid`)
    }
  }

  throw new Error(`${namaField} wajib berupa angka yang valid`)
}

/**
 * Mengonversi nilai numerik opsional menjadi objek Decimal.
 * Nilai kosong (null, undefined, atau string kosong dari v-model.number)
 * dinormalisasi ke defaultNilai, sedangkan teks rusak seperti "abc" tetap ditolak.
 */
export function keDecimalOpsional(nilai, defaultNilai = 0, namaField = 'Nilai') {
  if (nilai === null || nilai === undefined) {
    return new Decimal(defaultNilai)
  }
  if (typeof nilai === 'string' && nilai.trim().length === 0) {
    return new Decimal(defaultNilai)
  }
  return keDecimal(nilai, namaField)
}

/**
 * Menghitung profit atau loss nominal bersih untuk posisi Long.
 * Rumus: (hargaExit - hargaEntry) * jumlahPosisi - (feeEntry + feeExit).
 */
export function hitungProfitLong(
  hargaEntry,
  hargaExit,
  jumlahPosisi,
  feeEntry = 0,
  feeExit = 0
) {
  const entry = keDecimal(hargaEntry, 'Harga entry')
  const exit = keDecimal(hargaExit, 'Harga exit')
  const jumlah = keDecimal(jumlahPosisi, 'Jumlah posisi')
  const fee = keDecimalOpsional(feeEntry, 0, 'Fee entry').plus(
    keDecimalOpsional(feeExit, 0, 'Fee exit')
  )

  return exit.minus(entry).times(jumlah).minus(fee)
}

/**
 * Menghitung profit atau loss nominal bersih untuk posisi Short.
 * Rumus: (hargaEntry - hargaExit) * jumlahPosisi - (feeEntry + feeExit).
 */
export function hitungProfitShort(
  hargaEntry,
  hargaExit,
  jumlahPosisi,
  feeEntry = 0,
  feeExit = 0
) {
  const entry = keDecimal(hargaEntry, 'Harga entry')
  const exit = keDecimal(hargaExit, 'Harga exit')
  const jumlah = keDecimal(jumlahPosisi, 'Jumlah posisi')
  const fee = keDecimalOpsional(feeEntry, 0, 'Fee entry').plus(
    keDecimalOpsional(feeExit, 0, 'Fee exit')
  )

  return entry.minus(exit).times(jumlah).minus(fee)
}

/**
 * Pembungkus kalkulasi profit/loss sesuai arah posisi ('Long' atau 'Short').
 */
export function hitungProfitLoss(
  arah,
  hargaEntry,
  hargaExit,
  jumlahPosisi,
  feeEntry = 0,
  feeExit = 0
) {
  if (arah === 'Long') {
    return hitungProfitLong(hargaEntry, hargaExit, jumlahPosisi, feeEntry, feeExit)
  }
  if (arah === 'Short') {
    return hitungProfitShort(hargaEntry, hargaExit, jumlahPosisi, feeEntry, feeExit)
  }
  throw new Error(`Arah posisi tidak dikenali: ${arah}`)
}

/**
 * Menghitung persentase profit/loss terhadap modal posisi (hargaEntry * jumlahPosisi).
 * Mengembalikan 0 apabila modal posisi bernilai nol atau negatif.
 */
export function hitungProfitPersen(profitNominal, hargaEntry, jumlahPosisi) {
  const profit = keDecimal(profitNominal, 'Profit nominal')
  const modalPosisi = keDecimal(hargaEntry, 'Harga entry').times(
    keDecimal(jumlahPosisi, 'Jumlah posisi')
  )

  if (modalPosisi.lte(0)) {
    return new Decimal(0)
  }

  return profit.dividedBy(modalPosisi).times(100)
}

/**
 * Menghitung Risk to Reward Ratio berdasarkan arah posisi.
 * Mengembalikan 0 apabila jarak risk atau reward tidak positif (misalnya
 * kasus trailing stop di atas entry atau target take profit terbalik),
 * sehingga tidak pernah menampilkan rasio negatif.
 */
export function hitungRiskRewardRatio(arah, hargaEntry, stopLoss, takeProfit) {
  const entry = keDecimal(hargaEntry, 'Harga entry')
  const sl = keDecimal(stopLoss, 'Stop loss')
  const tp = keDecimal(takeProfit, 'Take profit')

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

  if (risk.lte(0) || reward.lte(0)) {
    return new Decimal(0)
  }

  return reward.dividedBy(risk)
}

/**
 * Menghitung estimasi jumlah unit koin dari modal dibagi harga entry per koin.
 * Menolak harga entry bernilai nol atau negatif secara eksplisit.
 */
export function hitungEstimasiJumlahKoin(nominalModal, hargaEntry) {
  const modal = keDecimal(nominalModal, 'Nominal modal')
  const entry = keDecimal(hargaEntry, 'Harga entry')

  if (modal.lt(0)) {
    throw new Error('Nominal modal tidak boleh negatif')
  }
  if (entry.lte(0)) {
    throw new Error('Harga entry harus lebih dari 0')
  }

  return modal.dividedBy(entry)
}

/**
 * Membulatkan nilai Decimal ke jumlah desimal tertentu dengan ROUND_HALF_UP
 * lalu mengubahnya menjadi Number biasa serta menormalisasi nilai -0 ke 0.
 */
export function formatKeAngka(nilaiDecimal, jumlahDesimal = 2) {
  const hasil = keDecimal(nilaiDecimal, 'Nilai')
    .toDecimalPlaces(jumlahDesimal, Decimal.ROUND_HALF_UP)
    .toNumber()

  return hasil === 0 ? 0 : hasil
}

/**
 * Memformat angka menjadi string mata uang untuk kebutuhan tampilan UI.
 * Menggunakan fallback '-' pada nilai kosong atau tidak valid agar kegagalan
 * satu sel data tidak merusak render seluruh tabel dashboard.
 */
export function formatMataUang(nilai, mataUang = 'IDR') {
  if (nilai === null || nilai === undefined) {
    return '-'
  }
  if (typeof nilai === 'string' && nilai.trim().length === 0) {
    return '-'
  }

  const kode = (typeof mataUang === 'string' && mataUang.trim().length > 0
    ? mataUang.trim()
    : 'IDR'
  ).toUpperCase()
  const jumlahDesimal = kode === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd

  let angka
  try {
    angka = formatKeAngka(nilai, jumlahDesimal)
  } catch {
    return '-'
  }

  const formatter = new Intl.NumberFormat(kode === 'IDR' ? 'id-ID' : 'en-US', {
    style: 'currency',
    currency: kode,
    minimumFractionDigits: jumlahDesimal,
    maximumFractionDigits: jumlahDesimal,
  })

  return formatter.format(angka)
}