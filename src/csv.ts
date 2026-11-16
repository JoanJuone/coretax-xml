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
  const firstLine = source.split(/\r\n|\r|\n/, 1)[0] ?? ''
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
        if (ch === '\n' || (ch === '\r' && source[i + 1] !== '\n')) line++
        cell += ch
      }
    } else if (ch === '"' && cell.trim() === '') {
      // Spaces before an opening quote, as in `1, "x"`, are dropped.
      cell = ''
      quoted = true
      quoteLine = line
    } else if (ch === separator) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      // CRLF, LF, and a lone CR (old Mac files) all end a line.
      if (ch === '\r' && source[i + 1] === '\n') i++
      line++
      endRow()
    } else {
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
  /** The NPWP from a leading `NPWP Penjual` row, as in DJP's `Faktur` sheet. */
  sellerTin: string | undefined
  /** Line number of the first data row, counting non-blank lines. */
  firstLine: number
}

function readSheet<K extends string>(
  csv: string,
  columns: Record<K, string>,
  required: readonly K[],
  what: string,
): Sheet<K> {
  const rows = parseCsv(csv)
  let sellerTin: string | undefined
  // DJP's Faktur sheet starts with "NPWP Penjual,,<NPWP>" above the headers.
  if ((rows[0]?.[0] ?? '').trim().toLowerCase() === 'npwp penjual') {
    sellerTin = rows[0]!.slice(1).map((cell) => cell.trim()).find((cell) => cell !== '')
    rows.shift()
  }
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
  return { records, sellerTin, firstLine: sellerTin === undefined ? 2 : 3 }
}

const optional = (value: string): string | undefined => (value === '' ? undefined : value)

/**
 * `08/04/2025` → `2025-04-08`; `2025-04-08 00:00:00` → `2025-04-08`.
 * Dates without leading zeros, such as `4/8/2025`, are what Excel writes under
 * a US locale, where day and month are swapped, so they are refused. Anything
 * else is passed on for the validator to judge.
 */
function isoDate(value: string, line: number): string {
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value)
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[ T]00:00(?::00)?)?$/.exec(value)
  if (iso) return iso[1] as string
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(value)) {
    throw new CsvError(
      `berkas faktur baris ${line}: tanggal "${value}" tidak jelas. Tulis sebagai DD/MM/YYYY dengan dua digit, misalnya 08/04/2025, atau YYYY-MM-DD.`,
    )
  }
  return value
}

/** `1500,5` → `1500.5`, for files written with a decimal comma. */
const decimal = (value: string): string => (/^\d+,\d{1,2}$/.test(value) ? value.replace(',', '.') : value)

/**
 * Build a batch from two CSV files laid out like the `Faktur` and
 * `DetailFaktur` sheets of DJP's Excel template, joined on the `Baris` column.
 *
 * Column order and letter case do not matter and extra columns are ignored.
 * `Tanggal Faktur` may be `DD/MM/YYYY` (two-digit day and month) or
 * `YYYY-MM-DD`. The invoices file may start with the `NPWP Penjual` row of
 * DJP's sheet; `sellerTin` can then be left out. The result still has to go
 * through `validateTaxInvoices` or `buildTaxInvoiceXml`.
 */
export function batchFromCsv(invoicesCsv: string, itemsCsv: string, sellerTin?: string): TaxInvoiceBatch {
  const invoiceSheet = readSheet<keyof typeof INVOICE_COLUMNS>(invoicesCsv, INVOICE_COLUMNS, INVOICE_REQUIRED, 'faktur')
  const itemSheet = readSheet<keyof typeof ITEM_COLUMNS>(itemsCsv, ITEM_COLUMNS, ITEM_REQUIRED, 'detail faktur')

  const fileTin = invoiceSheet.sellerTin
  if (sellerTin !== undefined && fileTin !== undefined && sellerTin !== fileTin) {
    throw new CsvError(`NPWP penjual ${sellerTin} berbeda dengan baris "NPWP Penjual" di berkas faktur (${fileTin}).`)
  }
  const seller = sellerTin ?? fileTin
  if (seller === undefined) {
    throw new CsvError('NPWP penjual belum diberikan: isi baris "NPWP Penjual" di berkas faktur atau pakai --npwp.')
  }

  const byRow = new Map<string, TaxInvoice>()
  invoiceSheet.records.forEach((record, index) => {
    const line = index + invoiceSheet.firstLine
    if (record.row === '') throw new CsvError(`berkas faktur baris ${line}: kolom "Baris" kosong.`)
    if (byRow.has(record.row)) {
      throw new CsvError(`berkas faktur baris ${line}: Baris "${record.row}" muncul lebih dari sekali.`)
    }
    const isTin = record.buyerIdType === 'TIN'
    byRow.set(record.row, {
      date: isoDate(record.date, line),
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
    const line = index + itemSheet.firstLine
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

  return { sellerTin: seller, invoices: [...byRow.values()] }
}
