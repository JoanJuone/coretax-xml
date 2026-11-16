import { mulHundredths, toCents } from './money'
import {
  ADDITIONAL_INFO,
  BUYER_ID_TYPES,
  COUNTRIES,
  FACILITY_STAMPS,
  GOODS_SERVICES,
  TRANSACTION_CODES,
  UNITS,
} from './reference/index'
import type { Issue } from './types'
import { UNREPRESENTABLE } from './chars'

type Fields = Record<string, unknown>

/** Transaction codes whose VAT must equal rate × DPP Nilai Lain exactly. */
const STRICT_VAT_CODES = ['01', '04', '09']
const ZERO_TIN = '0000000000000000'
const ZERO_ID_TKU = '000000'
const ONE_RUPIAH = 100n
const isUnsafeText = (value: string): boolean => UNREPRESENTABLE.test(value) || value.includes('\u007F')

function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
}

function isRealDate(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value
}

class Report {
  readonly issues: Issue[] = []

  error(path: string, code: string, message: string): void {
    this.issues.push({ path, code, message, severity: 'error' })
  }

  warning(path: string, code: string, message: string): void {
    this.issues.push({ path, code, message, severity: 'warning' })
  }

  /** Report control characters in a text field. Returns the text, or `undefined` if blank. */
  text(path: string, value: unknown, label: string): string | undefined {
    if (isBlank(value)) return undefined
    if (typeof value !== 'string') {
      this.error(path, 'text.type', `${label} harus berupa teks.`)
      return undefined
    }
    if (isUnsafeText(value)) {
      this.error(path, 'text.control', `${label} memuat karakter kontrol yang tidak boleh ada di XML.`)
    }
    return value
  }

  /** Report an amount that is not a plain value with at most two decimals. */
  amount(path: string, value: unknown, label: string): bigint | null {
    const cents = toCents(value as number | string)
    if (cents === null) {
      this.error(
        path,
        'amount.format',
        `${label} harus berupa angka tidak negatif dengan paling banyak 2 angka di belakang koma.`,
      )
    }
    return cents
  }
}

function checkTin(report: Report, path: string, value: unknown, label: string): string | undefined {
  if (typeof value !== 'string' || !/^\d{16}$/.test(value)) {
    report.error(path, 'tin.format', `${label} harus berupa teks 16 digit angka.`)
    return undefined
  }
  return value
}

function checkItem(report: Report, path: string, item: unknown, transactionCode: unknown): void {
  if (!isRecord(item)) {
    report.error(path, 'item.type', 'Baris barang/jasa harus berupa objek.')
    return
  }

  if (typeof item.kind !== 'string' || !GOODS_SERVICES.has(item.kind)) {
    report.error(`${path}.kind`, 'kind.unknown', 'Barang/Jasa harus "A" (barang) atau "B" (jasa).')
  }
  if (!isBlank(item.code) && (typeof item.code !== 'string' || !/^\d{6}$/.test(item.code))) {
    report.error(`${path}.code`, 'itemCode.format', 'Kode barang/jasa harus 6 digit angka, misalnya "000000".')
  }
  if (report.text(`${path}.name`, item.name, 'Nama barang/jasa') === undefined && isBlank(item.name)) {
    report.error(`${path}.name`, 'required', 'Nama barang/jasa wajib diisi.')
  }
  if (typeof item.unit !== 'string' || !UNITS.has(item.unit)) {
    report.error(
      `${path}.unit`,
      'unit.unknown',
      'Satuan ukur harus berupa kode dari referensi DJP, misalnya "UM.0018" untuk Unit.',
    )
  }

  const price = report.amount(`${path}.price`, item.price, 'Harga satuan')
  const quantity = report.amount(`${path}.quantity`, item.quantity, 'Jumlah barang/jasa')
  const discount = report.amount(`${path}.totalDiscount`, item.totalDiscount, 'Total diskon')
  const taxBase = report.amount(`${path}.taxBase`, item.taxBase, 'DPP')
  const otherTaxBase = report.amount(`${path}.otherTaxBase`, item.otherTaxBase, 'DPP nilai lain')
  const vatRate = report.amount(`${path}.vatRate`, item.vatRate, 'Tarif PPN')
  const vat = report.amount(`${path}.vat`, item.vat, 'PPN')
  const stlgRate = report.amount(`${path}.stlgRate`, item.stlgRate, 'Tarif PPnBM')
  const stlg = report.amount(`${path}.stlg`, item.stlg, 'PPnBM')

  for (const [name, rate, label] of [
    ['vatRate', vatRate, 'Tarif PPN'],
    ['stlgRate', stlgRate, 'Tarif PPnBM'],
  ] as const) {
    if (rate !== null && rate > 10000n) {
      report.error(`${path}.${name}`, 'rate.range', `${label} ditulis dalam persen dan tidak boleh lebih dari 100.`)
    }
  }

  if (price !== null && quantity !== null && discount !== null) {
    const gross = mulHundredths(price, quantity)
    if (discount > gross) {
      report.error(
        `${path}.totalDiscount`,
        'discount.tooLarge',
        'Total diskon lebih besar daripada harga satuan × jumlah.',
      )
    } else if (taxBase !== null && taxBase !== gross - discount) {
      report.warning(
        `${path}.taxBase`,
        'taxBase.mismatch',
        'DPP tidak sama dengan harga satuan × jumlah − total diskon.',
      )
    }
  }

  // Rates are percentages, so the product carries two extra decimal places.
  const percentOf = (base: bigint, rate: bigint): bigint => (base * rate * 2n + 10000n) / 20000n

  if (otherTaxBase !== null && vatRate !== null && vat !== null && vatRate <= 10000n) {
    if (abs(vat - percentOf(otherTaxBase, vatRate)) >= ONE_RUPIAH) {
      const strict = typeof transactionCode === 'string' && STRICT_VAT_CODES.includes(transactionCode)
      const message = 'PPN tidak sama dengan tarif PPN × DPP nilai lain.'
      if (strict) {
        report.error(`${path}.vat`, 'vat.mismatch', `${message} Untuk kode transaksi 01, 04, dan 09 nilainya harus sama.`)
      } else {
        report.warning(`${path}.vat`, 'vat.mismatch', message)
      }
    }
  }
  if (otherTaxBase !== null && stlgRate !== null && stlg !== null && stlgRate <= 10000n) {
    if (abs(stlg - percentOf(otherTaxBase, stlgRate)) >= ONE_RUPIAH) {
      report.warning(`${path}.stlg`, 'stlg.mismatch', 'PPnBM tidak sama dengan tarif PPnBM × DPP nilai lain.')
    }
  }
}

function checkPerCodeReference(
  report: Report,
  path: string,
  value: unknown,
  transactionCode: unknown,
  table: Readonly<Record<'07' | '08', ReadonlyMap<string, string>>>,
  name: 'additionalInfo' | 'facilityStamp',
  label: string,
): void {
  const needsIt = transactionCode === '07' || transactionCode === '08'
  if (isBlank(value)) {
    if (needsIt) {
      report.error(path, `${name}.required`, `${label} wajib diisi untuk kode transaksi 07 dan 08.`)
    }
    return
  }
  if (!needsIt) {
    report.error(path, `${name}.notAllowed`, `${label} hanya diisi untuk kode transaksi 07 dan 08.`)
    return
  }
  if (typeof value !== 'string' || !table[transactionCode].has(value)) {
    report.error(
      path,
      `${name}.unknown`,
      `${label} tidak ada di referensi DJP untuk kode transaksi ${transactionCode}.`,
    )
  }
}

function checkInvoice(report: Report, path: string, invoice: unknown, sellerTin: string | undefined): void {
  if (!isRecord(invoice)) {
    report.error(path, 'invoice.type', 'Faktur harus berupa objek.')
    return
  }
  const at = (field: string): string => `${path}.${field}`

  if (!isRealDate(invoice.date)) {
    report.error(at('date'), 'date.format', 'Tanggal faktur harus berformat YYYY-MM-DD dan merupakan tanggal yang ada.')
  }
  if (!isBlank(invoice.type) && invoice.type !== 'Normal') {
    report.error(at('type'), 'type.unknown', 'Jenis faktur selalu "Normal".')
  }

  const transactionCode = invoice.transactionCode
  if (typeof transactionCode !== 'string' || !TRANSACTION_CODES.has(transactionCode)) {
    report.error(at('transactionCode'), 'transactionCode.unknown', 'Kode transaksi harus "01" sampai "10".')
  }
  checkPerCodeReference(
    report, at('additionalInfo'), invoice.additionalInfo, transactionCode, ADDITIONAL_INFO, 'additionalInfo', 'Keterangan tambahan',
  )
  checkPerCodeReference(
    report, at('facilityStamp'), invoice.facilityStamp, transactionCode, FACILITY_STAMPS, 'facilityStamp', 'Cap fasilitas',
  )

  report.text(at('supportingDocument'), invoice.supportingDocument, 'Dokumen pendukung')
  report.text(at('reference'), invoice.reference, 'Referensi')
  if (!isBlank(invoice.supportingDocumentPeriod)) {
    const period = invoice.supportingDocumentPeriod
    if (typeof period !== 'string' || !/^(0[1-9]|1[0-2])\d{4}$/.test(period)) {
      report.error(
        at('supportingDocumentPeriod'),
        'period.format',
        'Periode dokumen pendukung ditulis bulan lalu tahun (MMYYYY), misalnya "012025".',
      )
    }
  }

  const sellerIdTku = invoice.sellerIdTku
  if (typeof sellerIdTku !== 'string' || !/^\d{22}$/.test(sellerIdTku)) {
    report.error(at('sellerIdTku'), 'idTku.format', 'ID TKU penjual harus berupa teks 22 digit angka.')
  } else if (sellerTin !== undefined && !sellerIdTku.startsWith(sellerTin)) {
    report.error(at('sellerIdTku'), 'sellerIdTku.mismatch', 'ID TKU penjual harus diawali NPWP penjual.')
  }

  const buyerIdType = invoice.buyerIdType
  const knownIdType = typeof buyerIdType === 'string' && BUYER_ID_TYPES.has(buyerIdType)
  if (!knownIdType) {
    report.error(
      at('buyerIdType'),
      'buyerIdType.unknown',
      'Jenis ID pembeli harus "TIN", "National ID", "Passport", atau "Other ID".',
    )
  }
  const hasTin = buyerIdType === 'TIN'

  const buyerTin = checkTin(report, at('buyerTin'), invoice.buyerTin, 'NPWP/NIK pembeli')
  if (knownIdType && !hasTin && buyerTin !== undefined && buyerTin !== ZERO_TIN) {
    report.error(
      at('buyerTin'),
      'buyerTin.notZero',
      `NPWP/NIK pembeli diisi ${ZERO_TIN} bila jenis ID pembeli bukan TIN.`,
    )
  } else if (hasTin && buyerTin === ZERO_TIN) {
    report.error(at('buyerTin'), 'buyerTin.zero', `NPWP pembeli ${ZERO_TIN} hanya untuk jenis ID pembeli selain TIN.`)
  }

  if (typeof invoice.buyerCountry !== 'string' || !COUNTRIES.has(invoice.buyerCountry)) {
    report.error(at('buyerCountry'), 'country.unknown', 'Negara pembeli harus berupa kode dari referensi DJP, misalnya "IDN".')
  } else if (hasTin && invoice.buyerCountry !== 'IDN') {
    report.warning(
      at('buyerCountry'),
      'country.notIndonesia',
      `Pembeli ber-NPWP biasanya berada di Indonesia ("IDN"), tetapi tertulis "${invoice.buyerCountry}" (${COUNTRIES.get(invoice.buyerCountry)}).`,
    )
  }

  const documentNumber = report.text(at('buyerDocumentNumber'), invoice.buyerDocumentNumber, 'Nomor dokumen pembeli')
  if (knownIdType && !hasTin && (documentNumber === undefined || documentNumber.trim() === '-')) {
    report.error(at('buyerDocumentNumber'), 'required', 'Nomor dokumen pembeli wajib diisi bila jenis ID pembeli bukan TIN.')
  }

  // Keterangan: Coretax prefills the name for TIN and Passport buyers, the address for TIN buyers only.
  for (const [field, label, prefilled] of [
    ['buyerName', 'Nama pembeli', hasTin || buyerIdType === 'Passport'],
    ['buyerAddress', 'Alamat pembeli', hasTin],
  ] as const) {
    if (report.text(at(field), invoice[field], label) !== undefined || !isBlank(invoice[field])) continue
    if (prefilled) {
      report.warning(at(field), `${field}.empty`, `${label} kosong. Coretax akan mengisinya dari data pembeli yang terdaftar.`)
    } else {
      report.error(at(field), 'required', `${label} wajib diisi bila jenis ID pembeli bukan TIN.`)
    }
  }

  const email = report.text(at('buyerEmail'), invoice.buyerEmail, 'Email pembeli')
  if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    report.warning(at('buyerEmail'), 'email.format', 'Email pembeli tampaknya bukan alamat email.')
  }

  const buyerIdTku = invoice.buyerIdTku
  if (hasTin || !knownIdType) {
    if (typeof buyerIdTku !== 'string' || !/^\d{22}$/.test(buyerIdTku)) {
      if (hasTin) {
        report.error(at('buyerIdTku'), 'idTku.format', 'ID TKU pembeli harus berupa teks 22 digit angka bila jenis ID pembeli TIN.')
      }
    }
  } else if (buyerIdTku !== ZERO_ID_TKU) {
    report.error(at('buyerIdTku'), 'buyerIdTku.notZero', `ID TKU pembeli diisi ${ZERO_ID_TKU} bila jenis ID pembeli bukan TIN.`)
  }

  if (!Array.isArray(invoice.items) || invoice.items.length === 0) {
    report.error(at('items'), 'items.empty', 'Faktur harus memuat paling sedikit satu barang/jasa.')
    return
  }
  invoice.items.forEach((item, index) => checkItem(report, `${at('items')}[${index}]`, item, transactionCode))
}

/**
 * Check a batch of output tax invoices against the rules of DJP's Excel
 * template. Never throws: every problem is returned as an issue.
 *
 * An `error` would make Coretax reject the file or the invoice. A `warning`
 * marks something unusual that the template still allows.
 */
export function validateTaxInvoices(batch: unknown): Issue[] {
  const report = new Report()
  if (!isRecord(batch)) {
    report.error('', 'batch.type', 'Masukan harus berupa objek dengan sellerTin dan invoices.')
    return report.issues
  }

  const sellerTin = checkTin(report, 'sellerTin', batch.sellerTin, 'NPWP penjual')
  if (!Array.isArray(batch.invoices) || batch.invoices.length === 0) {
    report.error('invoices', 'invoices.empty', 'Harus ada paling sedikit satu faktur.')
    return report.issues
  }
  batch.invoices.forEach((invoice, index) => checkInvoice(report, `invoices[${index}]`, invoice, sellerTin))
  return report.issues
}
