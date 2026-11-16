import type { GoodService, TaxInvoice, TaxInvoiceBatch } from './types'

/** A CSV file that cannot be read as the DJP sheets. Messages are in Indonesian. */
export class CsvError extends Error {
  constructor(message: string) {
    super(`coretax-xml: ${message}`)
    this.name = 'CsvError'
  }
}

/**
 * Parse CSV text (RFC 4180): quoted fields, doubled quotes, commas and line
 * breaks inside quotes, CRLF or LF, and a leading BOM. Blank lines are dropped.
 * Semicolons are used as the separator when the header line has no comma,
 * which is what Excel writes under the Indonesian locale.
 */
export function parseCsv(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const firstLine = source.split(/\r?\n/, 1)[0] ?? ''
  const separator = !firstLine.includes(',') && firstLine.includes(';') ? ';' : ','

  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let quoteLine = 0

  const endRow = (): void => {
    row.push(cell)
    cell = ''
    if (row.some((value) => value !== '')) rows.push(row)
    row = []
  }

  for (let i = 0; i < source.length; i++) {
    const ch = source[i] as string
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        if (ch === '\n') line++
        cell += ch
      }
    } else if (ch === '"' && cell === '') {
      quoted = true
      quoteLine = line
    } else if (ch === separator) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      line++
      endRow()
    } else if (ch !== '\r' || source[i + 1] !== '\n') {
      cell += ch
    }
  }
  if (quoted) {
    throw new CsvError(`tanda kutip yang dibuka di baris ${quoteLine} tidak ditutup.`)
  }
  if (cell !== '' || row.length > 0) endRow()
  return rows
}

const INVOICE_COLUMNS = {
  row: 'Baris',
  date: 'Tanggal Faktur',
  type: 'Jenis Faktur',
  transactionCode: 'Kode Transaksi',
  additionalInfo: 'Keterangan Tambahan',
  supportingDocument: 'Dokumen Pendukung',
  supportingDocumentPeriod: 'Period Dok Pendukung',
  reference: 'Referensi',
  facilityStamp: 'Cap Fasilitas',
  sellerIdTku: 'ID TKU Penjual',
  buyerTin: 'NPWP/NIK Pembeli',
  buyerIdType: 'Jenis ID Pembeli',
  buyerCountry: 'Negara Pembeli',
  buyerDocumentNumber: 'Nomor Dokumen Pembeli',
  buyerName: 'Nama Pembeli',
  buyerAddress: 'Alamat Pembeli',
  buyerEmail: 'Email Pembeli',
  buyerIdTku: 'ID TKU Pembeli',
} as const

const INVOICE_REQUIRED: ReadonlyArray<keyof typeof INVOICE_COLUMNS> = [
  'row', 'date', 'transactionCode', 'sellerIdTku', 'buyerTin', 'buyerIdType', 'buyerCountry', 'buyerIdTku',
]

const ITEM_COLUMNS = {
  row: 'Baris',
  kind: 'Barang/Jasa',
  code: 'Kode Barang Jasa',
  name: 'Nama Barang/Jasa',
  unit: 'Nama Satuan Ukur',
  price: 'Harga Satuan',
  quantity: 'Jumlah Barang Jasa',
  totalDiscount: 'Total Diskon',
  taxBase: 'DPP',
  otherTaxBase: 'DPP Nilai Lain',
  vatRate: 'Tarif PPN',
  vat: 'PPN',
  stlgRate: 'Tarif PPnBM',
  stlg: 'PPnBM',
} as const

const ITEM_REQUIRED = (Object.keys(ITEM_COLUMNS) as Array<keyof typeof ITEM_COLUMNS>).filter(
  (key) => key !== 'code',
)

interface Sheet<K extends string> {
  /** Data rows as records keyed by field name; a missing column gives `''`. */
  records: Array<Record<K, string>>
}

function readSheet<K extends string>(
  csv: string,
  columns: Record<K, string>,
  required: readonly K[],
  what: string,
): Sheet<K> {
  const rows = parseCsv(csv)
  const header = rows[0]
  if (!header) throw new CsvError(`berkas ${what} kosong.`)

  const position = new Map(header.map((title, index) => [title.trim().toLowerCase(), index] as const))
  const keys = Object.keys(columns) as K[]
  for (const key of required) {
    if (!position.has(columns[key].toLowerCase())) {
      throw new CsvError(`berkas ${what} tidak memiliki kolom "${columns[key]}".`)
    }
  }

  const records: Array<Record<K, string>> = []
  for (const row of rows.slice(1)) {
    // DJP's Excel sheets mark the end of the data with a row that says END.
    if ((row[0] ?? '').trim().toUpperCase() === 'END') break
    const record = {} as Record<K, string>
    for (const key of keys) {
      const index = position.get(columns[key].toLowerCase())
      record[key] = index === undefined ? '' : (row[index] ?? '').trim()
    }
    records.push(record)
  }
  return { records }
}

const optional = (value: string): string | undefined => (value === '' ? undefined : value)

/** `08/04/2025` → `2025-04-08`. Anything else is passed on for the validator to judge. */
function isoDate(value: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  return match
    ? `${match[3]}-${(match[2] as string).padStart(2, '0')}-${(match[1] as string).padStart(2, '0')}`
    : value
}

/** `1500,5` → `1500.5`, for files written with a decimal comma. */
const decimal = (value: string): string => (/^\d+,\d{1,2}$/.test(value) ? value.replace(',', '.') : value)

/**
 * Build a batch from two CSV files laid out like the `Faktur` and
 * `DetailFaktur` sheets of DJP's Excel template, joined on the `Baris` column.
 *
 * Column order and letter case do not matter and extra columns are ignored.
 * `Tanggal Faktur` may be `DD/MM/YYYY` or `YYYY-MM-DD`. The result still has
 * to go through `validateTaxInvoices` or `buildTaxInvoiceXml`.
 */
export function batchFromCsv(invoicesCsv: string, itemsCsv: string, sellerTin: string): TaxInvoiceBatch {
  const invoiceSheet = readSheet<keyof typeof INVOICE_COLUMNS>(invoicesCsv, INVOICE_COLUMNS, INVOICE_REQUIRED, 'faktur')
  const itemSheet = readSheet<keyof typeof ITEM_COLUMNS>(itemsCsv, ITEM_COLUMNS, ITEM_REQUIRED, 'detail faktur')

  const byRow = new Map<string, TaxInvoice>()
  invoiceSheet.records.forEach((record, index) => {
    const line = index + 2
    if (record.row === '') throw new CsvError(`berkas faktur baris ${line}: kolom "Baris" kosong.`)
    if (byRow.has(record.row)) {
      throw new CsvError(`berkas faktur baris ${line}: Baris "${record.row}" muncul lebih dari sekali.`)
    }
    const isTin = record.buyerIdType === 'TIN'
    byRow.set(record.row, {
      date: isoDate(record.date),
      type: optional(record.type) as 'Normal' | undefined,
      // Spreadsheets drop the leading zero of "04".
      transactionCode: /^\d$/.test(record.transactionCode) ? `0${record.transactionCode}` : record.transactionCode,
      additionalInfo: optional(record.additionalInfo),
      supportingDocument: optional(record.supportingDocument),
      supportingDocumentPeriod: optional(record.supportingDocumentPeriod),
      reference: optional(record.reference),
      facilityStamp: optional(record.facilityStamp),
      sellerIdTku: record.sellerIdTku,
      buyerTin: record.buyerTin,
      buyerIdType: record.buyerIdType as TaxInvoice['buyerIdType'],
      buyerCountry: record.buyerCountry,
      // The template asks for "-" here when the buyer has an NPWP.
      buyerDocumentNumber: isTin && record.buyerDocumentNumber === '-' ? undefined : optional(record.buyerDocumentNumber),
      buyerName: optional(record.buyerName),
      buyerAddress: optional(record.buyerAddress),
      buyerEmail: optional(record.buyerEmail),
      buyerIdTku: record.buyerIdTku,
      items: [],
    })
  })
  if (byRow.size === 0) throw new CsvError('berkas faktur tidak memuat satu pun faktur.')

  itemSheet.records.forEach((record, index) => {
    const line = index + 2
    const invoice = byRow.get(record.row)
    if (!invoice) {
      throw new CsvError(
        `berkas detail faktur baris ${line}: Baris "${record.row}" tidak ada di berkas faktur.`,
      )
    }
    invoice.items.push({
      kind: record.kind as GoodService['kind'],
      code: optional(record.code),
      name: record.name,
      unit: record.unit,
      price: decimal(record.price),
      quantity: decimal(record.quantity),
      totalDiscount: decimal(record.totalDiscount),
      taxBase: decimal(record.taxBase),
      otherTaxBase: decimal(record.otherTaxBase),
      vatRate: decimal(record.vatRate),
      vat: decimal(record.vat),
      stlgRate: decimal(record.stlgRate),
      stlg: decimal(record.stlg),
    })
  })

  return { sellerTin, invoices: [...byRow.values()] }
}
