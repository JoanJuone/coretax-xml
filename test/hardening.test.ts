import { describe, expect, test } from 'vitest'
import { run } from '../src/cli-main'
import { batchFromCsv, CsvError, parseCsv } from '../src/csv'
import type { TaxInvoice, TaxInvoiceBatch } from '../src/types'
import { validateTaxInvoices } from '../src/validate'
import { buildTaxInvoiceXml } from '../src/xml'

const invoice = (over: Partial<TaxInvoice> = {}): TaxInvoice => ({
  date: '2025-02-02',
  transactionCode: '04',
  sellerIdTku: '1091031210912281000000',
  buyerTin: '1090000000002365',
  buyerIdType: 'TIN',
  buyerCountry: 'IDN',
  buyerName: 'PT Pembeli',
  buyerAddress: 'Jalan Jakarta',
  buyerIdTku: '1090000000002365000000',
  items: [
    {
      kind: 'A',
      name: 'Barang ABC',
      unit: 'UM.0018',
      price: 15000,
      quantity: 200,
      totalDiscount: 100000,
      taxBase: 2900000,
      otherTaxBase: 2900000,
      vatRate: 11,
      vat: 319000,
      stlgRate: 0,
      stlg: 0,
    },
  ],
  ...over,
})

const batch = (over: Partial<TaxInvoice> = {}): TaxInvoiceBatch => ({
  sellerTin: '1091031210912281',
  invoices: [invoice(over)],
})

const codes = (input: unknown, severity?: 'error' | 'warning') =>
  validateTaxInvoices(input)
    .filter((issue) => !severity || issue.severity === severity)
    .map((issue) => `${issue.path}:${issue.code}`)

describe('xml defaults and normalisation', () => {
  test('an empty type or item code falls back to the default', () => {
    const input = batch({ type: '' as 'Normal' })
    input.invoices[0]!.items[0]!.code = ''
    expect(validateTaxInvoices(input)).toEqual([])
    const xml = buildTaxInvoiceXml(input)
    expect(xml).toContain('<TaxInvoiceOpt>Normal</TaxInvoiceOpt>')
    expect(xml).toContain('<Code>000000</Code>')
  })

  test('"-" as document number for a TIN buyer is written as empty', () => {
    const xml = buildTaxInvoiceXml(batch({ buyerDocumentNumber: '-' }))
    expect(xml).toContain('<BuyerDocumentNumber/>')
  })

  test('a carriage return is escaped so parsers keep it', () => {
    const xml = buildTaxInvoiceXml(batch({ buyerAddress: 'Jalan A\r\nNo. 1' }))
    expect(xml).toContain('<BuyerAdress>Jalan A&#13;\nNo. 1</BuyerAdress>')
  })
})

describe('validator and writer agree on characters', () => {
  test.each([
    ['noncharacter U+FFFE', 'A￾'],
    ['noncharacter U+FFFF', 'A￿'],
    ['lone high surrogate', 'A\uD800'],
    ['lone low surrogate', '\uDC00A'],
  ])('%s is an error, not a crash', (_label, name) => {
    expect(codes(batch({ buyerName: name }), 'error')).toEqual(['invoices[0].buyerName:text.control'])
  })

  test('a paired surrogate (emoji) is fine', () => {
    expect(codes(batch({ buyerName: 'Toko 😀' }))).toEqual([])
    expect(buildTaxInvoiceXml(batch({ buyerName: 'Toko 😀' }))).toContain('<BuyerName>Toko 😀</BuyerName>')
  })
})

describe('buyer rules from the Keterangan sheet', () => {
  test('the all-zero NPWP is not allowed for a TIN buyer', () => {
    expect(codes(batch({ buyerTin: '0000000000000000' }), 'error')).toEqual(['invoices[0].buyerTin:buyerTin.zero'])
  })

  test('a Passport buyer without a name is a warning (Coretax prefills it), without an address an error', () => {
    const input = batch({
      buyerIdType: 'Passport',
      buyerTin: '0000000000000000',
      buyerIdTku: '000000',
      buyerCountry: 'SGP',
      buyerDocumentNumber: 'X1234567',
      buyerName: undefined,
      buyerAddress: undefined,
    })
    expect(codes(input, 'warning')).toEqual(['invoices[0].buyerName:buyerName.empty'])
    expect(codes(input, 'error')).toEqual(['invoices[0].buyerAddress:required'])
  })

  test('a TIN buyer outside IDN gets a warning (IND is India)', () => {
    expect(codes(batch({ buyerCountry: 'IND' }), 'warning')).toEqual(['invoices[0].buyerCountry:country.notIndonesia'])
    expect(codes(batch({ buyerCountry: 'IDN' }))).toEqual([])
  })
})

const HEADER =
  'Baris,Tanggal Faktur,Kode Transaksi,ID TKU Penjual,NPWP/NIK Pembeli,Jenis ID Pembeli,Negara Pembeli,Nama Pembeli,Alamat Pembeli,ID TKU Pembeli'
const ROW = (date: string) =>
  `1,${date},04,1090000000002325000000,1090000000002365,TIN,IDN,Justin,Jalan Bandung,1090000000002365000000`
const DETAIL =
  'Baris,Barang/Jasa,Nama Barang/Jasa,Nama Satuan Ukur,Harga Satuan,Jumlah Barang Jasa,Total Diskon,DPP,DPP Nilai Lain,Tarif PPN,PPN,Tarif PPnBM,PPnBM\n1,A,Barang ABC,UM.0002,12000000,10,0,120000000,110000000,12,13200000,0,0\n'
const SELLER = '1090000000002325'

describe('csv dates', () => {
  test.each([
    ['08/04/2025', '2025-04-08'],
    ['2025-04-08', '2025-04-08'],
    ['2025-04-08 00:00:00', '2025-04-08'],
  ])('%s → %s', (input, expected) => {
    expect(batchFromCsv(`${HEADER}\n${ROW(input)}\n`, DETAIL, SELLER).invoices[0]!.date).toBe(expected)
  })

  test.each(['4/8/2025', '8/04/2025', '08/4/2025'])('ambiguous %s is refused', (input) => {
    expect(() => batchFromCsv(`${HEADER}\n${ROW(input)}\n`, DETAIL, SELLER)).toThrow(/DD\/MM\/YYYY/)
  })
})

describe('csv: the NPWP Penjual row of the DJP sheet', () => {
  const sheet = (npwp: string) => `NPWP Penjual,,${npwp}\n${HEADER}\n${ROW('08/04/2025')}\nEND\n`

  test('is skipped and supplies the seller NPWP', () => {
    const result = batchFromCsv(sheet(SELLER), DETAIL)
    expect(result.sellerTin).toBe(SELLER)
    expect(result.invoices).toHaveLength(1)
  })

  test('agrees with an explicit NPWP', () => {
    expect(batchFromCsv(sheet(SELLER), DETAIL, SELLER).sellerTin).toBe(SELLER)
  })

  test('conflicting NPWP is an error', () => {
    expect(() => batchFromCsv(sheet(SELLER), DETAIL, '1091031210912281')).toThrow(CsvError)
  })

  test('no NPWP anywhere is an error', () => {
    expect(() => batchFromCsv(`${HEADER}\n${ROW('08/04/2025')}\n`, DETAIL)).toThrow(/NPWP penjual/)
  })
})

describe('parseCsv edge cases', () => {
  test('a lone CR ends a line', () => {
    expect(parseCsv('a,b\r1,2\r')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  test('spaces before an opening quote are allowed', () => {
    expect(parseCsv('a,b\n1, "x, y"\n')).toEqual([
      ['a', 'b'],
      ['1', 'x, y'],
    ])
  })
})

function harness(files: Record<string, string>) {
  let stderr = ''
  const io = {
    readFile: (path: string) => {
      const content = files[path]
      if (content === undefined) throw new Error(`ENOENT: ${path}`)
      return content
    },
    writeFile: () => {},
    stdout: () => {},
    stderr: (text: string) => {
      stderr += text
    },
  }
  return { io, err: () => stderr }
}

describe('cli argument checks', () => {
  const json = JSON.stringify(batch())

  test('a second input file is refused', () => {
    const h = harness({ 'a.json': json, 'b.json': json })
    expect(run(['faktur', 'a.json', 'b.json'], h.io)).toBe(2)
    expect(h.err()).toMatch(/b\.json/)
  })

  test('JSON and CSV input together are refused', () => {
    const h = harness({ 'a.json': json, 'f.csv': `${HEADER}\n${ROW('08/04/2025')}\n`, 'd.csv': DETAIL })
    expect(run(['validate', 'a.json', '--faktur', 'f.csv', '--detail', 'd.csv', '--npwp', SELLER], h.io)).toBe(2)
  })

  test('--npwp may be left out when the CSV has the NPWP Penjual row', () => {
    const h = harness({ 'f.csv': `NPWP Penjual,,${SELLER}\n${HEADER}\n${ROW('08/04/2025')}\n`, 'd.csv': DETAIL })
    expect(run(['validate', '--faktur', 'f.csv', '--detail', 'd.csv'], h.io)).toBe(0)
  })
})
