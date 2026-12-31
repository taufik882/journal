import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import Decimal from 'decimal.js'
import * as apiService from '@/services/apiService'
import { useAuthStore } from '@/stores/authStore'
import {
  normalisasiAktif,
  normalisasiInstrumen,
  normalisasiMataUang,
  normalisasiNamaBroker,
} from '@/stores/configFeeStore'
import {
  isTanggalValid,
  normalisasiTanggalString,
  urutkanTerbaru,
} from '@/utils/dateHelper'
import {
  DECIMAL_PLACES,
  formatKeAngka,
  keDecimal,
  keDecimalOpsional,
} from '@/utils/decimalHelper'

export const ALLOWED_INSTRUMEN = ['Saham', 'Kripto', 'Forex']
export const ALLOWED_MUTASI_MODAL = ['Saldo_Awal', 'Deposit', 'Withdraw']

const URUTAN_INSTRUMEN = {
  Saham: 0,
  Kripto: 1,
  Forex: 2,
}

function isKosong(nilai) {
  return (
    nilai === null ||
    nilai === undefined ||
    (typeof nilai === 'string' && nilai.trim().length === 0)
  )
}

function ambilDesimalMataUang(mataUang) {
  return mataUang === 'IDR' ? DECIMAL_PLACES.rupiah : DECIMAL_PLACES.usd
}

function buatKunciKelompok(namaBroker, instrumen, mataUang) {
  return `${normalisasiNamaBroker(namaBroker)}|${instrumen}|${mataUang}`
}

function buatPetaNamaKanonis(daftarConfig) {
  const peta = new Map()
  if (!Array.isArray(daftarConfig)) {
    return peta
  }

  for (const item of daftarConfig) {
    if (!item || typeof item !== 'object' || !normalisasiAktif(item.aktif)) {
      continue
    }
    const nama = String(item.nama_broker ?? '').trim()
    const instrumen = normalisasiInstrumen(item.instrumen)
    if (!nama || !ALLOWED_INSTRUMEN.includes(instrumen)) {
      continue
    }
    const kunci = `${normalisasiNamaBroker(nama)}|${instrumen}`
    if (!peta.has(kunci)) {
      peta.set(kunci, nama)
    }
  }

  for (const item of daftarConfig) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const nama = String(item.nama_broker ?? '').trim()
    const instrumen = normalisasiInstrumen(item.instrumen)
    if (!nama || !ALLOWED_INSTRUMEN.includes(instrumen)) {
      continue
    }
    const kunci = `${normalisasiNamaBroker(nama)}|${instrumen}`
    if (!peta.has(kunci)) {
      peta.set(kunci, nama)
    }
  }

  return peta
}

function buatAkumulatorKelompok(namaBroker, instrumen, mataUang) {
  return {
    kunci: buatKunciKelompok(namaBroker, instrumen, mataUang),
    nama_broker: namaBroker,
    instrumen,
    mata_uang: mataUang,
    saldoAwal: new Decimal(0),
    totalDepositBersih: new Decimal(0),
    totalWithdrawTotal: new Decimal(0),
    totalBiayaAdmin: new Decimal(0),
    mutasiBersih: new Decimal(0),
    totalProfitLossTerealisasi: new Decimal(0),
    totalFeeEntryOpen: new Decimal(0),
    modalTerikatOpen: new Decimal(0),
    jumlahOpen: 0,
    jumlahClosed: 0,
    jumlahMutasi: 0,
  }
}

function ambilAtauBuatKelompok(petaKelompok, petaKanonis, namaBrokerMentah, instrumen, mataUang) {
  const namaTrim = String(namaBrokerMentah ?? '').trim()
  const kunci = buatKunciKelompok(namaTrim, instrumen, mataUang)

  if (petaKelompok.has(kunci)) {
    return petaKelompok.get(kunci)
  }

  const kunciKanonis = `${normalisasiNamaBroker(namaTrim)}|${instrumen}`
  const namaTampilan = petaKanonis.get(kunciKanonis) ?? namaTrim
  const kelompok = buatAkumulatorKelompok(namaTampilan, instrumen, mataUang)
  petaKelompok.set(kunci, kelompok)
  return kelompok
}

function validasiDanNormalisasiMataUang(instrumen, mataUangMentah) {
  const mataUang = normalisasiMataUang(mataUangMentah)
  if (mataUang !== 'IDR' && mataUang !== 'USD') {
    throw new Error('Mata uang harus IDR atau USD')
  }
  if (instrumen === 'Saham' && mataUang !== 'IDR') {
    throw new Error('Modal broker Saham wajib memakai mata uang IDR')
  }
  if (instrumen === 'Forex' && mataUang !== 'USD') {
    throw new Error('Modal broker Forex wajib memakai mata uang USD')
  }
  return mataUang
}

/**
 * Memvalidasi dan menormalisasi payload mutasi modal agar selaras dengan
 * aturan Code.gs serta menjaga integritas biaya_admin pada Deposit/Withdraw.
 */
export function normalisasiPayloadModal(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Data mutasi modal harus berupa objek')
  }

  const tanggal = String(input.tanggal ?? '').trim()
  if (!isTanggalValid(tanggal)) {
    throw new Error('Tanggal wajib berformat YYYY-MM-DD yang valid')
  }

  const namaBroker = String(input.nama_broker ?? '').trim()
  if (!namaBroker) {
    throw new Error('Nama broker wajib diisi')
  }

  const instrumen = normalisasiInstrumen(input.instrumen)
  if (!ALLOWED_INSTRUMEN.includes(instrumen)) {
    throw new Error('Instrumen harus Saham, Kripto, atau Forex')
  }

  const mataUang = validasiDanNormalisasiMataUang(instrumen, input.mata_uang)

  const tipeMutasi = String(input.tipe_mutasi ?? '').trim()
  if (!ALLOWED_MUTASI_MODAL.includes(tipeMutasi)) {
    throw new Error('Tipe mutasi harus Saldo_Awal, Deposit, atau Withdraw')
  }

  const desimal = ambilDesimalMataUang(mataUang)
  const nominalAwal = keDecimal(input.nominal, 'Nominal mutasi')
  if (nominalAwal.lte(0)) {
    throw new Error('Nominal mutasi harus lebih dari 0')
  }
  const nominal = formatKeAngka(nominalAwal, desimal)
  const nominalFinal = new Decimal(nominal)
  if (nominalFinal.lte(0)) {
    throw new Error('Nominal mutasi setelah pembulatan harus lebih dari 0')
  }

  const biayaAdminAwal = keDecimalOpsional(input.biaya_admin, 0, 'Biaya admin')
  if (biayaAdminAwal.lt(0)) {
    throw new Error('Biaya admin tidak boleh negatif')
  }
  const biayaAdmin = formatKeAngka(biayaAdminAwal, desimal)
  const biayaAdminFinal = new Decimal(biayaAdmin)

  if (tipeMutasi === 'Saldo_Awal' && biayaAdminFinal.gt(0)) {
    throw new Error('Biaya admin hanya berlaku untuk tipe mutasi Deposit atau Withdraw')
  }

  if (tipeMutasi === 'Deposit' && biayaAdminFinal.gt(nominalFinal)) {
    throw new Error('Biaya admin Deposit tidak boleh melebihi nominal deposit')
  }

  if (input.catatan !== undefined && input.catatan !== null && typeof input.catatan !== 'string') {
    throw new Error('Catatan harus berupa teks')
  }

  return {
    tanggal,
    nama_broker: namaBroker,
    instrumen,
    mata_uang: mataUang,
    tipe_mutasi: tipeMutasi,
    nominal,
    biaya_admin: biayaAdmin,
    catatan: isKosong(input.catatan) ? '' : input.catatan.trim(),
  }
}

function prosesDaftarTransaksi(
  daftarTransaksi,
  instrumen,
  petaKelompok,
  petaKanonis,
  peringatan
) {
  if (!Array.isArray(daftarTransaksi)) {
    return
  }

  for (let i = 0; i < daftarTransaksi.length; i += 1) {
    const tx = daftarTransaksi[i]
    if (!tx || typeof tx !== 'object') {
      continue
    }

    const namaBroker = String(tx.broker ?? tx.nama_broker ?? '').trim()
    if (!namaBroker) {
      peringatan.push(
        `Transaksi ${instrumen} baris ke-${i + 1}: nama broker kosong sehingga tidak diagregasi.`
      )
      continue
    }

    let mataUang
    if (instrumen === 'Saham') {
      mataUang = 'IDR'
    } else if (instrumen === 'Forex') {
      mataUang = 'USD'
    } else {
      const isSpot = String(tx.tipe_produk ?? '').trim().toLowerCase() === 'spot'
      mataUang = normalisasiMataUang(tx.mata_uang, isSpot ? 'IDR' : 'USD')
      if (mataUang !== 'IDR' && mataUang !== 'USD') {
        mataUang = isSpot ? 'IDR' : 'USD'
      }
    }

    const kelompok = ambilAtauBuatKelompok(
      petaKelompok,
      petaKanonis,
      namaBroker,
      instrumen,
      mataUang
    )

    if (tx.status === 'Open') {
      kelompok.jumlahOpen += 1

      let feeEntryDecimal
      try {
        feeEntryDecimal = keDecimalOpsional(tx.fee_entry, 0, 'Fee entry')
      } catch {
        peringatan.push(
          `Transaksi ${instrumen} (${namaBroker}): fee_entry tidak valid dan dianggap 0.`
        )
        feeEntryDecimal = new Decimal(0)
      }
      kelompok.totalFeeEntryOpen = kelompok.totalFeeEntryOpen.plus(feeEntryDecimal)

      let modalTerikatDecimal = new Decimal(0)
      if (instrumen === 'Saham') {
        if (!isKosong(tx.modal_posisi)) {
          try {
            modalTerikatDecimal = keDecimal(tx.modal_posisi, 'Modal posisi')
          } catch {
            peringatan.push(
              `Transaksi Saham (${namaBroker}): modal_posisi tidak valid dan dianggap 0.`
            )
          }
        }
      } else if (instrumen === 'Kripto') {
        const isSpot = String(tx.tipe_produk ?? '').trim().toLowerCase() === 'spot'
        if (!isKosong(tx.modal_margin)) {
          try {
            const modalMargin = keDecimal(tx.modal_margin, 'Modal margin')
            // Kripto Spot memakai model Net-from-Modal: modal_margin sudah memuat fee_entry
            if (isSpot) {
              const nilaiBersih = modalMargin.minus(feeEntryDecimal)
              modalTerikatDecimal = nilaiBersih.lt(0) ? new Decimal(0) : nilaiBersih
            } else {
              modalTerikatDecimal = modalMargin
            }
          } catch {
            peringatan.push(
              `Transaksi Kripto (${namaBroker}): modal_margin tidak valid dan dianggap 0.`
            )
          }
        }
      } else if (instrumen === 'Forex' && !isKosong(tx.modal_margin)) {
        try {
          modalTerikatDecimal = keDecimal(tx.modal_margin, 'Modal margin')
        } catch {
          peringatan.push(
            `Transaksi Forex (${namaBroker}): modal_margin tidak valid dan dianggap 0.`
          )
        }
      }

      kelompok.modalTerikatOpen = kelompok.modalTerikatOpen.plus(modalTerikatDecimal)
      continue
    }

    if (tx.status === 'Closed') {
      kelompok.jumlahClosed += 1
      if (isKosong(tx.profit_loss_nominal)) {
        continue
      }
      try {
        const pnl = keDecimal(tx.profit_loss_nominal, 'Profit/loss nominal')
        kelompok.totalProfitLossTerealisasi = kelompok.totalProfitLossTerealisasi.plus(pnl)
      } catch {
        peringatan.push(
          `Transaksi ${instrumen} (${namaBroker}): profit_loss_nominal tidak valid dan dilewati.`
        )
      }
    }
  }
}

/**
 * Menghitung ringkasan Saldo Terealisasi, Modal Terikat di Posisi Open, dan
 * Kas Tersedia per kelompok (nama_broker, instrumen, mata_uang) memakai Decimal.
 * profit_loss_nominal transaksi Closed diasumsikan sudah bernilai bersih (net).
 */
export function hitungRingkasanModalBroker({
  daftarModal = [],
  transaksiSaham = [],
  transaksiKripto = [],
  transaksiForex = [],
  daftarConfig = [],
  sertakanConfigKosong = false,
} = {}) {
  const petaKelompok = new Map()
  const petaKanonis = buatPetaNamaKanonis(daftarConfig)
  const peringatan = []

  if (sertakanConfigKosong && Array.isArray(daftarConfig)) {
    for (const item of daftarConfig) {
      if (!item || typeof item !== 'object' || !normalisasiAktif(item.aktif)) {
        continue
      }
      const nama = String(item.nama_broker ?? '').trim()
      const instrumen = normalisasiInstrumen(item.instrumen)
      const mataUang = normalisasiMataUang(item.mata_uang)
      if (!nama || !ALLOWED_INSTRUMEN.includes(instrumen)) {
        continue
      }
      if (mataUang !== 'IDR' && mataUang !== 'USD') {
        continue
      }
      ambilAtauBuatKelompok(petaKelompok, petaKanonis, nama, instrumen, mataUang)
    }
  }

  if (Array.isArray(daftarModal)) {
    for (let i = 0; i < daftarModal.length; i += 1) {
      const baris = daftarModal[i]
      if (!baris || typeof baris !== 'object') {
        continue
      }

      const namaBroker = String(baris.nama_broker ?? '').trim()
      const instrumen = normalisasiInstrumen(baris.instrumen)
      if (!namaBroker || !ALLOWED_INSTRUMEN.includes(instrumen)) {
        peringatan.push(
          `Mutasi modal baris ke-${i + 1}: nama_broker atau instrumen tidak valid sehingga dilewati.`
        )
        continue
      }

      let mataUang
      try {
        mataUang = validasiDanNormalisasiMataUang(instrumen, baris.mata_uang)
      } catch {
        peringatan.push(
          `Mutasi modal baris ke-${i + 1} (${namaBroker}): mata_uang tidak sesuai instrumen sehingga dilewati.`
        )
        continue
      }

      const tipeMutasi = String(baris.tipe_mutasi ?? '').trim()
      if (!ALLOWED_MUTASI_MODAL.includes(tipeMutasi)) {
        peringatan.push(
          `Mutasi modal baris ke-${i + 1} (${namaBroker}): tipe_mutasi "${tipeMutasi}" tidak dikenali sehingga dilewati.`
        )
        continue
      }

      let nominalDecimal
      let biayaAdminDecimal
      try {
        nominalDecimal = keDecimal(baris.nominal, 'Nominal mutasi')
        biayaAdminDecimal = keDecimalOpsional(baris.biaya_admin, 0, 'Biaya admin')
      } catch {
        peringatan.push(
          `Mutasi modal baris ke-${i + 1} (${namaBroker}): nominal atau biaya_admin tidak valid sehingga dilewati.`
        )
        continue
      }

      const kelompok = ambilAtauBuatKelompok(
        petaKelompok,
        petaKanonis,
        namaBroker,
        instrumen,
        mataUang
      )
      kelompok.jumlahMutasi += 1

      if (tipeMutasi === 'Saldo_Awal') {
        // Biaya admin hanya ditujukan untuk transaksi Deposit atau Withdraw
        kelompok.saldoAwal = kelompok.saldoAwal.plus(nominalDecimal)
        kelompok.mutasiBersih = kelompok.mutasiBersih.plus(nominalDecimal)
      } else if (tipeMutasi === 'Deposit') {
        const depositBersih = nominalDecimal.minus(biayaAdminDecimal)
        kelompok.totalDepositBersih = kelompok.totalDepositBersih.plus(depositBersih)
        kelompok.totalBiayaAdmin = kelompok.totalBiayaAdmin.plus(biayaAdminDecimal)
        kelompok.mutasiBersih = kelompok.mutasiBersih.plus(depositBersih)
      } else if (tipeMutasi === 'Withdraw') {
        const withdrawTotal = nominalDecimal.plus(biayaAdminDecimal)
        kelompok.totalWithdrawTotal = kelompok.totalWithdrawTotal.plus(withdrawTotal)
        kelompok.totalBiayaAdmin = kelompok.totalBiayaAdmin.plus(biayaAdminDecimal)
        kelompok.mutasiBersih = kelompok.mutasiBersih.minus(withdrawTotal)
      }
    }
  }

  prosesDaftarTransaksi(transaksiSaham, 'Saham', petaKelompok, petaKanonis, peringatan)
  prosesDaftarTransaksi(transaksiKripto, 'Kripto', petaKelompok, petaKanonis, peringatan)
  prosesDaftarTransaksi(transaksiForex, 'Forex', petaKelompok, petaKanonis, peringatan)

  const daftarKelompok = Array.from(petaKelompok.values())
    .map((item) => {
      const desimal = ambilDesimalMataUang(item.mata_uang)
      const saldoTerealisasiDecimal = item.mutasiBersih
        .plus(item.totalProfitLossTerealisasi)
        .minus(item.totalFeeEntryOpen)
      const kasTersediaDecimal = saldoTerealisasiDecimal.minus(item.modalTerikatOpen)

      return {
        kunci: item.kunci,
        nama_broker: item.nama_broker,
        instrumen: item.instrumen,
        mata_uang: item.mata_uang,
        saldoAwal: formatKeAngka(item.saldoAwal, desimal),
        totalDepositBersih: formatKeAngka(item.totalDepositBersih, desimal),
        totalWithdrawTotal: formatKeAngka(item.totalWithdrawTotal, desimal),
        totalBiayaAdmin: formatKeAngka(item.totalBiayaAdmin, desimal),
        mutasiBersih: formatKeAngka(item.mutasiBersih, desimal),
        totalProfitLossTerealisasi: formatKeAngka(item.totalProfitLossTerealisasi, desimal),
        totalFeeEntryOpen: formatKeAngka(item.totalFeeEntryOpen, desimal),
        saldoTerealisasi: formatKeAngka(saldoTerealisasiDecimal, desimal),
        modalTerikatOpen: formatKeAngka(item.modalTerikatOpen, desimal),
        kasTersedia: formatKeAngka(kasTersediaDecimal, desimal),
        jumlahOpen: item.jumlahOpen,
        jumlahClosed: item.jumlahClosed,
        jumlahMutasi: item.jumlahMutasi,
      }
    })
    .sort((a, b) => {
      const urutA = URUTAN_INSTRUMEN[a.instrumen] ?? 99
      const urutB = URUTAN_INSTRUMEN[b.instrumen] ?? 99
      if (urutA !== urutB) {
        return urutA - urutB
      }
      const bandingNama = a.nama_broker.localeCompare(b.nama_broker, 'id')
      if (bandingNama !== 0) {
        return bandingNama
      }
      if (a.mata_uang === b.mata_uang) {
        return 0
      }
      return a.mata_uang === 'IDR' ? -1 : 1
    })

  return {
    daftarKelompok,
    peringatan,
  }
}

export const useModalBrokerStore = defineStore('modalBroker', () => {
  const daftarModal = ref([])
  const sedangMemuat = ref(false)
  const sedangMenyimpan = ref(false)
  const pesanError = ref('')
  const sudahDimuat = ref(false)

  const daftarModalTerurut = computed(() =>
    urutkanTerbaru(daftarModal.value, 'tanggal', 'timestamp_input')
  )

  function terapkanDaftarModal(dataMentah) {
    if (!Array.isArray(dataMentah)) {
      throw new Error('Format data Modal_Broker harus berupa array')
    }

    const hasil = dataMentah
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const tanggalNormal = normalisasiTanggalString(item.tanggal)
        return {
          ...item,
          tanggal: tanggalNormal || String(item.tanggal ?? '').trim(),
          nama_broker: String(item.nama_broker ?? '').trim(),
          instrumen: normalisasiInstrumen(item.instrumen),
          mata_uang: normalisasiMataUang(item.mata_uang),
        }
      })

    daftarModal.value = hasil
    pesanError.value = ''
    sudahDimuat.value = true
    return hasil
  }

  /**
   * Memuat tab Modal_Broker dari server. Error tetap dilempar ulang agar
   * pemanggil tidak menelan kegagalan pengambilan data.
   */
  async function ambilDaftarModal() {
    sedangMemuat.value = true
    pesanError.value = ''

    try {
      const authStore = useAuthStore()
      const data = await apiService.ambilDataSheet(
        apiService.NAMA_SHEET.MODAL,
        authStore.token
      )
      return terapkanDaftarModal(data)
    } catch (error) {
      pesanError.value = error?.message || 'Gagal memuat data modal broker'
      throw error
    } finally {
      sedangMemuat.value = false
    }
  }

  async function jalankanMutasiDanMuatUlang(eksekusiApi) {
    sedangMenyimpan.value = true
    pesanError.value = ''

    let idModal = null
    try {
      const respons = await eksekusiApi()
      idModal = respons?.id_modal ?? null
    } catch (error) {
      const pesan = error?.message || 'Gagal menyimpan mutasi modal'
      pesanError.value = pesan
      sedangMenyimpan.value = false
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_modal: null,
        error: pesan,
        statusCode: error?.statusCode ?? null,
      }
    }

    try {
      await ambilDaftarModal()
      return {
        simpanBerhasil: true,
        reloadBerhasil: true,
        id_modal: idModal,
        error: '',
        statusCode: 200,
      }
    } catch (reloadError) {
      const pesanReload =
        'Mutasi berhasil disimpan ke server, tetapi gagal memuat ulang data terbaru. Silakan tekan Muat Ulang agar tidak terjadi input ganda. Detail: ' +
        (reloadError?.message || 'Kesalahan jaringan')
      pesanError.value = pesanReload
      return {
        simpanBerhasil: true,
        reloadBerhasil: false,
        id_modal: idModal,
        error: pesanReload,
        statusCode: reloadError?.statusCode ?? null,
      }
    } finally {
      sedangMenyimpan.value = false
    }
  }

  async function simpanMutasiModal(input) {
    let payload
    try {
      payload = normalisasiPayloadModal(input)
    } catch (error) {
      const pesan = error?.message || 'Data mutasi modal tidak valid'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_modal: null,
        error: pesan,
        statusCode: 400,
      }
    }

    const authStore = useAuthStore()
    return jalankanMutasiDanMuatUlang(async () => {
      const respons = await apiService.simpanModal(payload, authStore.token)
      return respons
    })
  }

  async function updateMutasiModal(idModal, input) {
    const idBersih = String(idModal ?? '').trim()
    if (!idBersih) {
      const pesan = 'ID mutasi modal wajib diisi'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_modal: null,
        error: pesan,
        statusCode: 400,
      }
    }

    let payload
    try {
      payload = normalisasiPayloadModal(input)
    } catch (error) {
      const pesan = error?.message || 'Data pembaruan mutasi modal tidak valid'
      pesanError.value = pesan
      return {
        simpanBerhasil: false,
        reloadBerhasil: false,
        id_modal: null,
        error: pesan,
        statusCode: 400,
      }
    }

    const authStore = useAuthStore()
    return jalankanMutasiDanMuatUlang(async () => {
      const respons = await apiService.updateModal(idBersih, payload, authStore.token)
      return {
        id_modal: respons?.id_modal ?? idBersih,
      }
    })
  }

  function hitungSemuaRingkasanBroker({
    transaksiSaham = [],
    transaksiKripto = [],
    transaksiForex = [],
    daftarConfig = [],
    sertakanConfigKosong = false,
  } = {}) {
    return hitungRingkasanModalBroker({
      daftarModal: daftarModal.value,
      transaksiSaham,
      transaksiKripto,
      transaksiForex,
      daftarConfig,
      sertakanConfigKosong,
    })
  }

  function ambilRingkasanBroker({
    namaBroker,
    instrumen,
    mataUang = '',
    transaksi = [],
    daftarConfig = [],
  } = {}) {
    const instrumenNormal = normalisasiInstrumen(instrumen)
    const mataUangDefault = instrumenNormal === 'Forex' ? 'USD' : 'IDR'
    const mataUangNormal = normalisasiMataUang(mataUang, mataUangDefault)
    const kunciDicari = buatKunciKelompok(namaBroker, instrumenNormal, mataUangNormal)

    const { daftarKelompok } = hitungRingkasanModalBroker({
      daftarModal: daftarModal.value,
      transaksiSaham: instrumenNormal === 'Saham' ? transaksi : [],
      transaksiKripto: instrumenNormal === 'Kripto' ? transaksi : [],
      transaksiForex: instrumenNormal === 'Forex' ? transaksi : [],
      daftarConfig,
    })

    const ditemukan = daftarKelompok.find((item) => item.kunci === kunciDicari)
    if (ditemukan) {
      return ditemukan
    }

    return {
      kunci: kunciDicari,
      nama_broker: String(namaBroker ?? '').trim(),
      instrumen: instrumenNormal,
      mata_uang: mataUangNormal,
      saldoAwal: 0,
      totalDepositBersih: 0,
      totalWithdrawTotal: 0,
      totalBiayaAdmin: 0,
      mutasiBersih: 0,
      totalProfitLossTerealisasi: 0,
      totalFeeEntryOpen: 0,
      saldoTerealisasi: 0,
      modalTerikatOpen: 0,
      kasTersedia: 0,
      jumlahOpen: 0,
      jumlahClosed: 0,
      jumlahMutasi: 0,
    }
  }

  /**
   * @deprecated Wrapper kompatibilitas sementara untuk dashboard lama sebelum
   * migrasi Gelombang 2 sampai 4 ke ambilRingkasanBroker.
   */
  function ambilSaldoAwal(namaBroker, instrumen, mataUang = '') {
    const ringkasan = ambilRingkasanBroker({
      namaBroker,
      instrumen,
      mataUang,
    })
    return ringkasan.saldoAwal
  }

  function bersihkanError() {
    pesanError.value = ''
  }

  return {
    daftarModal,
    daftarModalTerurut,
    sedangMemuat,
    sedangMenyimpan,
    pesanError,
    sudahDimuat,
    bersihkanError,
    terapkanDaftarModal,
    ambilDaftarModal,
    simpanMutasiModal,
    updateMutasiModal,
    hitungSemuaRingkasanBroker,
    ambilRingkasanBroker,
    ambilSaldoAwal,
  }
})